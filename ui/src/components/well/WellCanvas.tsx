import { type ReactNode, type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react'

/** Where a card goes this frame, in CSS pixels. */
export type Placement = {
  x: number
  y: number
  /** Radians, around the card's left middle. */
  tilt?: number
  opacity?: number
  /** Where the water surface crosses the scene, and how far it bends what is under it. */
  water?: { y: number; bend: number }
}

export type Colors = { text: string; muted: string; page: string; water: string; dark: boolean }
export type Frame = {
  context: CanvasRenderingContext2D
  width: number
  height: number
  colors: Colors
  now: number
}
export type WellCanvasHandle = { redraw: () => void }

type Props = {
  ref?: Ref<WellCanvasHandle>
  className?: string
  label: string
  /** Runs every frame while true. */
  running: boolean
  /** Moves the scene on. Called once a frame, before it's drawn. */
  onFrame?: (now: number) => void
  /** Draws the scene, and says where each card goes. Null hides one. */
  draw: (frame: Frame) => (Placement | null)[]
  /** Live HTML to draw into the scene. */
  cards: ReactNode[]
}

// HTML-in-canvas, in Chrome from version 157. TypeScript doesn't know it yet.
// https://developer.chrome.com/docs/web-platform/html-in-canvas
type DrawElement = (
  element: Element,
  ...rest: (number | { preserveElementGeometry: boolean })[]
) => void
type HtmlCanvas = HTMLCanvasElement & { content?: string; requestPaint?: () => void }

let supported: boolean | undefined
/** Whether this browser can draw live HTML into a canvas. */
export function canDrawHtml(): boolean {
  if (supported === undefined) {
    const canvas: HtmlCanvas = document.createElement('canvas')
    canvas.setAttribute('content', 'drawable')
    supported =
      canvas.content === 'drawable' &&
      'requestPaint' in canvas &&
      'drawElementImage' in CanvasRenderingContext2D.prototype
  }
  return supported
}

/**
 * A canvas with HTML cards in it. Where the browser can, the cards are drawn into the scene,
 * so water can bend them. Elsewhere the same cards lie on top, in the same places.
 */
export function WellCanvas({ ref, className = '', label, running, onFrame, draw, cards }: Props) {
  const [native] = useState(canDrawHtml)
  const canvas = useRef<HtmlCanvas>(null)
  const elements = useRef<(HTMLDivElement | null)[]>([])
  const latest = useRef({ draw, onFrame })
  latest.current = { draw, onFrame }
  const redraw = useRef(() => {})
  useImperativeHandle(ref, () => ({ redraw: () => redraw.current() }), [])

  useEffect(() => {
    const element = canvas.current
    const context = element?.getContext?.('2d')
    if (!element || !context) return

    function paint() {
      if (!element || !context) return
      const { clientWidth: width, clientHeight: height } = element
      if (!width || !height) return
      const ratio = window.devicePixelRatio || 1
      const size = [Math.round(width * ratio), Math.round(height * ratio)]
      if (element.width !== size[0] || element.height !== size[1]) {
        ;[element.width, element.height] = size
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.clearRect(0, 0, width, height)
      const colors = readColors(element)
      const places = latest.current.draw({
        context,
        width,
        height,
        colors,
        now: performance.now(),
      })
      elements.current.forEach((card, index) => {
        if (!card) return
        const place = places[index] ?? null
        if (native) drawCard(context, card, place, colors)
        else layCard(card, place)
      })
    }

    redraw.current = () => (native ? element.requestPaint?.() : paint())
    if (native) element.addEventListener('paint', paint)
    redraw.current()

    const resized = window.ResizeObserver && new ResizeObserver(() => redraw.current())
    resized?.observe(element)
    // The theme is a class on the page's root.
    const themed = new MutationObserver(() => redraw.current())
    themed.observe(document.documentElement, { attributeFilter: ['class', 'style'] })
    document.fonts?.ready.then(() => redraw.current())
    return () => {
      element.removeEventListener('paint', paint)
      resized?.disconnect()
      themed.disconnect()
    }
  }, [native])

  useEffect(() => {
    if (!running) return redraw.current()
    let frame = requestAnimationFrame(function tick(now) {
      latest.current.onFrame?.(now)
      redraw.current()
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [running])

  const laid = cards.map((card, index) => (
    <div
      // biome-ignore lint/suspicious/noArrayIndexKey: a scene's cards never change places
      key={index}
      ref={(element) => {
        elements.current[index] = element
      }}
      className={native ? 'w-fit' : 'pointer-events-none absolute top-0 left-0 w-fit origin-left'}
      {...(native ? { drawable: '' } : {})}
    >
      {card}
    </div>
  ))

  return (
    // biome-ignore lint/a11y/useSemanticElements: a picture with cards in it, not form fields
    <div role="group" aria-label={label} className={`relative overflow-hidden ${className}`}>
      <canvas ref={canvas} className="block size-full" {...(native ? { content: 'drawable' } : {})}>
        {native && laid}
      </canvas>
      {!native && laid}
    </div>
  )
}

/** Puts the card over the canvas. */
function layCard(card: HTMLElement, place: Placement | null) {
  card.style.visibility = place ? 'visible' : 'hidden'
  if (!place) return
  card.style.opacity = String(place.opacity ?? 1)
  card.style.transform = `translate(${place.x}px, ${place.y}px) rotate(${place.tilt ?? 0}rad)`
}

/** Draws the card into the canvas: dry above the water, and bent and tinted below it. */
function drawCard(
  context: CanvasRenderingContext2D,
  card: HTMLElement,
  place: Placement | null,
  colors: Colors,
) {
  if (!place) return
  const { offsetWidth: width, offsetHeight: height } = card
  const { drawElementImage } = context as unknown as { drawElementImage: DrawElement }
  const { x, y, tilt = 0, opacity = 1, water } = place
  context.save()
  context.globalAlpha = opacity
  context.translate(x, y + height / 2)
  context.rotate(tilt)
  context.translate(0, -height / 2)
  const line = water ? Math.min(Math.max(water.y - y, 0), height) : height
  const bend = water?.bend ?? 0
  if (bend < 0.2 || line >= height) {
    drawElementImage.call(context, card, 0, 0, width, height)
  } else {
    context.save()
    context.beginPath()
    context.rect(-20, -20, width + 40, line + 20)
    context.clip()
    // This draw is the one that tells the browser where the card is.
    drawElementImage.call(context, card, 0, 0, width, height)
    context.restore()
    const phase = performance.now() / 130
    for (let row = Math.floor(line); row < height; row++) {
      const rows = Math.min(1, height - row)
      const shift = bend * Math.sin(row / 7 - phase) * Math.min((row - line) / 12, 1)
      drawElementImage.call(context, card, 0, row, width, rows, shift, row, width, rows + 0.5, {
        preserveElementGeometry: true,
      })
    }
  }
  if (line < height) {
    context.globalAlpha = opacity * 0.1
    context.fillStyle = colors.water
    context.fillRect(0, line, width, height - line)
  }
  context.restore()
}

function readColors(element: Element): Colors {
  const style = getComputedStyle(element)
  const read = (name: string) => style.getPropertyValue(name).trim()
  return {
    text: read('--foreground'),
    muted: read('--muted-foreground'),
    page: read('--background'),
    water: read('--chart-1'),
    dark: document.documentElement.classList.contains('dark'),
  }
}
