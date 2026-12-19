import { type PointerEvent, useState } from 'react'
import type { SiteType, Slots } from '@/api/client'
import { formatHour, SITE_TYPES } from '@/sites'

const SLOT_MS = 3 * 60 * 60 * 1000
// The game starts at 5 PM, so the first midnight is 7 hours in, out of 120.
const MIDNIGHTS = ['Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, index) => ({
  day,
  x: ((7 + 24 * index) / 120) * 100,
}))
// The least the scale covers, in feet or inches, so ripples don't look like floods.
const MIN_SPAN = 0.1

type Props = {
  type: SiteType
  /** When the game started. */
  start: string
  measured?: Slots
  forecast?: Slots | null
  /** How many three-hour steps of the measurements to show. */
  steps?: number
}

/** Water level, or rain so far, over one game. Up is always more water. */
export function Hydrograph({ type, start, measured = [], forecast, steps }: Props) {
  const [hovered, setHovered] = useState<number | null>(null)
  const unit = type === 'rain_gauge' ? 'in' : 'ft'
  const shown = toLevels(type, measured.slice(0, steps))
  const expected = toLevels(type, forecast ?? [])
  const values = [...shown, ...expected].filter((value) => value !== null)
  const last = shown.findLastIndex((value) => value !== null)

  if (values.length === 0) {
    return <p className="flex h-24 items-center text-sm text-muted-foreground">No readings yet</p>
  }

  // Only what is on screen sets the scale, so it can't give away what comes next.
  const low = Math.min(...values)
  const span = Math.max(Math.max(...values) - low, MIN_SPAN)
  const y = (value: number) => {
    const up = (value - low) / span
    return 8 + 84 * (type === 'groundwater_well' ? up : 1 - up)
  }
  const slots = Math.max(measured.length, forecast?.length ?? 0)
  const x = (slot: number) => ((slot + 1) / slots) * 100
  const path = (levels: Slots) =>
    levels.flatMap((value, slot) => (value === null ? [] : [`${x(slot)},${y(value)}`])).join(' ')

  function hover(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const slot = Math.ceil(((event.clientX - box.left) / box.width) * slots) - 1
    setHovered(Math.min(Math.max(slot, 0), slots - 1))
  }

  const level = (value: number | null | undefined) =>
    value === null || value === undefined ? null : `${value.toFixed(2)} ${unit}`
  const at = hovered ?? (last >= 0 ? last : null)
  const readout =
    at === null
      ? null
      : [
          formatHour(new Date(new Date(start).getTime() + (at + 1) * SLOT_MS)),
          level(shown[at]),
          level(expected[at]) && `forecast ${level(expected[at])}`,
        ]

  return (
    <figure className="flex flex-col gap-1">
      <div
        role="img"
        aria-label={`${SITE_TYPES[type].measures} chart${last >= 0 ? `, now ${level(shown[last])}` : ''}`}
        className="relative h-24 touch-pan-y"
        onPointerMove={hover}
        onPointerLeave={() => setHovered(null)}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="size-full overflow-visible"
        >
          {MIDNIGHTS.map(({ day, x }) => (
            <line
              key={day}
              x1={x}
              x2={x}
              y1={0}
              y2={100}
              stroke="var(--border)"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {hovered !== null && (
            <line
              x1={x(hovered)}
              x2={x(hovered)}
              y1={0}
              y2={100}
              stroke="var(--muted-foreground)"
              vectorEffect="non-scaling-stroke"
            />
          )}
          <polyline
            points={path(expected)}
            fill="none"
            stroke="var(--muted-foreground)"
            strokeWidth={1.5}
            strokeDasharray="6 4"
            vectorEffect="non-scaling-stroke"
          />
          <polyline
            points={path(shown)}
            fill="none"
            stroke={`var(--${SITE_TYPES[type].color})`}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {last >= 0 && (
          <span
            className="absolute size-2 -translate-1/2 rounded-full ring-2 ring-background"
            style={{
              left: `${x(last)}%`,
              top: `${y(shown[last] as number)}%`,
              background: `var(--${SITE_TYPES[type].color})`,
            }}
          />
        )}
      </div>
      <div aria-hidden="true" className="relative h-4 text-xs text-muted-foreground">
        {MIDNIGHTS.slice(0, -1).map(({ day, x }) => (
          <span key={day} className="absolute" style={{ left: `${x}%` }}>
            {day}
          </span>
        ))}
      </div>
      <figcaption className="min-h-4 text-xs text-muted-foreground tabular-nums">
        {readout?.filter(Boolean).join(' · ')}
      </figcaption>
    </figure>
  )
}

/** Names the two lines. One of these serves every chart on a page. */
export function HydrographLegend() {
  return (
    <p className="flex flex-wrap gap-4 text-xs text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <span className="w-5 border-t-2 border-foreground" /> Measured
      </span>
      <span className="flex items-center gap-1.5">
        <span className="w-5 border-t-2 border-dashed border-muted-foreground" /> Forecast
      </span>
    </p>
  )
}

/** Rain adds up over the game. Water levels are drawn as they are. */
function toLevels(type: SiteType, slots: Slots): Slots {
  if (type !== 'rain_gauge') return slots
  let total = 0
  return slots.map((value) => {
    if (value === null) return null
    total += value
    return total
  })
}
