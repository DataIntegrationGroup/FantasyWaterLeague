import { useQuery } from '@tanstack/react-query'
import { type PointerEvent, useState } from 'react'
import { getWellHistory, type WellLevel } from '@/api/client'
import { Skeleton } from '@/components/ui/skeleton'

/** A well's whole hand-measured record, from Weaver. */
export function WellHistory({ siteId }: { siteId: number }) {
  const history = useQuery({
    queryKey: ['well-history', siteId],
    queryFn: () => getWellHistory(siteId),
    staleTime: Number.POSITIVE_INFINITY,
  })

  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-heading text-lg font-semibold">Long-term record</h3>
      {history.isPending && <Skeleton aria-label="Loading the record" className="h-32" />}
      {history.isError && (
        <p className="text-sm text-muted-foreground">Weaver isn't answering right now.</p>
      )}
      {history.isSuccess &&
        (history.data.levels.length > 1 ? (
          <RecordChart levels={history.data.levels} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Too few hand measurements to draw a record.
          </p>
        ))}
      <p className="text-xs text-muted-foreground">
        Hand measurements from{' '}
        <a className="underline" href="https://weaver.newmexicowaterdata.org/">
          Weaver
        </a>
        . They don't count in a season.
      </p>
    </section>
  )
}

function RecordChart({ levels }: { levels: WellLevel[] }) {
  const [hovered, setHovered] = useState<WellLevel | null>(null)
  const times = levels.map((level) => new Date(level.measured_at).getTime())
  const depths = levels.map((level) => level.depth)
  const [start, end] = [times[0], times[times.length - 1]]
  const [shallow, deep] = [Math.min(...depths), Math.max(...depths)]
  const x = (time: number) => ((time - start) / (end - start || 1)) * 100
  // Depth grows downward, so the line rises when the water does.
  const y = (depth: number) => 4 + 92 * ((depth - shallow) / (deep - shallow || 1))
  const shown = hovered ?? levels[levels.length - 1]

  function hover(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const at = start + ((event.clientX - box.left) / box.width) * (end - start)
    let nearest = 0
    for (let index = 1; index < times.length; index++) {
      if (Math.abs(times[index] - at) < Math.abs(times[nearest] - at)) nearest = index
    }
    setHovered(levels[nearest])
  }

  return (
    <figure className="flex flex-col gap-1">
      <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
        <span>Shallowest {shallow.toFixed(2)} ft</span>
        <span>Deepest {deep.toFixed(2)} ft</span>
      </div>
      <div
        role="img"
        aria-label={`Depth to water from ${year(levels[0])} to ${year(levels[levels.length - 1])}, ${levels.length} measurements`}
        className="relative h-28 touch-pan-y border-b"
        onPointerMove={hover}
        onPointerLeave={() => setHovered(null)}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="size-full overflow-visible"
        >
          <polyline
            points={levels.map((level, index) => `${x(times[index])},${y(level.depth)}`).join(' ')}
            fill="none"
            stroke="var(--chart-2)"
            strokeWidth={2}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <span
          className="absolute size-2 -translate-1/2 rounded-full bg-chart-2 ring-2 ring-background"
          style={{
            left: `${x(new Date(shown.measured_at).getTime())}%`,
            top: `${y(shown.depth)}%`,
          }}
        />
      </div>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{year(levels[0])}</span>
        <span>{year(levels[levels.length - 1])}</span>
      </div>
      <figcaption className="text-xs text-muted-foreground tabular-nums">
        {new Date(shown.measured_at).toLocaleDateString('en-US', {
          timeZone: 'America/Denver',
          dateStyle: 'medium',
        })}{' '}
        · {shown.depth.toFixed(2)} ft down
      </figcaption>
    </figure>
  )
}

const year = (level: WellLevel) => new Date(level.measured_at).getFullYear()
