import { useQuery } from '@tanstack/react-query'
import { PauseIcon, PlayIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getReplayRun, type Replay, type ReplayRun, type SettledBet, type Site } from '@/api/client'
import { Hydrograph, HydrographLegend } from '@/components/Hydrograph'
import { BetBadge, type BetStatus } from '@/components/replay/BetBadge'
import { TeamButton } from '@/components/replay/PlanWeek'
import { StaffGage } from '@/components/replay/StaffGage'
import { WeekSteps } from '@/components/replay/WeekSteps'
import { SiteIcon } from '@/components/SiteIcon'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Slider } from '@/components/ui/slider'
import { prefersStill, useCountUp } from '@/motion'
import { ALL_TYPES, formatHour } from '@/sites'

const STEP_MS = 350
const SLOT_MS = 3 * 60 * 60 * 1000

type Props = {
  replay: Replay
  turn: number
  sites: Map<number, Site>
  betPoints: number
  onDone: () => void
}

/** Plays a week back, three hours at a time. */
export function WeekWatch({ replay, turn, sites, betPoints, onDone }: Props) {
  const run = useQuery({
    queryKey: ['replay-run', replay.id, turn],
    queryFn: () => getReplayRun(replay.id, turn),
  })
  if (run.isPending) return <Skeleton aria-label="Loading the week" className="h-64" />
  if (run.isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription className="flex flex-wrap items-center gap-2">
          Could not load the week.
          <Button size="sm" variant="outline" onClick={onDone}>
            Show the result
          </Button>
        </AlertDescription>
      </Alert>
    )
  }
  return (
    <Player
      run={run.data}
      replay={replay}
      turn={turn}
      sites={sites}
      betPoints={betPoints}
      onDone={onDone}
    />
  )
}

function Player({ run, replay, turn, sites, betPoints, onDone }: Props & { run: ReplayRun }) {
  const result = replay.history[turn - 1]
  const runs = new Map(run.sites.map((site) => [site.site_id, site]))
  const length = run.sites[0]?.points.length ?? 0
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(() => !prefersStill())
  const over = step >= length

  useEffect(() => {
    if (!playing || over) return
    const timer = setInterval(() => setStep((step) => step + 1), STEP_MS)
    return () => clearInterval(timer)
  }, [playing, over])

  const pointsOf = (siteId: number, at = step) => (at ? (runs.get(siteId)?.points[at - 1] ?? 0) : 0)
  const status = (bet: SettledBet) => betStatus(bet, pointsOf(bet.site_id), over)
  const score =
    result.sites.reduce((sum, { site_id }) => sum + pointsOf(site_id), 0) +
    betPoints * result.bets.filter((bet) => status(bet) === 'Won').length
  const shown = useCountUp(score)

  const lineup = result.sites
    .flatMap(({ site_id }) => {
      const site = sites.get(site_id)
      return site ? [site] : []
    })
    .sort(
      (a, b) =>
        ALL_TYPES.indexOf(a.site_type) - ALL_TYPES.indexOf(b.site_type) ||
        a.name.localeCompare(b.name),
    )
  const inLineup = new Set(lineup.map((site) => site.id))
  const onlyBets = result.bets.flatMap(({ site_id }) => {
    const site = sites.get(site_id)
    return site && !inLineup.has(site_id) ? [site] : []
  })

  const card = (site: Site) => {
    const earned = step > 1 ? pointsOf(site.id) - pointsOf(site.id, step - 1) : 0
    return (
      <li
        key={site.id}
        className={`flex min-w-0 flex-col gap-1 rounded-lg border p-3 transition-colors duration-500 ${earned >= 0.5 && !over ? 'border-(--team)' : ''}`}
      >
        <div className="flex items-center gap-2">
          <SiteIcon type={site.site_type} className="size-7" />
          <p className="min-w-0 flex-1 truncate text-sm font-medium" title={site.name}>
            {site.name}
          </p>
          {earned >= 0.1 && !over && (
            <span
              key={step}
              aria-hidden="true"
              className="animate-in text-sm text-success tabular-nums duration-200 fade-in slide-in-from-bottom-2 motion-reduce:animate-none"
            >
              +{earned.toFixed(1)}
            </span>
          )}
          <span className="font-heading text-lg font-semibold tabular-nums">
            {pointsOf(site.id).toFixed(1)}
          </span>
        </div>
        <Hydrograph
          type={site.site_type}
          start={run.start}
          measured={runs.get(site.id)?.slots}
          forecast={runs.get(site.id)?.forecast}
          steps={step}
        />
      </li>
    )
  }

  return (
    <div className="flex flex-col gap-6 pb-6">
      <WeekSteps week={turn} weeks={replay.turns} step="Watch" />
      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-[15rem_1fr]">
        <div className="sticky top-0 z-10 -mx-4 flex gap-4 self-start border-b bg-background px-4 py-3 lg:top-4 lg:mx-0 lg:flex-col lg:border-0 lg:p-0">
          <StaffGage points={shown} className="h-32 lg:h-72 lg:w-24" />
          <div className="flex min-w-0 flex-1 flex-col justify-between gap-2 lg:gap-4">
            <div>
              <p className="font-heading text-4xl font-semibold tabular-nums lg:text-5xl">
                <span className="sr-only">{score.toFixed(1)} points</span>
                <span aria-hidden="true">{shown.toFixed(1)}</span>
              </p>
              <p className="text-sm text-muted-foreground tabular-nums">
                {formatHour(new Date(new Date(run.start).getTime() + step * SLOT_MS))}
              </p>
            </div>
            <Slider
              aria-label="Time in the week"
              max={length}
              value={[step]}
              onValueChange={(value) => {
                setPlaying(false)
                setStep(Array.isArray(value) ? value[0] : value)
              }}
            />
            <div className="flex flex-wrap gap-2">
              {over ? (
                <TeamButton onClick={onDone}>See the result</TeamButton>
              ) : (
                <>
                  <Button variant="outline" onClick={() => setPlaying(!playing)}>
                    {playing ? <PauseIcon /> : <PlayIcon />}
                    {playing ? 'Pause' : 'Play'}
                  </Button>
                  <Button variant="outline" onClick={() => setStep(length)}>
                    Skip to the end
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          {result.bets.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="font-heading text-lg font-semibold">Bets</h3>
              <ul className="grid gap-3 sm:grid-cols-3">
                {result.bets.map((bet) => (
                  <BetMeter
                    key={bet.site_id}
                    bet={bet}
                    name={sites.get(bet.site_id)?.name}
                    points={pointsOf(bet.site_id)}
                    status={status(bet)}
                  />
                ))}
              </ul>
            </section>
          )}
          <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-heading text-lg font-semibold">Lineup</h3>
              <HydrographLegend />
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">{lineup.map(card)}</ul>
          </section>
          {onlyBets.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="font-heading text-lg font-semibold">Other sites you bet on</h3>
              <ul className="grid gap-3 sm:grid-cols-2">{onlyBets.map(card)}</ul>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

type BetMeterProps = { bet: SettledBet; name?: string; points: number; status: BetStatus }

/** The site's points closing in on the line, which sits two thirds of the way along. */
function BetMeter({ bet, name, points, status }: BetMeterProps) {
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-lg border p-3 text-sm">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate font-medium" title={name}>
          {name}
        </p>
        <BetBadge status={status} />
      </div>
      <div className="relative h-2 rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-(--team) transition-[width] duration-300 motion-reduce:transition-none"
          style={{ width: `${Math.min(points / (bet.line * 1.5), 1) * 100}%` }}
        />
        <div className="absolute -inset-y-1 left-2/3 w-0.5 bg-foreground" />
      </div>
      <p className="text-muted-foreground tabular-nums">
        {bet.over ? 'Over' : 'Under'} {bet.line.toFixed(1)}, now {points.toFixed(1)}
      </p>
    </li>
  )
}

/** Points only go up, so a bet is settled the moment its line is passed. */
function betStatus(bet: SettledBet, points: number, over: boolean): BetStatus {
  if (points > bet.line) return bet.over ? 'Won' : 'Lost'
  if (over) return bet.over ? 'Lost' : 'Won'
  return 'Open'
}
