import type { Site } from '@/api/client'
import { recordId } from '@/api/records'

/** Readings as time series: OGC API - Environmental Data Retrieval. */
const COLLECTIONS = { reservoir: 'reservoirs', snow_station: 'snowpack' }

export type Level = { at: number; value: number }

/** Coverage JSON, as far as we read it. */
type Coverage = {
  domain: { axes: { t: { values: string[] } } }
  ranges: Record<string, { values: (number | null)[] }>
}

/** Where to ask for a site's readings since a day like 2016-12-20, or for all of them. */
export function seriesPath(site: Site, since?: string): string {
  const collection = COLLECTIONS[site.site_type as keyof typeof COLLECTIONS]
  const path = `/ogcapi/collections/${collection}/locations/${encodeURIComponent(recordId(site))}`
  return since ? `${path}?datetime=${since}/..` : path
}

export async function getSeries(path: string): Promise<Level[]> {
  const response = await fetch(path)
  if (!response.ok) throw new Error(`${path} failed: ${response.status}`)
  const coverage: Coverage = await response.json()
  const [range] = Object.values(coverage.ranges)
  return coverage.domain.axes.t.values.flatMap((time, index) => {
    const value = range.values[index]
    return value === null ? [] : [{ at: Date.parse(time), value }]
  })
}
