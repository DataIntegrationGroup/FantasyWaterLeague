import { useQuery } from '@tanstack/react-query'
import { PauseIcon, PlayIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getReplayRun, type Replay, type ReplayRun, type SettledBet, type Site } from '@/api/client'
import { Hydrograph, HydrographLegend } from '@/components/Hydrograph'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Slider } from '@/components/ui/slider'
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
  const [playing, setPlaying] = useState(
    () => !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  )
  const over = step >= length

  useEffect(() => {
    if (!playing || over) return
    const timer = setInterval(() => setStep((step) => step + 1), STEP_MS)
    return () => clearInterval(timer)
  }, [playing, over])

  const pointsOf = (siteId: number) => (step ? (runs.get(siteId)?.points[step - 1] ?? 0) : 0)
  const status = (bet: SettledBet) => betStatus(bet, pointsOf(bet.site_id), over)
  const score =
    result.sites.reduce((sum, { site_id }) => sum + pointsOf(site_id), 0) +
    betPoints * result.bets.filter((bet) => status(bet) === 'Won').length
  const before = replay.history.slice(0, turn - 1).reduce((sum, { points }) => sum + points, 0)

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

  const card = (site: Site) => (
    <li key={site.id} className="flex min-w-0 flex-col gap-1 rounded-md border p-3">
      <p className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate text-sm" title={site.name}>
          {site.name}
        </span>
        <span className="font-semibold tabular-nums">{pointsOf(site.id).toFixed(1)}</span>
      </p>
      <Hydrograph
        type={site.site_type}
        start={run.start}
        measured={runs.get(site.id)?.slots}
        forecast={runs.get(site.id)?.forecast}
        steps={step}
      />
    </li>
  )

  return (
    <div className="flex flex-col gap-6">
      <div className="sticky top-0 z-10 flex flex-col gap-3 border-b bg-background pb-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-heading text-2xl font-semibold">
              Week {turn} of {replay.turns}
            </h2>
            <p className="font-heading text-4xl font-semibold tabular-nums">
              {score.toFixed(2)} points
            </p>
            <p className="text-sm text-muted-foreground tabular-nums">
              {formatHour(new Date(new Date(run.start).getTime() + step * SLOT_MS))} · season total{' '}
              {(before + score).toFixed(2)}
            </p>
          </div>
          <div className="flex gap-2">
            {!over && (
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
            {over && <Button onClick={onDone}>Continue</Button>}
          </div>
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
      </div>

      {result.bets.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-heading text-lg font-semibold">Bets</h3>
          <ul className="divide-y">
            {result.bets.map((bet) => (
              <li key={bet.site_id} className="flex items-center gap-2 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{sites.get(bet.site_id)?.name}</span>
                <span className="text-muted-foreground tabular-nums">
                  {bet.over ? 'Over' : 'Under'} {bet.line.toFixed(1)}, now{' '}
                  {pointsOf(bet.site_id).toFixed(1)}
                </span>
                <BetBadge status={status(bet)} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h3 className="font-heading text-lg font-semibold">Lineup</h3>
        <HydrographLegend />
        <ul className="grid gap-3 sm:grid-cols-2">{lineup.map(card)}</ul>
      </section>
      {onlyBets.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-heading text-lg font-semibold">Other sites you bet on</h3>
          <ul className="grid gap-3 sm:grid-cols-2">{onlyBets.map(card)}</ul>
        </section>
      )}
    </div>
  )
}

export type BetStatus = 'Open' | 'Won' | 'Lost'

/** Points only go up, so a bet is settled the moment its line is passed. */
function betStatus(bet: SettledBet, points: number, over: boolean): BetStatus {
  if (points > bet.line) return bet.over ? 'Won' : 'Lost'
  if (over) return bet.over ? 'Lost' : 'Won'
  return 'Open'
}

export function BetBadge({ status }: { status: BetStatus }) {
  return <Badge variant={status === 'Won' ? 'default' : 'outline'}>{status}</Badge>
}
