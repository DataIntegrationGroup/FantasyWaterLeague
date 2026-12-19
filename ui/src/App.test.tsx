import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import type { Observation, Site, SiteFeature } from './api/client'
import { TooltipProvider } from './components/ui/tooltip'

// jsdom has no WebGL, so stand in for the map.
vi.mock('./components/SiteMap', () => ({
  SiteMap: ({ sites }: { sites: SiteFeature[] }) => (
    <div data-testid="site-map">{sites.map((site) => site.properties.name).join('|')}</div>
  ),
}))

function feature(site: Partial<Site> & { id: number; name: string }): SiteFeature {
  return {
    type: 'Feature',
    id: site.id,
    geometry: { type: 'Point', coordinates: [-106, 36] },
    properties: {
      source: 'usgs',
      source_id: `USGS-${site.id}`,
      site_type: 'stream_gauge',
      unit: 'ft',
      url: 'https://example.org',
      is_active: true,
      latest_value: 3.32,
      latest_at: '2026-12-18T23:00:00Z',
      ...site,
    },
  }
}

const EMBUDO = feature({ id: 1, name: 'RIO GRANDE AT EMBUDO, NM' })
const MG030 = feature({
  id: 2,
  name: 'MG-030',
  source: 'ocotillo',
  source_id: '6003',
  site_type: 'groundwater_well',
  latest_value: 129.72,
  latest_at: '2026-11-06T17:50:00Z',
})
const RAIN = feature({ id: 3, name: 'Clayton', source: 'nws', site_type: 'rain_gauge', unit: 'in' })

const GAME_START = '2026-12-14T17:00:00-07:00'

/** Only Embudo has readings in the game. */
function outlookOf(url: string) {
  const played = url.includes('/sites/1/')
  return {
    site_id: played ? 1 : 2,
    weeks: [],
    usual: null,
    forecast: null,
    forecast_start: GAME_START,
    game: {
      start: GAME_START,
      end: '2026-12-19T17:00:00-07:00',
      first: played ? 4 : null,
      slots: played ? [4, 4.5, null] : [null, null, null],
      points: played ? [0, 12.5, 12.5] : [0, 0, 0],
    },
  }
}

function stubApi(sites: SiteFeature[], observations: Observation[] = []) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const body = url.includes('/observations')
        ? observations
        : url.endsWith('/sites')
          ? { type: 'FeatureCollection', features: sites }
          : url.endsWith('/history')
            ? [
                { measured_at: '1994-03-20T12:00:00Z', depth: 131.5 },
                { measured_at: '2026-11-06T17:50:00Z', depth: 129.72 },
              ]
            : url.endsWith('/outlook')
              ? outlookOf(url)
              : { status: 'ok' }
      return { ok: true, json: async () => body }
    }),
  )
}

function renderApp() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <MemoryRouter>
          <App />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  )
}

describe('App', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('shows the API status and puts the sites on the map', async () => {
    stubApi([EMBUDO, MG030])
    renderApp()
    expect(await screen.findByText('API: ok')).toBeInTheDocument()
    expect(await screen.findByText('RIO GRANDE AT EMBUDO, NM|MG-030')).toBeInTheDocument()
  })

  it('says when the API is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }))
    renderApp()
    expect(await screen.findByText('API: unreachable')).toBeInTheDocument()
    expect(await screen.findByText('Could not load the sites.')).toBeInTheDocument()
  })

  it('says so when no data has been pulled yet', async () => {
    stubApi([])
    renderApp()
    expect(await screen.findByText('No sites yet')).toBeInTheDocument()
  })

  it('hides a site type when its box is unchecked', async () => {
    stubApi([EMBUDO, MG030])
    renderApp()
    fireEvent.click(await screen.findByRole('switch', { name: 'Stream gauges (1)' }))
    expect(screen.getByTestId('site-map')).toHaveTextContent(/^MG-030$/)
  })

  it('finds a site by name and shows its readings', async () => {
    stubApi(
      [EMBUDO, MG030],
      [{ observed_at: '2026-11-06T17:50:00Z', value: 129.72, qualifier: null }],
    )
    renderApp()
    await screen.findByText(/EMBUDO/)
    fireEvent.change(screen.getByLabelText('Find a site'), { target: { value: 'mg-0' } })
    fireEvent.click(screen.getByRole('button', { name: 'MG-030' }))
    expect(screen.getByText('129.72 ft')).toBeInTheDocument()
    expect(await screen.findByRole('cell', { name: '129.72' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'Nov 6, 2026, 10:50 AM' })).toBeInTheDocument()
    expect(
      await screen.findByRole('img', { name: 'Depth to water from 1994 to 2026, 2 measurements' }),
    ).toBeInTheDocument()
  })

  it('shows what a site scored in the current game', async () => {
    stubApi([EMBUDO, MG030])
    renderApp()
    await screen.findByText(/EMBUDO/)
    const search = screen.getByLabelText('Find a site')
    fireEvent.change(search, { target: { value: 'embudo' } })
    fireEvent.click(screen.getByRole('button', { name: 'RIO GRANDE AT EMBUDO, NM' }))
    expect(await screen.findByText('12.50 points')).toBeInTheDocument()
    expect(screen.getByText(/Dec 14, 2026, 5:00 PM/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Gage height chart, now 4.50 ft' })).toBeInTheDocument()

    fireEvent.change(search, { target: { value: 'mg-0' } })
    fireEvent.click(screen.getByRole('button', { name: 'MG-030' }))
    expect(await screen.findByText('No points')).toBeInTheDocument()
  })

  it('adds up the rain for a rain gauge', async () => {
    stubApi(
      [RAIN],
      [
        { observed_at: '2026-12-18T14:00:00Z', value: 0.11, qualifier: null },
        { observed_at: '2026-12-17T14:00:00Z', value: 0, qualifier: 'trace' },
        { observed_at: '2026-12-16T14:00:00Z', value: 0.03, qualifier: null },
      ],
    )
    renderApp()
    await screen.findByText('Clayton')
    fireEvent.change(screen.getByLabelText('Find a site'), { target: { value: 'clay' } })
    fireEvent.click(screen.getByRole('button', { name: 'Clayton' }))
    expect(await screen.findByText('0.14 in')).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'trace' })).toBeInTheDocument()
  })
})
