import { PlayIcon } from 'lucide-react'
import { Link } from 'react-router'
import type { Replay, ReplayTurn, Site } from '@/api/client'
import { BetBadge } from '@/components/replay/BetBadge'
import { TeamButton } from '@/components/replay/PlanWeek'
import { StaffGage } from '@/components/replay/StaffGage'
import { WeekSteps } from '@/components/replay/WeekSteps'
import { SiteIcon } from '@/components/SiteIcon'
import { Button } from '@/components/ui/button'
import { useCountUp } from '@/motion'
import { formatDay } from '@/sites'

type Props = {
  replay: Replay
  turn: number
  sites: Map<number, Site>
  onNext: () => void
  onWatch: (turn: number) => void
}

/** How a week went, and the season so far. */
export function WeekResult({ replay, turn, sites, onNext, onWatch }: Props) {
  const result = replay.history[turn - 1]
  const finished = replay.turn === replay.turns
  const final = finished && turn === replay.turns
  const score = final ? replay.points : result.points
  const shown = useCountUp(score, 900, 0)
  const won = result.bets.filter((bet) => bet.won).length
  const scorers = result.sites
    .flatMap(({ site_id, points }) => {
      const site = sites.get(site_id)
      return site ? [{ site, points }] : []
    })
    .sort((a, b) => b.points - a.points)
  const most = Math.max(scorers[0]?.points ?? 0, 1)

  return (
    <div className="flex flex-col gap-8">
      <WeekSteps week={turn} weeks={replay.turns} step="Result" />

      <div className="flex gap-5 sm:gap-8">
        <StaffGage points={shown} className="h-56" />
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
          <div>
            <p className="text-muted-foreground">{final ? 'Final score' : 'This week'}</p>
            <p className="font-heading text-5xl font-semibold tabular-nums sm:text-6xl">
              {shown.toFixed(1)}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              {final
                ? `${(replay.points / replay.turns).toFixed(1)} a week over ${replay.turns} weeks. The last one earned ${result.points.toFixed(1)}.`
                : `${replay.points.toFixed(1)} for the season so far.`}
              {result.bets.length > 0 &&
                ` You won ${won} of ${result.bets.length} ${result.bets.length === 1 ? 'bet' : 'bets'}.`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {finished ? (
              <TeamButton nativeButton={false} render={<Link to="/replay/new" />}>
                Start a new season
              </TeamButton>
            ) : (
              <TeamButton onClick={onNext}>Set up week {replay.turn + 1}</TeamButton>
            )}
            <Button variant="outline" size="lg" onClick={() => onWatch(turn)}>
              <PlayIcon />
              Watch it again
            </Button>
          </div>
        </div>
      </div>

      <SeasonStrip replay={replay} turn={turn} onWatch={onWatch} />

      <div className="grid gap-8 lg:grid-cols-[3fr_2fr]">
        <section className="flex min-w-0 flex-col gap-2">
          <h3 className="font-heading text-lg font-semibold">Your sites</h3>
          <ol className="flex flex-col">
            {scorers.map(({ site, points }) => (
              <li key={site.id} className="flex items-center gap-3 border-b py-2 last:border-0">
                <SiteIcon type={site.site_type} className="size-7" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm" title={site.name}>
                    {site.name}
                  </p>
                  <div
                    className="mt-1 h-1.5 min-w-px rounded-r-full bg-(--team)"
                    style={{ width: `${(points / most) * 100}%` }}
                  />
                </div>
                <span className="font-semibold tabular-nums">{points.toFixed(1)}</span>
              </li>
            ))}
          </ol>
        </section>
        {result.bets.length > 0 && <BetResults result={result} sites={sites} />}
      </div>
    </div>
  )
}

function BetResults({ result, sites }: { result: ReplayTurn; sites: Map<number, Site> }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h3 className="font-heading text-lg font-semibold">Your bets</h3>
      <ul className="flex flex-col">
        {result.bets.map((bet) => (
          <li key={bet.site_id} className="flex items-center gap-3 border-b py-2 last:border-0">
            <div className="min-w-0 flex-1 text-sm">
              <p className="truncate">{sites.get(bet.site_id)?.name}</p>
              <p className="text-muted-foreground tabular-nums">
                {bet.over ? 'Over' : 'Under'} {bet.line.toFixed(1)}, earned {bet.points.toFixed(1)}
              </p>
            </div>
            <BetBadge status={bet.won ? 'Won' : 'Lost'} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/** One column a week. Weeks already played can be watched again. */
function SeasonStrip({ replay, turn, onWatch }: Pick<Props, 'replay' | 'turn' | 'onWatch'>) {
  const most = Math.max(...replay.history.map((week) => week.points), 1)
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h3 className="font-heading text-lg font-semibold">Season</h3>
      <ol className="flex max-w-2xl gap-1">
        {Array.from({ length: replay.turns }, (_, index) => index + 1).map((number) => {
          const played = replay.history[number - 1]
          return (
            <li key={number} className="min-w-0 flex-1 text-center text-xs tabular-nums">
              {played ? (
                <button
                  type="button"
                  aria-label={`Watch week ${number}, ${played.points.toFixed(1)} points`}
                  title={`Watch the week of ${formatDay(played.start)}`}
                  className="group w-full rounded-md p-1 hover:bg-muted"
                  onClick={() => onWatch(number)}
                >
                  <span>{played.points.toFixed(0)}</span>
                  <span className="flex h-20 items-end justify-center">
                    <span
                      className={`min-h-px w-full max-w-6 rounded-t-sm bg-(--team) ${number === turn ? '' : 'opacity-60 group-hover:opacity-100'}`}
                      style={{ height: `${(played.points / most) * 100}%` }}
                    />
                  </span>
                  <span className={number === turn ? 'font-semibold' : 'text-muted-foreground'}>
                    {number}
                  </span>
                </button>
              ) : (
                <span className="block p-1 text-muted-foreground">
                  <span className="invisible">0</span>
                  <span className="flex h-20 items-end justify-center">
                    <span className="h-1 w-full max-w-6 rounded-t-sm bg-muted" />
                  </span>
                  {number}
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
