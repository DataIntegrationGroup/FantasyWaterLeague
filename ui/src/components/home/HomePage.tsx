import { useQuery } from '@tanstack/react-query'
import { PencilIcon, TrophyIcon } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { getReplays, getScores, type Replay, type SiteFeature } from '@/api/client'
import { useAppShell } from '@/components/app-shell'
import { HuntBanner } from '@/components/hunt/HuntBanner'
import { LeaderboardSection } from '@/components/leaderboard/LeaderboardSection'
import { StaffGage } from '@/components/replay/StaffGage'
import { SiteIcon } from '@/components/SiteIcon'
import { TeamBadge } from '@/components/team/TeamBadge'
import { TeamEditor } from '@/components/team/TeamEditor'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDay, formatTime } from '@/sites'
import { useTeam } from '@/team'

const RISERS = 6

type Props = { sites: SiteFeature[]; onSelectSite: (siteId: number) => void }

export function HomePage({ sites, onSelectSite }: Props) {
  const { team, named, ready } = useTeam()
  const [editing, setEditing] = useState(false)
  const replays = useQuery({ queryKey: ['replays'], queryFn: getReplays })
  const current = replays.data?.find((replay) => replay.turn < replay.turns)
  const isNew = replays.data?.length === 0

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 p-4 sm:py-6">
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
                    ? 'Pick streams, wells and rain gauges from a past New Mexico summer. You score when the water rises.'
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
      <div className="grid gap-10 lg:grid-cols-2">
        {isNew ? <HowToPlay /> : replays.isSuccess && <Seasons replays={replays.data} />}
        <Rising sites={sites} onSelect={onSelectSite} />
      </div>
      <LeaderboardSection rows={5} />
      <TeamEditor team={team} named={named} open={editing} onClose={() => setEditing(false)} />
    </div>
  )
}

function HowToPlay() {
  const steps = [
    ['Set your lineup', 'Twelve sites: six streams, three wells and three rain gauges.'],
    ['Place your bets', 'Call whether a few sites will beat their number. It never costs points.'],
    ['Watch the week', 'Five days of real readings play back in about fifteen seconds.'],
    ['See who scored', 'Trade up to two sites, then do it again.'],
  ]
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-heading text-xl font-semibold">How a week goes</h3>
        <Link to="/help" className="text-sm text-primary underline underline-offset-4">
          Read the rules
        </Link>
      </div>
      <ol className="flex flex-col gap-4">
        {steps.map(([title, text], index) => (
          <li key={title} className="flex gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-(--team) text-sm font-semibold text-white">
              {index + 1}
            </span>
            <div>
              <p className="font-medium">{title}</p>
              <p className="text-sm text-muted-foreground">{text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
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

/** The live week's best sites so far. */
function Rising({ sites, onSelect }: { sites: SiteFeature[]; onSelect: (siteId: number) => void }) {
  const { openPanel } = useAppShell()
  const live = useQuery({ queryKey: ['scores'], queryFn: getScores, refetchInterval: 10 * 60_000 })
  const byId = new Map(sites.map(({ id, properties }) => [id, properties]))
  const top = (live.data?.scores ?? [])
    .filter(({ site_id, points }) => points > 0 && byId.has(site_id))
    .sort((a, b) => b.points - a.points)
    .slice(0, RISERS)
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-heading text-xl font-semibold">Rising right now</h3>
        <Link to="/sites" className="text-sm text-primary underline underline-offset-4">
          Open the map
        </Link>
      </div>
      {live.isPending && <Skeleton className="h-64" />}
      {live.isError && (
        <p className="text-sm text-muted-foreground">Could not load this week's readings.</p>
      )}
      {live.isSuccess && (
        <>
          <p className="text-sm text-muted-foreground">
            {top.length
              ? `What sites would have scored since ${formatTime(live.data.start)}.`
              : 'Nothing has risen yet this week.'}
          </p>
          <ol className="flex flex-col">
            {top.map(({ site_id, points }) => {
              const site = byId.get(site_id)
              if (!site) return null
              return (
                <li key={site_id} className="border-b last:border-0">
                  <Link
                    to="/sites"
                    className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2 hover:bg-muted"
                    onClick={() => {
                      onSelect(site_id)
                      openPanel()
                    }}
                  >
                    <SiteIcon type={site.site_type} />
                    <span className="min-w-0 flex-1 truncate">{site.name}</span>
                    <span className="font-heading text-lg font-semibold tabular-nums">
                      {points.toFixed(1)}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ol>
        </>
      )}
    </section>
  )
}
