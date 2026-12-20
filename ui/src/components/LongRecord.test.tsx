import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Site } from '@/api/client'
import { LongRecord, thin } from '@/components/LongRecord'

const ELEPHANT_BUTTE = {
  source: 'usbr',
  source_id: '323',
  site_type: 'reservoir',
  name: 'Elephant Butte Reservoir',
} as Site

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('draws a reservoir from its time series, for as long as asked', async () => {
  const fetched = vi.fn(async (_url: string) => ({
    ok: true,
    json: async () => ({
      domain: { axes: { t: { values: ['1942-06-16T12:00:00Z', '2026-12-18T12:00:00Z'] } } },
      ranges: { storage: { values: [2302800, 414970] } },
    }),
  }))
  vi.stubGlobal('fetch', fetched)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LongRecord site={ELEPHANT_BUTTE} />
    </QueryClientProvider>,
  )
  expect(
    await screen.findByRole('img', {
      name: 'Water stored from 1942 to 2026, now 414,970 acre-feet',
    }),
  ).toBeTruthy()
  expect(screen.getByText(/Most in this time: 2,302,800 acre-feet, Jun 16, 1942/)).toBeTruthy()
  expect(fetched.mock.calls[0][0]).toBe(
    '/ogcapi/collections/reservoirs/locations/usbr-323-reservoir',
  )

  fireEvent.click(screen.getByRole('button', { name: '10 years' }))
  await vi.waitFor(() =>
    expect(fetched.mock.calls[1][0]).toMatch(/datetime=\d{4}-\d\d-\d\d\/\.\.$/),
  )
})

it('keeps the highs, the lows and the end when it drops points', () => {
  const levels = Array.from({ length: 5000 }, (_, at) => ({ at, value: 100 }))
  levels[1234].value = 900
  levels[4321].value = 1
  const kept = thin(levels)
  expect(kept.length).toBeLessThan(900)
  expect(kept).toContain(levels[1234])
  expect(kept).toContain(levels[4321])
  expect(kept.at(-1)).toBe(levels[4999])
})
