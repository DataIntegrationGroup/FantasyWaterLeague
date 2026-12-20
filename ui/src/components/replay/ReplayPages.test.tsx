import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import type { Replay, SiteType } from '@/api/client'
import { TooltipProvider } from '@/components/ui/tooltip'

vi.mock('@/components/SiteMap', () => ({ SiteMap: () => null }))

const SITES: [number, SiteType][] = [
  [1, 'stream_gauge'],
  [2, 'stream_gauge'],
  [3, 'groundwater_well'],
  [4, 'rain_gauge'],
  [5, 'stream_gauge'],
]
const CATALOG = {
  type: 'FeatureCollection',
  features: SITES.map(([id, site_type]) => ({
    type: 'Feature',
    id,
    geometry: { type: 'Point', coordinates: [-106, 36] },
    properties: { id, source: 'usgs', site_type, name: `Site ${id}`, source_id: `S-${id}` },
  })),
}
const OPTIONS = {
  starts: [{ week: '2026-07-06', turns: 2 }],
  lineup: { stream_gauge: 1, groundwater_well: 1, rain_gauge: 1 },
  max_trades: 1,
  max_bets: 1,
  bet_points: 10,
}
const POOL = {
  sites: SITES.map(([site_id]) => ({
    site_id,
    weeks: [{ week: '2026-06-29', points: site_id, change: 0.25 }],
    usual: { points: site_id, change: 0.25 },
    forecast: site_id === 5 ? { points: 8, change: 0.5, first: 4, slots: [4, 4.5] } : null,
  })),
  bets: [
    { site_id: 5, line: 6.5 },
    { site_id: 4, line: 2 },
  ],
}
// Two steps: everything is earned in the second.
const RUN = {
  start: '2026-07-06T17:00:00-06:00',
  end: '2026-07-11T17:00:00-06:00',
  sites: SITES.map(([site_id]) => ({
    site_id,
    first: 4,
    slots: [4, 5],
    points: [0, 7],
    forecast: null,
  })),
}

function replayAt(turn: number, lineup: number[]): Replay {
  const history = [1, 2].slice(0, turn).map((number) => ({
    turn: number,
    start: `2026-07-${number === 1 ? '06' : '13'}T17:00:00-06:00`,
    end: `2026-07-${number === 1 ? '11' : '18'}T17:00:00-06:00`,
    points: 10,
    sites: lineup.map((site_id) => ({ site_id, points: 10 / lineup.length })),
    bets: number === 1 ? [{ site_id: 5, over: true, line: 6.5, points: 7, won: true }] : [],
  }))
  return { id: 7, first_week: '2026-07-06', turn, turns: 2, points: 10 * turn, history }
}

let posts: { url: string; body: unknown }[]
let catalogUp: boolean
let answer: { status: number; body: unknown }

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  )
}

describe('replays', () => {
  beforeEach(() => {
    posts = []
    catalogUp = true
    // Chrome's returns a promise, which must not leak out of an effect.
    Element.prototype.scrollTo = () => Promise.resolve()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          posts.push({ url, body: JSON.parse(String(init.body)) })
          return { ok: answer.status < 400, status: answer.status, json: async () => answer.body }
        }
        if (url.startsWith('/ogcapi/') && !catalogUp) return { ok: false, status: 500 }
        const body = url.startsWith('/ogcapi/')
          ? { features: [{ id: 'usgs-S-5-stream_gauge' }], numberMatched: 1 }
          : url.includes('/sites')
            ? CATALOG
            : url.endsWith('/options')
              ? OPTIONS
              : url.includes('/pool')
                ? POOL
                : url.includes('/turns/')
                  ? RUN
                  : url.endsWith('/replays/7')
                    ? replayAt(1, [1, 3, 4])
                    : url.endsWith('/replays')
                      ? []
                      : url.endsWith('/team')
                        ? null
                        : { status: 'ok' }
        return { ok: true, status: 200, json: async () => body }
      }),
    )
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('starts a replay with a full lineup', async () => {
    answer = { status: 201, body: replayAt(1, [2, 3, 4]) }
    renderAt('/replay/new')
    const next = await screen.findByRole('button', { name: 'Next: bets' })
    expect(next).toBeDisabled()

    fireEvent.click(await screen.findByRole('button', { name: 'Pick a stream' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Pick Site 2' }))
    // That was the only place for a stream, so the list closes.
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Remove Site 2' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Fill at random' }))
    expect(screen.getByText('3 of 3 picked')).toBeInTheDocument()
    fireEvent.click(next)
    const bet = within(await screen.findByRole('group', { name: 'Bet on Site 5' }))
    fireEvent.click(bet.getByRole('button', { name: 'over' }))
    const other = within(screen.getByRole('group', { name: 'Bet on Site 4' }))
    expect(other.getByRole('button', { name: 'under' })).toBeDisabled()
    expect(screen.getByText('All your bets are in')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Play week 1' }))

    // The week unfolds first, and gives nothing away.
    expect(await screen.findByText('0.0 points')).toBeInTheDocument()
    expect(screen.getByText('Open')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Skip to the end' }))
    // Seven points from each of three sites, and the bet.
    expect(screen.getByText('31.0 points')).toBeInTheDocument()
    expect(screen.getByText('Won')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'See the result' }))
    expect(screen.getByText(/You won 1 of 1 bet/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Set up week 2' }))
    expect(await screen.findByText('0 of 1 trades made')).toBeInTheDocument()
    expect(posts).toEqual([
      {
        url: '/api/v1/replays',
        body: {
          first_week: '2026-07-06',
          site_ids: [2, 3, 4],
          bets: [{ site_id: 5, over: true }],
        },
      },
    ])
  })

  it('shows what is known about a site before it is picked', async () => {
    renderAt('/replay/new')
    fireEvent.click(await screen.findByRole('button', { name: 'Pick a stream' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Site 5' }))
    expect(screen.getByText('Rises 0.25 ft, 5.0 points')).toBeInTheDocument()
    expect(screen.getByText('Rises 0.50 ft, 8.0 points')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Gage height chart' })).toBeInTheDocument()
  })

  it('finds sites by asking the catalog, and shows the request', async () => {
    renderAt('/replay/new')
    fireEvent.click(await screen.findByRole('button', { name: 'Pick a stream' }))
    fireEvent.change(await screen.findByLabelText('Search sites'), { target: { value: 'taos' } })
    fireEvent.change(screen.getByLabelText('Part of the state'), {
      target: { value: 'Northeast' },
    })
    fireEvent.click(screen.getByRole('switch', { name: 'Show query' }))
    const request = await screen.findByRole('link', {
      name: /type=stream_gauge&q=taos&bbox=-106.2,34.6,-103,37.1&limit=2000/,
    })
    expect(request.getAttribute('href')).toMatch(/^http.*\/ogcapi\/collections\/sites\/items/)
    expect(await screen.findByText('Showing 1 of 1, most points first')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pick Site 5' })).toBeInTheDocument()
  })

  it('still searches names when the catalog is down', async () => {
    catalogUp = false
    renderAt('/replay/new')
    fireEvent.click(await screen.findByRole('button', { name: 'Pick a stream' }))
    fireEvent.change(await screen.findByLabelText('Search sites'), { target: { value: 'site 2' } })
    expect(await screen.findByText(/only looks at names and IDs/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pick Site 2' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pick Site 5' })).not.toBeInTheDocument()
  })

  it('trades a site and plays the next week', async () => {
    answer = { status: 200, body: replayAt(2, [5, 3, 4]) }
    renderAt('/replay/7')
    const trade = await screen.findByRole('button', { name: 'Trade Site 1' })
    await waitFor(() => expect(trade).toBeEnabled())
    fireEvent.click(trade)
    const picker = within(await screen.findByRole('dialog'))
    const pick = await picker.findByRole('button', { name: 'Pick Site 5' })
    expect(picker.queryByRole('button', { name: 'Pick Site 3' })).not.toBeInTheDocument()
    fireEvent.click(pick)

    expect(await screen.findByText('1 of 1 trades made')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Trade Site 3', hidden: true })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Next: bets', hidden: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Play week 2', hidden: true }))

    fireEvent.click(await screen.findByRole('button', { name: 'Skip to the end' }))
    fireEvent.click(screen.getByRole('button', { name: 'See the result' }))
    expect(await screen.findByText('Final score')).toBeInTheDocument()
    expect(posts).toEqual([
      {
        url: '/api/v1/replays/7/turns',
        body: { turn: 2, trades: [{ drop: 1, add: 5 }], bets: [] },
      },
    ])
    await waitFor(() => expect(screen.queryByText(/Set up week/)).not.toBeInTheDocument())
  })

  it('shows why a turn was refused', async () => {
    answer = { status: 422, body: { detail: 'That turn was already played' } }
    renderAt('/replay/7')
    const next = await screen.findByRole('button', { name: 'Next: bets' })
    await waitFor(() => expect(next).toBeEnabled())
    fireEvent.click(next)
    fireEvent.click(screen.getByRole('button', { name: 'Play week 2' }))
    expect(await screen.findByText('That turn was already played')).toBeInTheDocument()
  })
})
