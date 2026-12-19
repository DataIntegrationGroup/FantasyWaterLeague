import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '@/App'
import type { Hunt, HuntClue, HuntMove, SiteFeature } from '@/api/client'
import { TooltipProvider } from '@/components/ui/tooltip'

// A button for each point on the map.
vi.mock('@/components/SiteMap', () => ({
  SiteMap: ({ sites, onSelect }: { sites: SiteFeature[]; onSelect: (id: number) => void }) =>
    sites.map(({ id }) => (
      <button type="button" key={id} onClick={() => onSelect(id)}>
        Point {id}
      </button>
    )),
}))

// The third rain gauge is 60 miles from the others.
const CATALOG = {
  type: 'FeatureCollection',
  features: [
    [1, 'rain_gauge', 34],
    [2, 'rain_gauge', 34.05],
    [3, 'rain_gauge', 34.9],
    [4, 'stream_gauge', 34],
  ].map(([id, site_type, lat]) => ({
    type: 'Feature',
    id,
    geometry: { type: 'Point', coordinates: [-106, lat] },
    properties: {
      id,
      site_type,
      name: `Site ${id}`,
      source: 'cocorahs',
      source_id: `S-${id}`,
      url: 'https://example.org',
      is_active: true,
    },
  })),
}

const RAIN: HuntClue = {
  text: 'Find the wettest rain gauge.',
  site_type: 'rain_gauge',
  week: '2026-07-06',
  status: 'open',
  points: 20,
  area: { coordinates: [-106, 34], miles: 40 },
  hint: null,
  guesses: [],
  revealed: null,
}
const STREAM: HuntClue = {
  ...RAIN,
  text: 'Find a stream gauge.',
  site_type: 'stream_gauge',
  week: null,
  area: null,
}

let hunt: Hunt

/** Plays like the server: site 2 is the answer to the first clue, site 4 to the second. */
function play({ clue, kind, site_id = 0 }: HuntMove) {
  const clues = [...hunt.clues]
  const at = clues[clue]
  const correct = site_id === (clue === 0 ? 2 : 4)
  if (kind === 'hint') {
    clues[clue] = { ...at, points: at.points - 5, hint: { coordinates: [-106, 34.05], miles: 2 } }
  } else if (kind === 'reveal') {
    const revealed = { site_id: clue === 0 ? 2 : 4, correct: true, reason: 'It fits.' }
    clues[clue] = { ...at, status: 'revealed', points: 0, revealed }
  } else {
    const reason = correct ? 'It fits.' : 'Too dry.'
    const guesses = [...at.guesses, { site_id, correct, reason }]
    clues[clue] = correct
      ? { ...at, guesses, status: 'solved' }
      : { ...at, guesses, points: at.points - 5 }
  }
  const settled = clues[clue].status !== 'open'
  if (settled && clue === 0) clues.push(STREAM)
  const points = clues.reduce((sum, each) => sum + (each.status === 'solved' ? each.points : 0), 0)
  hunt = { ...hunt, clues, points, finished: settled && clue === 1 }
}

beforeEach(() => {
  // Numbers jump instead of counting up.
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  hunt = {
    id: 5,
    week: null,
    points: 0,
    total_clues: 2,
    penalty: 5,
    finished: false,
    clues: [RAIN],
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') play(JSON.parse(`${init.body}`))
      const body = url.includes('/hunts/sites/')
        ? { record: null, weeks: [{ week: '2026-07-06', change: 1.25 }] }
        : url.includes('/hunts/')
          ? hunt
          : url.includes('/sites')
            ? CATALOG
            : null
      return { ok: true, json: async () => body }
    }),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function renderHunt() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <MemoryRouter initialEntries={['/hunt/5']}>
          <App />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  )
}

const press = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }))

it('plays a hunt from the first clue to the score', async () => {
  renderHunt()

  expect(await screen.findByText('Find the wettest rain gauge.')).toBeTruthy()
  // Only rain gauges, and only inside the clue's area.
  expect(screen.queryByText('Point 3')).toBeNull()
  expect(screen.queryByText('Point 4')).toBeNull()

  await press('Point 1')
  expect(await screen.findByText('1.25 in of rain')).toBeTruthy()
  await press('Answer with this rain gauge')
  expect(await screen.findByText(/Not this one. Too dry./)).toBeTruthy()
  expect(screen.getByText(/Worth 15 points/)).toBeTruthy()

  await press('Point 2')
  await press('Answer with this rain gauge')
  expect(await screen.findByText('You found it')).toBeTruthy()
  expect(screen.getByText('+15')).toBeTruthy()

  await press('Next clue')
  expect(await screen.findByText('Find a stream gauge.')).toBeTruthy()
  await press('Show me the answer')
  await press('Show it for 0 points')
  expect(await screen.findByText('One that fits')).toBeTruthy()

  await press('See how you did')
  expect(await screen.findByText(/with 1 of 2 clues solved/)).toBeTruthy()
})

it('narrows the map with a hint', async () => {
  renderHunt()
  await press('Get a hint')

  expect(await screen.findByText('Look inside the circle')).toBeTruthy()
  expect(screen.queryByText('Point 1')).toBeNull()
  expect(screen.getByText('Point 2')).toBeTruthy()
  expect(screen.getByText(/Worth 15 points/)).toBeTruthy()
})
