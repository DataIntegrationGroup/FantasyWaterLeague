import { useEffect, useState } from 'react'
import { Hydrograph } from '@/components/Hydrograph'
import { StaffGage } from '@/components/replay/StaffGage'
import { Button } from '@/components/ui/button'
import { prefersStill } from '@/motion'
import { EXAMPLE, runningPoints } from '@/scoring'
import { gameStart } from '@/sites'

const STEP_MS = 110
const POINTS = runningPoints(EXAMPLE.first, EXAMPLE.steps)

/** A real flash flood, played back as the game plays it. */
export function FloodDemo() {
  const [step, setStep] = useState(() => (prefersStill() ? EXAMPLE.steps.length : 1))
  const done = step >= EXAMPLE.steps.length
  useEffect(() => {
    if (done) return
    const timer = setTimeout(() => setStep(step + 1), STEP_MS)
    return () => clearTimeout(timer)
  }, [step, done])
  const points = POINTS[step - 1]

  return (
    <figure className="flex w-full flex-col gap-4 rounded-lg bg-background p-4 text-foreground sm:p-5">
      <div className="flex items-stretch gap-5">
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
          <p className="font-heading text-4xl font-semibold tabular-nums">
            {points.toFixed(1)} <span className="text-lg">points</span>
          </p>
          <Hydrograph
            type="stream_gauge"
            start={gameStart(EXAMPLE.week)}
            measured={EXAMPLE.steps}
            steps={step}
          />
        </div>
        <StaffGage points={points} className="w-16" />
      </div>
      <figcaption className="flex items-end justify-between gap-4 text-sm">
        <span>
          A flash flood on the {EXAMPLE.site}, July 2026. Anyone with this gauge in their lineup
          earned {POINTS.at(-1)?.toFixed(1)} points in one afternoon.
        </span>
        <Button size="sm" variant="outline" disabled={!done} onClick={() => setStep(1)}>
          Replay
        </Button>
      </figcaption>
    </figure>
  )
}
