import { useQuery } from '@tanstack/react-query'
import { PencilIcon, TrophyIcon } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { getReplays, type Replay } from '@/api/client'
import { HuntBanner } from '@/components/hunt/HuntBanner'
import { StaffGage } from '@/components/replay/StaffGage'
import { TeamBadge } from '@/components/team/TeamBadge'
import { TeamEditor } from '@/components/team/TeamEditor'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDay } from '@/sites'
import { useTeam } from '@/team'

/** The player's own corner: their team, what to play next, and how they have done. */
export function TeamPage() {
  const { team, named, ready } = useTeam()
  const [editing, setEditing] = useState(false)
  const replays = useQuery({ queryKey: ['replays'], queryFn: getReplays })
  const current = replays.data?.find((replay) => replay.turn < replay.turns)
  const isNew = replays.data?.length === 0

  return (
    <div className="flex flex-col gap-10 pb-6">
      <section className="flex items-stretch justify-between gap-6 rounded-xl bg-(--team) p-5 text-white sm:p-8">
        <div className="flex min-w-0 flex-col justify-between gap-8">
          <div className="flex items-center gap-3 sm:gap-4">
            <TeamBadge team={team} className="size-14 bg-white/15 sm:size-20" />
            <div className="min-w-0">
              <h2 className="font-heading text-3xl leading-tight font-semibold text-balance sm:text-5xl">
                {team.name}
              </h2>
              {ready && (
                <button
                  type="button"
                  className="flex items-center gap-1.5 text-sm underline-offset-4 hover:underline"
                  onClick={() => setEditing(true)}
                >
                  <PencilIcon aria-hidden="true" className="size-3.5" />
                  {named ? 'Edit team' : 'Name your team'}
                </button>
              )}
            </div>
          </div>
          {replays.isPending ? (
            <Skeleton className="h-20 w-56 bg-white/20" />
          ) : (
            <div className="flex flex-col items-start gap-3">
              <p className="max-w-md text-lg text-balance">
                {current
                  ? `${current.points.toFixed(1)} points after ${current.turn} of ${current.turns} weeks. Week ${current.turn + 1} is yours to set up.`
                  : isNew
                    ? 'Pick twelve sites from a past New Mexico summer, and see how many points their water earns.'
                    : 'Your last season is done. There are more summers to play.'}
              </p>
              <Button
                size="lg"
                className="bg-white text-neutral-900 hover:bg-white/90"
                nativeButton={false}
                render={<Link to={current ? `/replay/${current.id}` : '/replay/new'} />}
              >
                {current ? `Set up week ${current.turn + 1}` : 'Start a season'}
              </Button>
            </div>
          )}
        </div>
        {current && <StaffGage points={current.points} className="hidden w-24 sm:block" />}
      </section>

      {replays.isError && (
        <Alert variant="destructive">
          <AlertDescription>Could not load your seasons.</AlertDescription>
        </Alert>
      )}
      <HuntBanner />
      {replays.isSuccess && !isNew && <Seasons replays={replays.data} />}
      <TeamEditor team={team} named={named} open={editing} onClose={() => setEditing(false)} />
    </div>
  )
}

function Seasons({ replays }: { replays: Replay[] }) {
  // Seasons differ in length, so they compare by the week.
  const average = (replay: Replay) => replay.points / replay.turn
  const finished = replays.filter((replay) => replay.turn === replay.turns)
  const best = finished.length > 1 ? Math.max(...finished.map(average)) : null
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-heading text-xl font-semibold">Your seasons</h3>
        <Link to="/replay/new" className="text-sm text-primary underline underline-offset-4">
          Start another
        </Link>
      </div>
      <ul className="flex flex-col">
        {replays.map((replay) => {
          const done = replay.turn === replay.turns
          return (
            <li key={replay.id} className="border-b last:border-0">
              <Link
                to={`/replay/${replay.id}`}
                className="-mx-2 flex items-center gap-3 rounded-md px-2 py-3 hover:bg-muted"
              >
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 font-medium">
                    {formatDay(replay.history[0].start)}
                    {done && average(replay) === best && (
                      <TrophyIcon
                        role="img"
                        aria-label="Your best season"
                        className="size-4 text-secondary"
                      />
                    )}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {done
                      ? `${replay.turns} weeks, finished`
                      : `Week ${replay.turn} of ${replay.turns}`}
                  </p>
                </div>
                <div className="text-right tabular-nums">
                  <p className="font-heading text-lg font-semibold">{replay.points.toFixed(1)}</p>
                  <p className="text-sm text-muted-foreground">
                    {average(replay).toFixed(1)} a week
                  </p>
                </div>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
