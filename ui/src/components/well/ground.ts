import type { Colors, Frame } from '@/components/well/WellCanvas'

/** Where the ground's surface is drawn. */
export const GROUND = 52
const BREAK = 10
const FONT = '"Public Sans Variable", sans-serif'

// From the top down. Illustration only: there is no drilling log behind them.
const LAYERS = {
  light: ['#d8c4a2', '#cfb58d', '#c3a67d', '#b5966e', '#a68862'],
  dark: ['#5d4e3b', '#54463a', '#4b3f37', '#433a34', '#3b3430'],
}

export type Depths = {
  /** Where a depth in feet is drawn. */
  y: (depth: number) => number
  /** The part of the ground drawn to scale, in feet and in pixels. */
  from: number
  to: number
  top: number
  bottom: number
  /** Where the well ends, or null if nobody recorded it. */
  end: number | null
  /** Where ground is left out of the picture. */
  breaks: number[]
}

/**
 * Fits a well into the picture. Water moves a few feet in a well hundreds of feet deep, so
 * only the depths it moves through are to scale, and the rest is cut out.
 */
export function fitDepths(levels: number[], wellDepth: number | null, height: number): Depths {
  const shallow = Math.min(...levels)
  const deep = Math.max(...levels)
  const room = Math.max((deep - shallow) * 0.3, 0.5)
  let from = shallow - room
  let to = deep + room * 1.4
  const breaks: number[] = []
  let top = GROUND
  // Near enough to the surface to show all of it.
  if (from < (to - from) * 0.8) {
    from = Math.min(0, shallow)
  } else {
    top = GROUND + 44
    breaks.push(GROUND + 26)
  }
  let bottom = height
  let end: number | null = null
  if (wellDepth !== null && wellDepth >= deep) {
    if (wellDepth - to < (to - from) * 0.4) {
      to = wellDepth + (wellDepth - from) * 0.06
    } else {
      bottom = height - 58
      end = height - 22
      breaks.push(height - 52)
    }
  }
  const y = (depth: number) => top + ((depth - from) / (to - from)) * (bottom - top)
  if (wellDepth !== null && wellDepth >= deep && end === null) end = y(wellDepth)
  return { y, from, to, top, bottom, end, breaks }
}

/** Tidy depths to label, about 60 pixels apart. */
export function ticksFor({ from, to, top, bottom }: Depths): number[] {
  const rough = ((to - from) / (bottom - top)) * 60
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((times) => times * power).find((size) => size >= rough) ?? rough
  const ticks = []
  for (let tick = Math.ceil(from / step); tick * step <= to; tick++) ticks.push(tick * step)
  return ticks
}

/** Layers of ground across the whole picture. */
export function drawGround({ context, width, height, colors }: Frame, seed: number) {
  const layers = LAYERS[colors.dark ? 'dark' : 'light']
  const thick = (height - GROUND) / layers.length
  layers.forEach((color, index) => {
    const top = GROUND + index * thick
    context.beginPath()
    context.moveTo(0, height)
    for (let x = 0; x <= width + 8; x += 8) {
      // The surface is flat, and the layers under it are not.
      const wave =
        index === 0
          ? 0
          : 7 * Math.sin(x / 90 + seed + index * 2) + 4 * Math.sin(x / 37 + seed * 2 + index)
      context.lineTo(x, top + wave)
    }
    context.lineTo(width + 8, height)
    context.fillStyle = color
    context.fill()
  })
  // Pebbles, the same ones every frame.
  context.fillStyle = colors.dark ? 'rgb(255 255 255 / 0.07)' : 'rgb(0 0 0 / 0.08)'
  for (let pebble = 0; pebble < (width * height) / 1500; pebble++) {
    const x = random(seed + pebble) * width
    const y = GROUND + 6 + random(seed + pebble + 0.5) * (height - GROUND)
    const size = 1 + random(pebble + 0.25) * 2.5
    context.beginPath()
    context.ellipse(x, y, size * 1.5, size, 0, 0, Math.PI * 2)
    context.fill()
  }
}

/** Cuts out the ground that isn't to scale. */
export function drawBreaks({ context, width, colors }: Frame, { breaks }: Depths) {
  for (const at of breaks) {
    const edge = (x: number) => (Math.round(x / 9) % 2 ? 3 : -3)
    context.beginPath()
    for (let x = -9; x <= width + 9; x += 9) context.lineTo(x, at + edge(x))
    for (let x = width + 9; x >= -9; x -= 9) context.lineTo(x, at + BREAK + edge(x))
    context.closePath()
    context.fillStyle = colors.page
    context.fill()
  }
}

export function drawTicks(frame: Frame, depths: Depths) {
  const { context, height } = frame
  for (const tick of ticksFor(depths)) {
    const y = depths.y(tick)
    if (y < depths.top + 8 || y > Math.min(depths.bottom, height) - 8) continue
    context.fillStyle = frame.colors.text
    context.fillRect(0, y - 0.5, 8, 1)
    write(frame, `${Number(tick.toFixed(2))} ft`, 12, y + 4)
  }
}

type Casing = { x: number; water: number; end: number | null; wave: number }

export const CASING = 24

/** The pipe, with water in it up to the water table. */
export function drawCasing(frame: Frame, { x, water, end, wave }: Casing) {
  const { context, height, colors, now } = frame
  const bottom = end ?? height + 4
  const left = x - CASING / 2
  context.fillStyle = colors.dark ? '#191919' : '#f7f4ee'
  context.fillRect(left, GROUND - 16, CASING, bottom - GROUND + 16)
  context.beginPath()
  context.moveTo(left, bottom)
  for (let across = 0; across <= CASING; across += 3) {
    context.lineTo(left + across, water + wave * Math.sin(across / 4 + now / 90))
  }
  context.lineTo(left + CASING, bottom)
  context.closePath()
  context.fillStyle = colors.water
  context.fill()
  context.beginPath()
  context.moveTo(left, GROUND - 16)
  context.lineTo(left, bottom)
  if (end !== null) context.lineTo(left + CASING, bottom)
  else context.moveTo(left + CASING, bottom)
  context.lineTo(left + CASING, GROUND - 16)
  context.strokeStyle = colors.text
  context.lineWidth = 2
  context.stroke()
  // The cap.
  context.fillStyle = colors.text
  context.beginPath()
  context.roundRect(left - 4, GROUND - 23, CASING + 8, 8, 2)
  context.fill()
}

export function write(
  { context, colors }: Frame,
  text: string,
  x: number,
  y: number,
  { align = 'left', size = 12, weight = 500, color = colors.text }: WriteOptions = {},
) {
  context.font = `${weight} ${size}px ${FONT}`
  context.textAlign = align
  context.fillStyle = color
  context.fillText(text, x, y)
}
type WriteOptions = { align?: CanvasTextAlign; size?: number; weight?: number; color?: string }

export function wet(colors: Colors, alpha: number): string {
  return `color-mix(in srgb, ${colors.water} ${alpha * 100}%, transparent)`
}

function random(seed: number): number {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453
  return value - Math.floor(value)
}
