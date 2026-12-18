import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'

// jsdom has no WebGL, so stand in for the map.
vi.mock('./components/SiteMap', () => ({ SiteMap: () => <div data-testid="site-map" /> }))

function renderApp() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  )
}

describe('App', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('shows the API status from the health endpoint', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'ok' }) }),
    )
    renderApp()
    expect(screen.getByRole('heading', { name: 'Fantasy Water League' })).toBeInTheDocument()
    expect(await screen.findByText('API: ok')).toBeInTheDocument()
    expect(screen.getByTestId('site-map')).toBeInTheDocument()
  })

  it('says when the API is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }))
    renderApp()
    expect(await screen.findByText('API: unreachable')).toBeInTheDocument()
  })
})
