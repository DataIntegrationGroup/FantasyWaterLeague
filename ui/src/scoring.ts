import type { SiteType } from '@/api/client'

const MAX_POINTS = 100
const POINTS_PER_INCH = 10
const MIN_BASE_FT = 1

/**
 * Points for one site, to explain the rules. Real scores come from api/app/scoring.py.
 * `start` and `peak` are feet of water, or feet down to it for a well. Rain ignores `start`.
 */
export function pointsFor(type: SiteType, start: number, peak: number): number {
  if (type === 'rain_gauge') return Math.min(peak * POINTS_PER_INCH, MAX_POINTS)
  const rise = type === 'groundwater_well' ? start - peak : peak - start
  return Math.min(Math.max((100 * rise) / Math.max(start, MIN_BASE_FT), 0), MAX_POINTS)
}

/** Points at the end of each three-hour step of a stream's week. */
export function runningPoints(first: number, steps: number[]): number[] {
  let peak = first
  return steps.map((level) => {
    peak = Math.max(peak, level)
    return pointsFor('stream_gauge', first, peak)
  })
}

/** A flash flood on the Rio Ojo Caliente at La Madera, in the week of July 6, 2026. */
export const EXAMPLE = {
  site: 'Rio Ojo Caliente at La Madera',
  week: '2026-07-06',
  first: 2.32,
  steps: [
    2.32, 2.33, 2.33, 2.33, 2.34, 2.34, 2.34, 3.36, 3.06, 2.53, 2.45, 2.42, 2.41, 2.4, 2.4, 2.39,
    2.38, 2.38, 2.38, 2.38, 2.37, 2.38, 2.37, 2.36, 2.35, 2.34, 2.35, 2.35, 2.36, 2.36, 2.36, 2.34,
    2.33, 2.33, 2.34, 2.34, 2.35, 2.36, 2.35, 2.34,
  ],
}
