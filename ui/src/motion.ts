import { useEffect, useRef, useState } from 'react'

export const prefersStill = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** Runs a number up, or down, to its new value. Jumps there if the player prefers less motion. */
export function useCountUp(target: number, duration = 350, from = target): number {
  const [shown, setShown] = useState(() => (prefersStill() ? target : from))
  const current = useRef(shown)

  useEffect(() => {
    const start = current.current
    const show = (value: number) => {
      current.current = value
      setShown(value)
    }
    if (start === target) return
    if (prefersStill() || !window.requestAnimationFrame) return show(target)
    const began = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      const progress = Math.min(Math.max((now - began) / duration, 0), 1)
      show(start + (target - start) * (1 - (1 - progress) ** 3))
      if (progress < 1) frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [target, duration])

  return shown
}
