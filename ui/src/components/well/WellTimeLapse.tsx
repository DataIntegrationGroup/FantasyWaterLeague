import { PauseIcon, PlayIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { WellHistory } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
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
import { depthAt, formatMonth, momentsOf, toLevels, yearOf } from '@/components/well/record'
import { type Frame, WellCanvas, type WellCanvasHandle } from '@/components/well/WellCanvas'
import { prefersStill } from '@/motion'

const YEAR_MS = 365.25 * 24 * 60 * 60 * 1000
const LEFT = 70
const RIGHT = 28
const CARD_WIDTH = 132
const CAPTION_WIDTH = 208
const CAPTION_FADE_MS = 700

/** A well moving through its whole record, with the water table it has seen behind it. */
export function WellTimeLapse({ siteId, history }: { siteId: number; history: WellHistory }) {
  const levels = useMemo(() => toLevels(history.levels), [history])
  const moments = useMemo(() => momentsOf(levels), [levels])
  const start = levels[0].at
  const end = levels[levels.length - 1].at
  const length = Math.min(Math.max(((end - start) / YEAR_MS) * 500, 9000), 22_000)

  const [playing, setPlaying] = useState(() => !prefersStill())
  const [at, setAt] = useState(() => (prefersStill() ? end : start))
  const canvas = useRef<WellCanvasHandle>(null)
  const clock = useRef<number | null>(null)
  const time = useRef(at)
  const motion = useRef({ y: null as number | null, speed: 0, side: 1 })
  const caption = useRef({ index: -1, since: 0 })
  const index = moments.findLastIndex((moment) => moment.at <= at)
  const moment = moments[index]

  function goTo(next: number) {
    time.current = next
    setAt(next)
  }

  function onFrame(now: number) {
    const passed = clock.current === null ? 0 : now - clock.current
    clock.current = now
    const next = Math.min(time.current + (passed / length) * (end - start), end)
    goTo(next)
    if (next >= end) setPlaying(false)
  }

  function toggle() {
    clock.current = null
    if (!playing && time.current >= end) goTo(start)
    setPlaying(!playing)
  }

  // Dragging the slider moves time without a running clock.
  // biome-ignore lint/correctness/useExhaustiveDependencies: redraws when the time changes
  useEffect(() => canvas.current?.redraw(), [at])

  function draw(frame: Frame) {
    const { context, width, height, colors, now } = frame
    const depths = fitDepths(
      levels.map(({ depth }) => depth),
      history.well_depth,
      height,
    )
    const x = (when: number) =>
      LEFT + ((when - start) / (end - start || 1)) * (width - LEFT - RIGHT)
    const here = x(time.current)
    const water = depths.y(depthAt(levels, time.current))
    const state = motion.current
    const moved = state.y === null ? 0 : water - state.y
    state.y = water
    state.speed = playing ? state.speed * 0.9 + moved * 0.4 : 0
    const speed = Math.min(Math.abs(state.speed), 5)

    drawGround(frame, siteId)

    // The water table so far, then flat from the well on.
    const past = levels.filter((level) => level.at < time.current)
    const trace = () => {
      context.moveTo(0, depths.y(levels[0].depth))
      for (const level of past) context.lineTo(x(level.at), depths.y(level.depth))
      context.lineTo(here, water)
    }
    context.beginPath()
    trace()
    context.lineTo(here, height)
    context.lineTo(0, height)
    context.fillStyle = wet(colors, 0.55)
    context.fill()
    context.fillStyle = wet(colors, 0.2)
    context.fillRect(here, water, width - here, height - water)
    drawBreaks(frame, depths)

    context.beginPath()
    trace()
    context.strokeStyle = colors.water
    context.lineWidth = 2.5
    context.lineJoin = 'round'
    context.stroke()
    // Dots that would run together say nothing, so a narrow picture has only the line.
    const dots = (width - LEFT - RIGHT) / levels.length > 1.8 ? past : []
    context.fillStyle = colors.text
    for (const level of dots) {
      context.beginPath()
      context.arc(x(level.at), depths.y(level.depth), 1.6, 0, Math.PI * 2)
      context.fill()
    }
    drawTicks(frame, depths)
    drawYears(frame, x, start, end)
    drawCasing(frame, { x: here, water, end: depths.end, wave: speed * 0.7 })

    // The card keeps to the side with room.
    const wanted = here + CASING / 2 + 16 + CARD_WIDTH > width - 8 ? -1 : 1
    state.side = playing ? state.side + (wanted - state.side) * 0.12 : wanted
    const gap = CASING / 2 + 14
    const right = here + gap
    const left = here - gap - CARD_WIDTH
    const cardX = left + ((state.side + 1) / 2) * (right - left)
    const cardY = Math.min(Math.max(water - 34, GROUND + 4), height - 140)
    const tilt = Math.max(Math.min(state.speed * 0.06, 0.14), -0.14)
    const card = { x: cardX, y: cardY, tilt, water: { y: water, bend: speed * 1.2 } }
    if (!moment) return [card, null]

    // A caption rises out of the groundwater, and steadies as it fades in.
    if (caption.current.index !== index) caption.current = { index, since: now }
    const age = playing ? Math.min((now - caption.current.since) / CAPTION_FADE_MS, 1) : 1
    const point = { x: x(moment.at), y: depths.y(moment.depth) }
    const captionX = Math.min(Math.max(point.x - CAPTION_WIDTH / 2, 8), width - CAPTION_WIDTH - 8)
    const captionY = height - 78 + 14 * (1 - age)
    context.globalAlpha = age
    context.strokeStyle = colors.text
    context.fillStyle = colors.page
    context.lineWidth = 1.5
    context.beginPath()
    context.moveTo(point.x, point.y + 5)
    context.lineTo(point.x, captionY)
    context.stroke()
    context.beginPath()
    context.arc(point.x, point.y, 5, 0, Math.PI * 2)
    context.fill()
    context.stroke()
    context.globalAlpha = 1
    return [
      card,
      {
        x: captionX,
        y: captionY,
        opacity: age,
        water: { y: GROUND, bend: 5 * (1 - age) },
      },
    ]
  }

  return (
    <div className="flex flex-col gap-3">
      <WellCanvas
        ref={canvas}
        className="h-[min(62dvh,34rem)] min-h-90 rounded-xl border"
        label={`Depth to water from ${yearOf(start)} to ${yearOf(end)}`}
        running={playing}
        onFrame={onFrame}
        draw={draw}
        cards={[
          <div
            key="now"
            style={{ width: CARD_WIDTH }}
            className="rounded-lg border bg-background p-2 text-foreground shadow-sm"
          >
            <p className="font-heading text-lg leading-tight font-semibold tabular-nums">
              {depthAt(levels, at).toFixed(1)} ft down
            </p>
            <p className="text-xs text-muted-foreground">{formatMonth(at)}</p>
          </div>,
          <div
            key="moment"
            style={{ width: CAPTION_WIDTH }}
            className="rounded-lg bg-(--team) p-2.5 text-white"
          >
            <p className="text-sm leading-tight font-semibold">{moment?.title}</p>
            <p className="text-xs">{moment?.text}</p>
          </div>,
        ]}
      />
      <div className="flex items-center gap-4">
        <Button variant="outline" onClick={toggle}>
          {playing ? <PauseIcon aria-hidden="true" /> : <PlayIcon aria-hidden="true" />}
          {playing ? 'Pause' : at >= end ? 'Play again' : 'Play'}
        </Button>
        <Slider
          aria-label="Time in the record"
          // In years, so that is what a screen reader says.
          min={toYears(start)}
          max={toYears(end)}
          step={0.01}
          value={[toYears(at)]}
          onValueChange={(value) => {
            setPlaying(false)
            const years = Array.isArray(value) ? value[0] : value
            goTo(Math.min(Math.max((years - 1970) * YEAR_MS, start), end))
          }}
        />
        <span className="w-12 shrink-0 text-right font-heading text-lg font-semibold tabular-nums">
          {yearOf(at)}
        </span>
      </div>
    </div>
  )
}

const toYears = (at: number) => Number((1970 + at / YEAR_MS).toFixed(2))

/** Years along the surface, as far apart as they need to be to fit. */
function drawYears(frame: Frame, x: (at: number) => number, start: number, end: number) {
  const years = (end - start) / YEAR_MS
  const step = [1, 2, 5, 10, 20, 50].find((size) => (size / years) * (x(end) - x(start)) > 52) ?? 50
  for (let year = Math.ceil(yearOf(start) / step) * step; year <= yearOf(end); year += step) {
    const at = x(new Date(year, 0, 1).getTime())
    if (at < LEFT - 2) continue
    frame.context.fillStyle = frame.colors.muted
    frame.context.fillRect(at - 0.5, GROUND - 6, 1, 6)
    write(frame, String(year), at, 18, { align: 'center', color: frame.colors.muted })
  }
}
