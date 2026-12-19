import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EngineeringPage } from '@/components/engineering/EngineeringPage'
import { HelpPage } from '@/components/help/HelpPage'

beforeEach(() => {
  const pull = {
    source: 'usgs',
    kind: 'observations',
    status: 'succeeded',
    started_at: '2026-07-06T23:00:00Z',
    row_count: 1175,
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => [pull] })),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const show = (page: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{page}</MemoryRouter>
    </QueryClientProvider>,
  )

it.each([
  ['help', <HelpPage key="help" />],
  ['engineering', <EngineeringPage key="engineering" />],
])('links to every section of the %s page', (_, page) => {
  const { container } = show(page)
  const links = [...container.querySelectorAll('nav a')].map((link) => link.getAttribute('href'))
  const sections = [...container.querySelectorAll('section[id]')].map(({ id }) => `#${id}`)
  expect(links).toEqual(sections)
})

it('scores each kind of site', () => {
  show(<HelpPage />)
  expect(screen.getByText('40.0 points')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Wells' }))
  expect(screen.getByText('10.0 points')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Rain' }))
  expect(screen.getByText('15.0 points')).toBeTruthy()
})

it('describes a part of the system, and shows the last pulls', async () => {
  show(<EngineeringPage />)
  fireEvent.click(screen.getByRole('button', { name: /Data catalog/ }))
  expect(screen.getByText(/A standard, public API/)).toBeTruthy()
  expect(await screen.findByText('1,175')).toBeTruthy()
})
