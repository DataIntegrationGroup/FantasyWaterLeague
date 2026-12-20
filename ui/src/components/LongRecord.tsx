import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { type PointerEvent, useMemo, useState } from 'react'
import type { Site, SiteType } from '@/api/client'
import { getSeries, type Level, seriesPath } from '@/api/edr'
import { RequestLine } from '@/components/data/RequestLine'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { formatAmount, formatDay, SITE_TYPES } from '@/sites'

type Span = '1' | '10' | 'all'
const SPANS: Record<Span, string> = { '1': '1 year', '10': '10 years', all: 'All' }
// More than the chart has pixels for would only slow it down.
const MAX_POINTS = 800

/** Years of daily readings, from the league's own OGC API. */
export function LongRecord({ site }: { site: Site }) {
  const snow = site.site_type === 'snow_station'
  // There are ten winters of snow, so all of it is the ten years.
  const spans = (Object.keys(SPANS) as Span[]).filter((id) => !snow || id !== 'all')
  const [span, setSpan] = useState<Span>(snow ? '10' : 'all')
  const path = seriesPath(site, span === 'all' ? undefined : yearsAgo(Number(span)))
  const series = useQuery({
    queryKey: ['series', path],
    queryFn: () => getSeries(path),
    staleTime: 60 * 60_000,
    placeholderData: keepPreviousData,
  })
  const levels = useMemo(() => thin(series.data ?? []), [series.data])

  return (
    <section aria-label="Long record" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-heading text-lg font-semibold">
          {snow ? 'Winter after winter' : 'How full it has been'}
        </h3>
        <ToggleGroup
          aria-label="Time to show"
          variant="outline"
          size="sm"
          value={[span]}
          onValueChange={([next]) => {
            if (next) setSpan(next as Span)
          }}
        >
          {spans.map((id) => (
            <ToggleGroupItem key={id} value={id}>
              {SPANS[id]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      {series.isPending && <Skeleton aria-label="Loading the record" className="h-44" />}
      {series.isError && <p className="text-sm">Could not load the record.</p>}
      {levels.length > 1 && <Chart type={site.site_type} levels={levels} />}
      {series.isSuccess && levels.length <= 1 && (
        <p className="text-sm text-muted-foreground">There are too few readings to draw.</p>
      )}
      <RequestLine url={path} api="OGC EDR" />
    </section>
  )
}

function Chart({ type, levels }: { type: SiteType; levels: Level[] }) {
  const [hovered, setHovered] = useState<Level | null>(null)
  const start = levels[0].at
  const end = levels[levels.length - 1].at
  const top = levels.reduce((most, level) => (level.value > most.value ? level : most))
  const x = (at: number) => ((at - start) / (end - start || 1)) * 100
  // From zero, because an empty reservoir or bare ground is the thing to compare with.
  const y = (value: number) => 100 - 96 * (value / (top.value || 1))
  const shown = hovered ?? levels[levels.length - 1]
  const color = `var(--${SITE_TYPES[type].color})`
  const line = levels.map(({ at, value }) => `${x(at)},${y(value)}`).join(' ')

  function hover(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const at = start + ((event.clientX - box.left) / box.width) * (end - start)
    setHovered(
      levels.reduce((near, level) =>
        Math.abs(level.at - at) < Math.abs(near.at - at) ? level : near,
      ),
    )
  }

  return (
    <figure className="flex flex-col gap-1">
      <p className="text-xs text-muted-foreground tabular-nums">
        Most in this time: {formatAmount(type, top.value)}, {day(top.at)}
      </p>
      <div
        role="img"
        aria-label={`${SITE_TYPES[type].measures} from ${year(start)} to ${year(end)}, now ${formatAmount(type, levels[levels.length - 1].value)}`}
        className="relative h-36 touch-pan-y border-b"
        onPointerMove={hover}
        onPointerLeave={() => setHovered(null)}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="size-full overflow-visible"
        >
          <polygon points={`0,100 ${line} 100,100`} fill={color} opacity={0.15} />
          <polyline
            points={line}
            fill="none"
            stroke={color}
            strokeWidth={1.5}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <span
          className="absolute size-2 -translate-1/2 rounded-full ring-2 ring-background"
          style={{ left: `${x(shown.at)}%`, top: `${y(shown.value)}%`, background: color }}
        />
      </div>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{year(start)}</span>
        <span>{year(end)}</span>
      </div>
      <figcaption className="text-sm tabular-nums">
        {day(shown.at)}: {formatAmount(type, shown.value)}
      </figcaption>
    </figure>
  )
}

/** Fewer points with the same shape: the lowest and highest of each stretch. */
export function thin(levels: Level[]): Level[] {
  const step = Math.ceil((2 * levels.length) / MAX_POINTS)
  if (step <= 2) return levels
  const kept: Level[] = []
  for (let from = 0; from < levels.length; from += step) {
    const stretch = levels.slice(from, from + step)
    const low = stretch.reduce((least, level) => (level.value < least.value ? level : least))
    const high = stretch.reduce((most, level) => (level.value > most.value ? level : most))
    kept.push(...(low === high ? [low] : low.at < high.at ? [low, high] : [high, low]))
  }
  const last = levels[levels.length - 1]
  return kept.at(-1) === last ? kept : [...kept, last]
}

function yearsAgo(years: number): string {
  const date = new Date()
  date.setUTCFullYear(date.getUTCFullYear() - years)
  return date.toISOString().slice(0, 10)
}

const day = (at: number) => formatDay(new Date(at).toISOString())
const year = (at: number) => new Date(at).getFullYear()
