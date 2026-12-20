import { useId, useState } from 'react'
import type { LineupType } from '@/api/client'
import { StaffGage } from '@/components/replay/StaffGage'
import { Slider } from '@/components/ui/slider'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { pointsFor } from '@/scoring'
import { LINEUP_TYPES, SITE_TYPES } from '@/sites'

type Example = {
  start?: { label: string; min: number; max: number; value: number }
  peak: { label: string; min: number; max: number; value: number }
  unit: string
}

const EXAMPLES: Record<LineupType, Example> = {
  stream_gauge: {
    start: { label: 'Water on Monday at 5 PM', min: 0.2, max: 8, value: 4 },
    peak: { label: 'Highest water that week', min: 0.2, max: 8, value: 5.6 },
    unit: 'ft',
  },
  groundwater_well: {
    start: { label: 'Depth to water on Monday at 5 PM', min: 10, max: 100, value: 60 },
    peak: { label: 'Shallowest depth that week', min: 10, max: 100, value: 54 },
    unit: 'ft',
  },
  rain_gauge: {
    peak: { label: 'Rain that week', min: 0, max: 4, value: 1.5 },
    unit: 'in',
  },
}

/** Move the water and see what it would score. */
export function ScoreTrier() {
  const [type, setType] = useState<LineupType>('stream_gauge')
  return (
    <div className="flex flex-col gap-6">
      <ToggleGroup
        aria-label="Kind of site"
        variant="outline"
        value={[type]}
        onValueChange={([next]) => {
          if (next) setType(next as LineupType)
        }}
      >
        {LINEUP_TYPES.map((kind) => (
          <ToggleGroupItem key={kind} value={kind}>
            {SITE_TYPES[kind].shortLabel}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Trier key={type} type={type} />
    </div>
  )
}

function Trier({ type }: { type: LineupType }) {
  const example = EXAMPLES[type]
  const [start, setStart] = useState(example.start?.value ?? 0)
  const [peak, setPeak] = useState(example.peak.value)
  const points = pointsFor(type, start, peak)

  return (
    <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
      <div className="flex h-52 shrink-0 items-stretch justify-center gap-5">
        <Scene type={type} start={start} peak={peak} max={example.peak.max} />
        <StaffGage points={points} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-5">
        {example.start && (
          <Amount {...example.start} unit={example.unit} value={start} onChange={setStart} />
        )}
        <Amount {...example.peak} unit={example.unit} value={peak} onChange={setPeak} />
        <div aria-live="polite">
          <p className="font-heading text-3xl font-semibold tabular-nums">
            {points.toFixed(1)} points
          </p>
          <p className="min-h-10 text-sm text-muted-foreground">
            {explain(type, start, peak, points)}
          </p>
        </div>
      </div>
    </div>
  )
}

function explain(type: LineupType, start: number, peak: number, points: number): string {
  if (points === 100) return 'No site earns more than 100 in a week.'
  if (type === 'rain_gauge') return `${peak.toFixed(1)} inches, at 10 points an inch.`
  if (points === 0) return "The water didn't rise, so it earns nothing. It never loses points."
  const rise = Math.abs(peak - start).toFixed(1)
  if (start < 1) return `Up ${rise} ft. Below 1 ft, the rise is measured against 1 ft.`
  return `Up ${rise} ft, which is ${points.toFixed(1)}% of ${start.toFixed(1)} ft.`
}

type AmountProps = {
  label: string
  min: number
  max: number
  unit: string
  value: number
  onChange: (value: number) => void
}

function Amount({ label, min, max, unit, value, onChange }: AmountProps) {
  const id = useId()
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex justify-between gap-3 text-sm">
        <span id={id}>{label}</span>
        <span className="shrink-0 font-medium tabular-nums">
          {value.toFixed(1)} {unit}
        </span>
      </div>
      <Slider
        aria-labelledby={id}
        min={min}
        max={max}
        step={0.1}
        value={[value]}
        onValueChange={(next) => onChange(Array.isArray(next) ? next[0] : next)}
      />
    </div>
  )
}

const TOP = 24
const BOTTOM = 196

/** The site in cross-section. The dashed line is where the water started. */
function Scene({
  type,
  start,
  peak,
  max,
}: {
  type: LineupType
  start: number
  peak: number
  max: number
}) {
  const color = `var(--${SITE_TYPES[type].color})`
  // A well counts down from the ground, and the others up from the bottom.
  const y = (value: number) => {
    const part = value / max
    return type === 'groundwater_well'
      ? TOP + 12 + part * (BOTTOM - TOP - 20)
      : BOTTOM - 8 - part * (BOTTOM - TOP - 16)
  }
  const ground = 'color-mix(in oklab, var(--muted-foreground) 30%, var(--background))'
  return (
    <svg viewBox="0 0 150 208" aria-hidden="true" className="h-full">
      {type === 'stream_gauge' && (
        <>
          <path d={`M8 ${y(peak)} H142 V${BOTTOM} H8 Z`} fill={color} opacity="0.75" />
          {/* The ground goes over the water, so the channel is narrow at the bottom. */}
          <path
            d={`M0 ${TOP} H14 L52 ${BOTTOM - 4} H98 L136 ${TOP} H150 V208 H0 Z`}
            fill={ground}
          />
        </>
      )}
      {type === 'groundwater_well' && (
        <>
          <rect x="0" y={TOP} width="150" height={208 - TOP} fill={ground} />
          <rect x="0" y={y(peak)} width="150" height={208 - y(peak)} fill={color} opacity="0.35" />
          <rect
            x="62"
            y={TOP - 12}
            width="26"
            height={BOTTOM - TOP + 12}
            fill="var(--background)"
          />
          <rect x="62" y={y(peak)} width="26" height={BOTTOM - y(peak)} fill={color} />
          <path
            d={`M62 ${TOP - 12} V${BOTTOM} H88 V${TOP - 12}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
        </>
      )}
      {type === 'rain_gauge' && (
        <>
          <rect x="50" y={y(peak)} width="50" height={BOTTOM - y(peak)} fill={color} />
          <path
            d={`M36 ${TOP - 14} L50 ${TOP + 2} V${BOTTOM} H100 V${TOP + 2} L114 ${TOP - 14}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
          {[1, 2, 3].map((inch) => (
            <g key={inch}>
              <path d={`M100 ${y(inch)} h-12`} stroke="currentColor" />
              <text x="108" y={y(inch) + 4} className="fill-muted-foreground text-[12px]">
                {inch} in
              </text>
            </g>
          ))}
        </>
      )}
      {type !== 'rain_gauge' && (
        <path
          d={`M0 ${y(start)} H150`}
          stroke="currentColor"
          strokeWidth="2"
          strokeDasharray="6 5"
        />
      )}
    </svg>
  )
}
