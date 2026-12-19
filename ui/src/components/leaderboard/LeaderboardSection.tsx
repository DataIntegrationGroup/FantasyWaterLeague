import { useQuery } from '@tanstack/react-query'
import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router'
import { getLeaderboard, type Standing } from '@/api/client'
import { TeamBadge } from '@/components/team/TeamBadge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Skeleton } from '@/components/ui/skeleton'
import { formatWeek } from '@/sites'
import { NEW_TEAM, TEAM_COLORS } from '@/team'

/** Best seasons and the week's hunt. With `rows`, only the top few and the player. */
export function LeaderboardSection({ rows }: { rows?: number }) {
  const board = useQuery({ queryKey: ['leaderboard'], queryFn: getLeaderboard })
  return (
    <section className="flex flex-col gap-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className={`font-heading font-semibold ${rows ? 'text-xl' : 'text-3xl'}`}>
          Leaderboard
        </h2>
        {rows && (
          <Link to="/leaderboard" className="text-sm text-primary underline underline-offset-4">
            See everyone
          </Link>
        )}
      </div>
      {board.isPending && <Skeleton aria-label="Loading the leaderboard" className="h-48" />}
      {board.isError && (
        <Alert variant="destructive">
          <AlertDescription>Could not load the leaderboard.</AlertDescription>
        </Alert>
      )}
      {board.isSuccess && (
        <div className="grid gap-10 lg:grid-cols-2">
          <Standings
            title="Best seasons"
            note={`Points in an average week, over a season of ${board.data.min_season_weeks} weeks or more.`}
            empty={
              <>
                Nobody has finished a season that long yet.{' '}
                <Link to="/replay" className="text-primary underline underline-offset-4">
                  Play one
                </Link>
              </>
            }
            standings={board.data.seasons}
            rows={rows}
            describe={(season) => `${season.weeks} weeks from ${formatWeek(season.first_week)}`}
            format={(points) => points.toFixed(1)}
          />
          <Standings
            title="This week's hunt"
            note={`Points for the hunt of ${formatWeek(board.data.hunt_week)}.`}
            empty={
              <>
                Nobody has started this week's hunt.{' '}
                <Link to="/hunt" className="text-primary underline underline-offset-4">
                  Be the first
                </Link>
              </>
            }
            standings={board.data.hunt}
            rows={rows}
            describe={(hunt) => `${hunt.solved} of ${hunt.total_clues} clues solved`}
            format={(points) => points.toFixed(0)}
          />
        </div>
      )}
    </section>
  )
}

type StandingsProps<T extends Standing> = {
  title: string
  note: string
  empty: ReactNode
  standings: T[]
  rows?: number
  describe: (standing: T) => string
  format: (points: number) => string
}

function Standings<T extends Standing>(props: StandingsProps<T>) {
  const { title, note, empty, standings, rows = Number.POSITIVE_INFINITY } = props
  const shown = standings.filter((standing, index) => index < rows || standing.is_you)
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div>
        <h3 className="font-heading text-lg font-semibold">{title}</h3>
        <p className="text-sm text-muted-foreground">{note}</p>
      </div>
      {shown.length === 0 && <p className="py-3 text-sm">{empty}</p>}
      <ol className="flex flex-col">
        {shown.map((standing, index) => {
          const team = standing.team ?? NEW_TEAM
          const name = standing.team?.name ?? (standing.is_you ? 'Your team' : 'Unnamed team')
          return (
            <li
              // Players aren't identified, and the order is the server's.
              // biome-ignore lint/suspicious/noArrayIndexKey: there is nothing else to key on
              key={index}
              className={`flex items-center gap-3 border-b px-2 py-2.5 last:border-0 ${standing.is_you ? 'rounded-md bg-muted' : ''}`}
              style={{ '--team': TEAM_COLORS[team.color].value } as CSSProperties}
            >
              <span className="w-6 text-right font-heading font-semibold tabular-nums">
                {standing.rank}
              </span>
              <TeamBadge team={team} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">
                  {name}
                  {standing.is_you && standing.team && (
                    <span className="font-normal text-muted-foreground"> (you)</span>
                  )}
                </p>
                <p className="text-sm text-muted-foreground">{props.describe(standing)}</p>
              </div>
              <span className="font-heading text-xl font-semibold tabular-nums">
                {props.format(standing.points)}
              </span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
