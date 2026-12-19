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
    properties: { id, site_type, name: `Site ${id}`, source_id: `S-${id}` },
  })),
}
const OPTIONS = {
  starts: [{ week: '2026-07-06', turns: 2 }],
  lineup: { stream_gauge: 1, groundwater_well: 1, rain_gauge: 1 },
  max_trades: 1,
}
const POOL = SITES.map(([site_id]) => ({ site_id, points: site_id }))

function replayAt(turn: number, lineup: number[]): Replay {
  const history = [1, 2].slice(0, turn).map((number) => ({
    turn: number,
    start: `2026-07-${number === 1 ? '06' : '13'}T17:00:00-06:00`,
    end: `2026-07-${number === 1 ? '11' : '18'}T17:00:00-06:00`,
    points: 10,
    sites: lineup.map((site_id) => ({ site_id, points: 10 / lineup.length })),
  }))
  return { id: 7, first_week: '2026-07-06', turn, turns: 2, points: 10 * turn, history }
}

let posts: { url: string; body: unknown }[]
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
    // Chrome's returns a promise, which must not leak out of an effect.
    Element.prototype.scrollTo = () => Promise.resolve()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          posts.push({ url, body: JSON.parse(String(init.body)) })
          return { ok: answer.status < 400, status: answer.status, json: async () => answer.body }
        }
        const body = url.includes('/sites')
          ? CATALOG
          : url.endsWith('/options')
            ? OPTIONS
            : url.includes('/pool')
              ? POOL
              : url.endsWith('/replays/7')
                ? replayAt(1, [1, 3, 4])
                : url.endsWith('/replays')
                  ? []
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
    renderAt('/replay')
    const play = await screen.findByRole('button', { name: 'Play the first week' })
    expect(play).toBeDisabled()

    fireEvent.click(await screen.findByRole('button', { name: 'Pick Site 2' }))
    expect(screen.getByRole('button', { name: 'Pick Site 1' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Fill at random' }))
    expect(screen.getByText('3 of 3 picked')).toBeInTheDocument()
    fireEvent.click(play)

    expect(await screen.findByText('Week 1 of 2')).toBeInTheDocument()
    expect(posts).toEqual([
      { url: '/api/v1/replays', body: { first_week: '2026-07-06', site_ids: [2, 3, 4] } },
    ])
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

    expect(await screen.findByText('1 of 1 trades')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Trade Site 3', hidden: true })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Trade and play week 2', hidden: true }))

    expect(await screen.findByText('Final score')).toBeInTheDocument()
    expect(posts).toEqual([
      { url: '/api/v1/replays/7/turns', body: { turn: 2, trades: [{ drop: 1, add: 5 }] } },
    ])
    await waitFor(() => expect(screen.queryByText(/Play week/)).not.toBeInTheDocument())
  })

  it('shows why a turn was refused', async () => {
    answer = { status: 422, body: { detail: 'That turn was already played' } }
    renderAt('/replay/7')
    fireEvent.click(await screen.findByRole('button', { name: 'Play week 2' }))
    expect(await screen.findByText('That turn was already played')).toBeInTheDocument()
  })
})
