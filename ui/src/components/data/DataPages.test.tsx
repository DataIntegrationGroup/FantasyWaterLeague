import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '@/App'
import type { SiteFeature } from '@/api/client'
import { parseCsv } from '@/api/stac'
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

const CSV = `week,source,source_id,site_type,name,url,points,slots,lon,lat
2026-07-06,usgs,USGS-1,stream_gauge,"PECOS R, ""OLD"" BRIDGE",https://example.org,5.0,1||2,-105,35
2026-07-06,cocorahs,NM-2,rain_gauge,Taos,https://example.org,,,-105.5,36.4
`
const ITEM = {
  id: 'game-2026-07-06',
  collection: 'games',
  properties: {
    title: 'Week of July 6, 2026',
    start_datetime: '2026-07-06T23:00:00Z',
    end_datetime: '2026-07-11T23:00:00Z',
    'table:row_count': 2,
    'table:columns': [{ name: 'points', type: 'double', description: 'Points earned' }],
  },
  assets: { csv: { href: 'https://files.example/game.csv', title: 'CSV', type: 'text/csv' } },
}

const RECORD = {
  id: ITEM.id,
  collection: 'games',
  time: { interval: [ITEM.properties.start_datetime, ITEM.properties.end_datetime] },
  properties: { title: ITEM.properties.title, description: '', formats: [{ name: 'CSV' }] },
  links: [],
}

const SITE = {
  id: 'usgs-USGS-1-stream_gauge',
  time: null,
  properties: { title: 'Pecos River near Pecos', description: 'Stream gauge.' },
  links: [
    { rel: 'about', href: 'https://example.org' },
    { rel: 'enclosure', type: 'text/csv', href: 'https://files.example/pecos.csv' },
  ],
}

const AREA = {
  id: 'river_basin-upper-rio-grande',
  time: null,
  properties: { title: 'Upper Rio Grande', description: 'River basin in New Mexico.' },
  links: [{ rel: 'related', href: 'https://example.org/sites?river_basin=Upper' }],
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const body = url.includes('/ogcapi/collections/sites/')
        ? { features: [SITE], numberMatched: 1 }
        : url.includes('/ogcapi/collections/areas/')
          ? { features: [AREA], numberMatched: 1 }
          : url.includes('/ogcapi/collections/seasons/')
            ? { features: [], numberMatched: 0 }
            : url.includes('/ogcapi/')
              ? { features: [RECORD], numberMatched: 1 }
              : url.includes('/items/')
                ? ITEM
                : url.includes('/sites')
                  ? { type: 'FeatureCollection', features: [] }
                  : null
      return { ok: true, json: async () => body, text: async () => CSV }
    }),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function renderAt(path: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  )
}

it('lists files and filters them by date', async () => {
  renderAt('/data')
  expect(await screen.findByText('Week of July 6, 2026')).toBeTruthy()

  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-07-01' } })
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'july 6' } })
  expect(
    await screen.findByRole('link', { name: /q=july%206&datetime=2026-07-01\/\.\.&limit=10/ }),
  ).toBeTruthy()

  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-06-01' } })
  expect(await screen.findByText(/first date is after the second/)).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Seasons' }))
  expect(await screen.findByText(/No finished seasons match/)).toBeTruthy()
})

it('offers each site and the list of all of them to download', async () => {
  renderAt('/data?collection=sites')
  const pecos = await screen.findByRole('link', { name: 'CSV for Pecos River near Pecos' })
  expect(pecos.getAttribute('href')).toBe('https://files.example/pecos.csv')
  expect(await screen.findByRole('link', { name: 'CSV for all sites' })).toBeTruthy()
})

it('lists basins with the way to their sites, and no dates', async () => {
  renderAt('/data')
  fireEvent.click(await screen.findByRole('button', { name: 'Basins and aquifers' }))
  const sites = await screen.findByRole('link', { name: 'Sites in Upper Rio Grande' })
  expect(sites.getAttribute('href')).toBe('https://example.org/sites?river_basin=Upper')
  expect(screen.queryByLabelText('From')).toBeNull()
})

it('opens a file and shows a site picked on the map', async () => {
  renderAt('/data')
  fireEvent.click(await screen.findByText('Week of July 6, 2026'))

  expect(await screen.findByText('Showing 2 of 2, most points first')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'CSV' }).getAttribute('href')).toBe(
    'https://files.example/game.csv',
  )
  fireEvent.click(screen.getByText('Point 1'))
  expect(await screen.findByText('Points earned')).toBeTruthy()

  fireEvent.change(screen.getByLabelText('Search sites'), { target: { value: 'taos' } })
  expect(screen.getByText('Showing 1 of 1, most points first')).toBeTruthy()
})

it('reads names with commas and quotes, and empty values', () => {
  const [pecos, taos] = parseCsv(CSV)
  expect(pecos.name).toBe('PECOS R, "OLD" BRIDGE')
  expect(pecos.slots).toBe('1||2')
  expect(taos.points).toBe('')
  expect(taos.lat).toBe('36.4')
})
