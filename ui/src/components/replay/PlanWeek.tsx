import type { ReactNode } from 'react'
import type { ReplayOptions, ReplayPool } from '@/api/client'
import { BetPicker, type Bets } from '@/components/replay/BetPicker'
import type { PoolSite } from '@/components/replay/PickTable'
import { type Step, WeekSteps } from '@/components/replay/WeekSteps'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

export type PlanStep = Extract<Step, 'Lineup' | 'Bets'>

type Props = {
  /** Counted from 1, and the Monday it starts. */
  number: number
  weeks: number
  week: string
  options: ReplayOptions
  choices: { status: 'pending' | 'error' | 'success'; data?: ReplayPool }
  pool: PoolSite[]
  step: PlanStep
  onStep: (step: PlanStep) => void
  bets: Bets
  onBets: (bets: Bets) => void
  /** The lineup step's content, what its footer says, and any extra button. */
  lineup: ReactNode
  summary: string
  extra?: ReactNode
  ready: boolean
  play: { mutate: () => void; isPending: boolean; error: Error | null }
}

/** The two steps before a week is played: the lineup, then the bets. */
export function PlanWeek(props: Props) {
  const { number, weeks, week, options, choices, pool, step, onStep, bets, ready, play } = props
  const left = options.max_bets - bets.size
  return (
    <div className="flex flex-1 flex-col gap-6">
      <WeekSteps
        week={number}
        weeks={weeks}
        step={step}
        open={ready ? ['Lineup', 'Bets'] : ['Lineup']}
        onStep={(next) => onStep(next as PlanStep)}
      />
      <div className="flex-1">
        {choices.status === 'pending' && <Skeleton aria-label="Loading sites" className="h-64" />}
        {choices.status === 'error' && (
          <Alert variant="destructive">
            <AlertDescription>Could not load the sites.</AlertDescription>
          </Alert>
        )}
        {choices.data && step === 'Lineup' && props.lineup}
        {choices.data && step === 'Bets' && (
          <BetPicker
            offers={choices.data.bets}
            pool={pool}
            week={week}
            bets={bets}
            maxBets={options.max_bets}
            betPoints={options.bet_points}
            onChange={props.onBets}
          />
        )}
      </div>
      {play.error && (
        <Alert variant="destructive">
          <AlertDescription>{play.error.message}</AlertDescription>
        </Alert>
      )}
      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-t bg-background px-4 py-3">
        <p className="mr-auto text-sm text-muted-foreground">
          {step === 'Lineup'
            ? props.summary
            : left === 0
              ? 'All your bets are in'
              : `${left} ${left === 1 ? 'bet' : 'bets'} left`}
        </p>
        {step === 'Lineup' ? (
          <>
            {props.extra}
            <TeamButton disabled={!ready} onClick={() => onStep('Bets')}>
              Next: bets
            </TeamButton>
          </>
        ) : (
          <>
            <Button variant="outline" size="lg" onClick={() => onStep('Lineup')}>
              Back
            </Button>
            <TeamButton disabled={play.isPending} onClick={() => play.mutate()}>
              Play week {number}
            </TeamButton>
          </>
        )}
      </div>
    </div>
  )
}

/** The one button that moves the game on, in the team's color. */
export function TeamButton(props: React.ComponentProps<typeof Button>) {
  return (
    <Button
      size="lg"
      {...props}
      className={`bg-(--team) text-white hover:bg-(--team) hover:brightness-110 ${props.className ?? ''}`}
    />
  )
}
