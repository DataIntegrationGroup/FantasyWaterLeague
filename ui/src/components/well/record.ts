import type { WellLevel } from '@/api/client'

const YEAR_MS = 365.25 * 24 * 60 * 60 * 1000
const SPAN_YEARS = 5
const MAX_MOMENTS = 5

/** A level at a time, in milliseconds. */
export type Level = { at: number; depth: number }
export type Moment = Level & { title: string; text: string }

export const toLevels = (levels: WellLevel[]): Level[] =>
  levels.map(({ measured_at, depth }) => ({ at: new Date(measured_at).getTime(), depth }))

/** The depth at a time. Between two measurements, along a straight line. */
export function depthAt(levels: Level[], at: number): number {
  let low = 0
  let high = levels.length - 1
  if (at <= levels[low].at) return levels[low].depth
  if (at >= levels[high].at) return levels[high].depth
  while (high - low > 1) {
    const middle = (low + high) >> 1
    if (levels[middle].at <= at) low = middle
    else high = middle
  }
  const [before, after] = [levels[low], levels[high]]
  return (
    before.depth + ((after.depth - before.depth) * (at - before.at)) / (after.at - before.at || 1)
  )
}

/** What stands out in a record, in order. It says what the water did, and not why. */
export function momentsOf(levels: Level[]): Moment[] {
  const depths = levels.map(({ depth }) => depth)
  const range = Math.max(...depths) - Math.min(...depths)
  const first = levels[0]
  const last = levels[levels.length - 1]
  const feet = ({ at, depth }: Level) => `${depth.toFixed(1)} feet down, ${formatMonth(at)}`
  const found: Moment[] = []

  const highest = levels.reduce((best, level) => (level.depth < best.depth ? level : best))
  const lowest = levels.reduce((best, level) => (level.depth > best.depth ? level : best))
  found.push({ ...highest, title: 'Highest water on record', text: feet(highest) })
  found.push({ ...lowest, title: 'Lowest water on record', text: feet(lowest) })

  for (const way of [1, -1]) {
    let most: { from: Level; to: Level; change: number } | null = null
    let start = 0
    for (let end = 0; end < levels.length; end++) {
      while (levels[end].at - levels[start].at > SPAN_YEARS * YEAR_MS) start++
      for (let from = start; from < end; from++) {
        const change = way * (levels[end].depth - levels[from].depth)
        if (!most || change > most.change) most = { from: levels[from], to: levels[end], change }
      }
    }
    if (most && most.change > range * 0.25) {
      const years = Math.max(Math.round((most.to.at - most.from.at) / YEAR_MS), 1)
      found.push({
        ...most.to,
        title: `${way > 0 ? 'Fell' : 'Rose'} ${most.change.toFixed(1)} feet`,
        text: `in about ${years === 1 ? 'a year' : `${years} years`}, by ${formatMonth(most.to.at)}`,
      })
    }
  }
  found.push({ ...first, title: 'First measured', text: feet(first) })
  found.push({ ...last, title: 'Latest measurement', text: feet(last) })

  // Moments too close together would hide each other. The ones found first matter most.
  const apart = (last.at - first.at) * 0.07
  const kept: Moment[] = []
  for (const moment of found) {
    if (kept.every(({ at }) => Math.abs(at - moment.at) > apart)) kept.push(moment)
  }
  return kept.slice(0, MAX_MOMENTS).sort((a, b) => a.at - b.at)
}

export const yearOf = (at: number) => new Date(at).getFullYear()

export const formatMonth = (at: number) =>
  new Date(at).toLocaleDateString('en-US', {
    timeZone: 'America/Denver',
    month: 'long',
    year: 'numeric',
  })
