import { CheckIcon } from 'lucide-react'

export const STEPS = ['Lineup', 'Bets', 'Watch', 'Result'] as const
export type Step = (typeof STEPS)[number]

type Props = {
  week: number
  weeks?: number
  step: Step
  /** Steps the player can go to from here. */
  open?: Step[]
  onStep?: (step: Step) => void
}

/** Where the player is in the week. Every week runs through the same four steps. */
export function WeekSteps({ week, weeks, step, open = [], onStep }: Props) {
  const at = STEPS.indexOf(step)
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <h2 className="font-heading text-2xl font-semibold">
        Week {week}
        {weeks && <span className="text-muted-foreground"> of {weeks}</span>}
      </h2>
      <ol className="flex items-center" aria-label="Steps this week">
        {STEPS.map((name, index) => {
          const done = index < at
          const mark = (
            <>
              <span
                className={`flex size-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                  index <= at ? 'bg-(--team) text-white' : 'bg-muted text-muted-foreground'
                }`}
              >
                {done ? <CheckIcon aria-hidden="true" className="size-3.5" /> : index + 1}
              </span>
              <span
                className={`text-sm ${index === at ? 'font-semibold' : 'text-muted-foreground'}`}
              >
                {name}
              </span>
            </>
          )
          return (
            <li
              key={name}
              aria-current={index === at ? 'step' : undefined}
              className="flex items-center"
            >
              {index > 0 && (
                <span
                  aria-hidden="true"
                  className={`mx-1 h-0.5 w-2 sm:mx-2 sm:w-6 ${index <= at ? 'bg-(--team)' : 'bg-border'}`}
                />
              )}
              {open.includes(name) && index !== at ? (
                <button
                  type="button"
                  className="flex items-center gap-1.5 rounded-md underline-offset-4 hover:underline"
                  onClick={() => onStep?.(name)}
                >
                  {mark}
                </button>
              ) : (
                <span className="flex items-center gap-1.5">{mark}</span>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
