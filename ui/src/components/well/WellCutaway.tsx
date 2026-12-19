import { useQuery } from '@tanstack/react-query'
import { PlayIcon, RotateCcwIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { getObservations, getWellHistory, type Site } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  CASING,
  drawBreaks,
  drawCasing,
  drawGround,
  drawTicks,
  fitDepths,
  GROUND,
  wet,
  write,
} from '@/components/well/ground'
import { depthAt, type Level, toLevels, yearOf } from '@/components/well/record'
import { type Frame, WellCanvas } from '@/components/well/WellCanvas'
import { prefersStill } from '@/motion'
import { formatDay, SITE_TYPES } from '@/sites'

const DAY_MS = 24 * 60 * 60 * 1000
const PLAY_MS = 6000
const SETTLE_MS = 1500
// Enough to follow the water without drawing a week of five-minute readings.
const MOST_READINGS = 150
const RECENT_LEVELS = 12
const MIN_LEVELS = 15

/** The well in the ground, cut open, with its newest readings moving the water. */
export function WellCutaway({ site }: { site: Site }) {
  const history = useQuery({
    queryKey: ['well-history', site.id],
    queryFn: () => getWellHistory(site.id),
    staleTime: Number.POSITIVE_INFINITY,
  })
  const days = SITE_TYPES[site.site_type].historyDays
  const observations = useQuery({
    queryKey: ['observations', site.id],
    queryFn: () => getObservations(site.id, new Date(Date.now() - days * DAY_MS)),
  })
  const readings = useMemo(() => {
    const recent = (observations.data ?? [])
      .map(({ observed_at, value }) => ({ at: new Date(observed_at).getTime(), depth: value }))
      .reverse()
    if (recent.length > 2) return thin(recent)
    return toLevels(history.data?.levels ?? []).slice(-RECENT_LEVELS)
  }, [observations.data, history.data])

  if (history.isPending || observations.isPending) {
    return <Skeleton aria-label="Loading the well" className="h-100 shrink-0" />
  }
  if (readings.length === 0) {
    return <p className="text-sm text-muted-foreground">There are no water levels to draw.</p>
  }
  const levels = history.data?.levels ?? []
  return (
    <Cutaway
      site={site}
      readings={readings}
      wellDepth={history.data?.well_depth ?? null}
      aquifer={history.data?.aquifer ?? null}
      years={
        levels.length >= MIN_LEVELS
          ? [
              yearOf(new Date(levels[0].measured_at).getTime()),
              yearOf(new Date(levels[levels.length - 1].measured_at).getTime()),
            ]
          : null
      }
    />
  )
}

type CutawayProps = {
  site: Site
  readings: Level[]
  wellDepth: number | null
  aquifer: string | null
  years: [number, number] | null
}

function Cutaway({ site, readings, wellDepth, aquifer, years }: CutawayProps) {
  const first = readings[0]
  const last = readings[readings.length - 1]
  const moves = readings.length > 1 && last.at > first.at
  const [playing, setPlaying] = useState(() => moves && !prefersStill())
  const began = useRef<number | null>(null)
  // The moment shown, and how hard the water is moving, in pixels a frame.
  const shown = useRef({ at: last.at, y: null as number | null, speed: 0 })
  const depthText = useRef<HTMLParagraphElement>(null)
  const dateText = useRef<HTMLParagraphElement>(null)

  function show(at: number) {
    shown.current.at = at
    if (depthText.current) {
      depthText.current.textContent = `${depthAt(readings, at).toFixed(2)} ft down`
    }
    if (dateText.current) dateText.current.textContent = formatDay(new Date(at).toISOString())
  }

  function onFrame(now: number) {
    began.current ??= now
    const passed = now - began.current
    show(first.at + (last.at - first.at) * Math.min(passed / PLAY_MS, 1))
    if (passed > PLAY_MS + SETTLE_MS) {
      shown.current.speed = 0
      setPlaying(false)
    }
  }

  function play() {
    began.current = null
    shown.current.y = null
    setPlaying(true)
  }

  // The card starts on the first reading when it's about to play, and on the newest if not.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only for the first picture
  useEffect(() => show(playing ? first.at : last.at), [])

  function draw(frame: Frame) {
    const { context, width, height, colors, now } = frame
    const depths = fitDepths(
      readings.map(({ depth }) => depth),
      wellDepth,
      height,
    )
    const water = depths.y(depthAt(readings, shown.current.at))
    const moved = shown.current.y === null ? 0 : water - shown.current.y
    shown.current.y = water
    if (playing) shown.current.speed = shown.current.speed * 0.94 + moved * 0.5
    const speed = Math.min(Math.abs(shown.current.speed), 6)

    drawGround(frame, site.id)
    context.fillStyle = wet(colors, 0.42)
    context.beginPath()
    context.moveTo(0, height)
    for (let x = 0; x <= width + 6; x += 6) {
      context.lineTo(x, water + speed * 0.6 * Math.sin(x / 22 + now / 160))
    }
    context.lineTo(width + 6, height)
    context.fill()
    drawBreaks(frame, depths)
    drawTicks(frame, depths)
    const x = Math.max(width * 0.27, 84)
    drawCasing(frame, { x, water, end: depths.end, wave: speed * 0.7 })
    write(frame, 'Ground', 12, GROUND - 8, { color: colors.muted })
    if (depths.end !== null && wellDepth !== null) {
      const below = Math.min(depths.end + 4, height - 8)
      write(frame, `Bottom of the well, ${wellDepth.toFixed(0)} ft`, x + CASING, below)
    }

    // The card floats, half under the water, on a line from the casing.
    const cardX = x + CASING / 2 + 22
    const cardY = Math.min(Math.max(water - 44, GROUND + 6), height - 130)
    context.beginPath()
    context.moveTo(x + CASING / 2, water)
    context.lineTo(cardX, cardY + 40)
    context.strokeStyle = colors.text
    context.lineWidth = 1.5
    context.stroke()
    const tilt = Math.max(Math.min(shown.current.speed * 0.05, 0.16), -0.16)
    return [{ x: cardX, y: cardY, tilt, water: { y: water, bend: speed * 1.4 } }]
  }

  const change = last.depth - first.depth
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-heading text-lg font-semibold">Inside the well</h3>
        {moves && (
          <Button size="sm" variant="outline" disabled={playing} onClick={play}>
            <RotateCcwIcon aria-hidden="true" />
            Replay
          </Button>
        )}
      </div>
      <WellCanvas
        className="h-100 rounded-xl border"
        label={`The well in the ground, with water ${last.depth.toFixed(2)} feet down`}
        running={playing}
        onFrame={onFrame}
        draw={draw}
        cards={[
          <div
            key="card"
            className="w-42 rounded-lg border bg-background p-2.5 text-foreground shadow-sm"
          >
            <p className="truncate text-xs text-muted-foreground">{site.name}</p>
            <p ref={depthText} className="font-heading text-lg font-semibold tabular-nums" />
            <p ref={dateText} className="text-xs text-muted-foreground" />
          </div>,
        ]}
      />
      <p className="text-sm text-muted-foreground">
        {moves &&
          `${formatDay(new Date(first.at).toISOString())} to ${formatDay(new Date(last.at).toISOString())}. The water ${describe(change)}. `}
        {aquifer && `It draws from: ${aquifer}. `}
        The picture zooms in on the depths the water moved through. The layers of ground are only an
        illustration.
      </p>
      {years && (
        <Button
          variant="outline"
          className="self-start"
          nativeButton={false}
          render={<Link to={`/wells/${site.id}`} />}
        >
          <PlayIcon aria-hidden="true" />
          Watch {years[0]} to {years[1]}
        </Button>
      )}
    </section>
  )
}

function describe(change: number): string {
  if (Math.abs(change) < 0.005) return 'ended where it started'
  return `${change > 0 ? 'fell' : 'rose'} ${Math.abs(change).toFixed(2)} ft`
}

function thin(readings: Level[]): Level[] {
  const every = Math.ceil(readings.length / MOST_READINGS)
  return readings.filter((_, index) => index % every === 0 || index === readings.length - 1)
}
