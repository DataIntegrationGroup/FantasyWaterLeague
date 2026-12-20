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

const SEASON = {
  id: 7,
  first_week: '2026-08-10',
  turn: 2,
  turns: 5,
  points: 126.65,
  history: [{ turn: 1, start: '2026-08-10T17:00:00-06:00' }],
}

const WEEKLY_HUNT = {
  id: 4,
  week: '2026-12-14',
  points: 15,
  total_clues: 5,
  penalty: 5,
  finished: false,
  clues: [
    { text: 'Find a well.', status: 'solved', points: 15, guesses: [], hint: null },
    { text: 'Find a stream gauge.', status: 'open', points: 20, guesses: [], hint: null },
  ],
}

const LEADERBOARD = {
  min_season_weeks: 5,
  seasons: [
    {
      rank: 1,
      team: { name: 'River Otters', color: 'juniper', emblem: 'fish' },
      is_you: true,
      points: 61.18,
      first_week: '2026-06-01',
      weeks: 10,
    },
    { rank: 2, team: null, is_you: false, points: 40, first_week: '2026-06-08', weeks: 5 },
  ],
  hunt_week: '2026-12-14',
  hunt: [],
}

const RECORD = {
  id: 'usgs-USGS-1-stream_gauge',
  time: { interval: ['2007-10-01', '..'] },
  properties: {
    title: 'Rio Grande at Embudo',
    description: 'Stream gauge 20 miles from Taos, New Mexico.',
    provider: 'U.S. Geological Survey',
    parameter: 'Gage height',
    unit: 'ft',
  },
  links: [{ rel: 'about', href: 'https://example.org/embudo' }],
}

function stubApi(sites: SiteFeature[], observations: Observation[] = [], replays: object[] = []) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return { ok: true, json: async () => JSON.parse(`${init.body}`) }
      const body = url.includes('/observations')
        ? observations
        : /\/sites(\?|$)/.test(url)
          ? { type: 'FeatureCollection', features: sites }
          : url.endsWith('/history')
            ? {
                well_depth: 575,
                aquifer: 'San Andres Limestone',
                levels: [
                  { measured_at: '1994-03-20T12:00:00Z', depth: 131.5 },
                  { measured_at: '2026-11-06T17:50:00Z', depth: 129.72 },
                ],
              }
            : url.startsWith('/ogcapi/')
              ? RECORD
              : url.endsWith('/outlook')
                ? outlookOf(url)
                : url.endsWith('/scores')
                  ? { start: GAME_START, end: GAME_START, scores: [{ site_id: 1, points: 12.5 }] }
                  : url.endsWith('/replays')
                    ? replays
                    : url.endsWith('/team')
                      ? null
                      : url.endsWith('/hunts')
                        ? [WEEKLY_HUNT]
                        : url.endsWith('/leaderboard')
                          ? LEADERBOARD
                          : { status: 'ok' }
      return { ok: true, json: async () => body }
    }),
  )
}

function renderApp(path = '/sites') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[path]}>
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

  it('puts the sites on the map', async () => {
    stubApi([EMBUDO, MG030])
    renderApp()
    expect(await screen.findByText('Rio Grande at Embudo|MG-030')).toBeInTheDocument()
  })

  it('says when the API is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }))
    renderApp()
    expect(await screen.findByText("Can't reach the league")).toBeInTheDocument()
    expect(await screen.findByText('Could not load the sites.')).toBeInTheDocument()
  })

  it('explains the league to someone new', async () => {
    stubApi([EMBUDO, MG030])
    renderApp('/')
    expect(await screen.findByText('1 stream gauges')).toBeInTheDocument()
    expect(screen.getByText('How a week goes')).toBeInTheDocument()
    expect(screen.getByText('Why make a game of it?')).toBeInTheDocument()
    expect(screen.queryByText('Leaderboard', { selector: 'h2' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start a season' })).toHaveAttribute(
      'href',
      '/replay/new',
    )
  })

  it('names a new team', async () => {
    stubApi([EMBUDO])
    renderApp('/replay')
    expect(await screen.findByRole('button', { name: 'Start a season' })).toHaveAttribute(
      'href',
      '/replay/new',
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Name your team' }))
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Mud Puppies' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Chile red' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Turtle' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save team' }))
    expect(
      await screen.findByRole('heading', { name: 'Mud Puppies', hidden: true }),
    ).toBeInTheDocument()
    expect(document.documentElement.style.getPropertyValue('--team')).toBe('#b7301f')
  })

  it('leads back to the season being played, and to the sites that are rising', async () => {
    stubApi([EMBUDO], [], [SEASON])
    renderApp('/')
    expect(await screen.findByRole('button', { name: 'Set up week 3' })).toHaveAttribute(
      'href',
      '/replay/7',
    )
    fireEvent.click(await screen.findByRole('link', { name: /Rio Grande at Embudo/ }))
    expect(await screen.findByText('12.50 points')).toBeInTheDocument()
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
    await screen.findByText(/Embudo/)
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
    await screen.findByText(/Embudo/)
    const search = screen.getByLabelText('Find a site')
    fireEvent.change(search, { target: { value: 'embudo' } })
    fireEvent.click(screen.getByRole('button', { name: 'Rio Grande at Embudo' }))
    expect(await screen.findByText('12.50 points')).toBeInTheDocument()
    expect(screen.getByText(/Dec 14, 2026, 5:00 PM/)).toBeInTheDocument()
    expect(await screen.findByText('U.S. Geological Survey')).toBeInTheDocument()
    expect(screen.getByText('Oct 1, 2007')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open at the source' })).toHaveAttribute(
      'href',
      'https://example.org/embudo',
    )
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

  it('shows the leaderboard, and where to join it', async () => {
    stubApi([EMBUDO])
    renderApp('/leaderboard')

    expect(await screen.findByText('River Otters')).toBeTruthy()
    expect(screen.getByText('61.2')).toBeTruthy()
    expect(screen.getByText('10 weeks from Jun 1, 2026')).toBeTruthy()
    expect(screen.getByText('Unnamed team')).toBeTruthy()
    expect(screen.getByText('Be the first').getAttribute('href')).toBe('/hunt')
  })

  it('leads back to the hunt being played', async () => {
    stubApi([EMBUDO])
    renderApp('/replay')

    expect(await screen.findByText("You're on clue 2 of 5, with 15 points.")).toBeTruthy()
    expect(screen.getByText('Keep hunting').getAttribute('href')).toBe('/hunt/4')
  })
})
