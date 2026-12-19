import { useQuery } from '@tanstack/react-query'
import { Link, Route, Routes } from 'react-router'
import { getAllSites, getHunts, type Hunt } from '@/api/client'
import { HuntGame } from '@/components/hunt/HuntGame'
import { useNewHunt } from '@/components/hunt/useNewHunt'
import { TeamButton } from '@/components/replay/PlanWeek'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatWeek } from '@/sites'

/** Everything under /hunt. */
export function HuntPages() {
  const catalog = useQuery({ queryKey: ['sites', 'all'], queryFn: getAllSites })
  if (catalog.isPending) return <Skeleton aria-label="Loading sites" className="m-4 h-64" />
  if (catalog.isError) {
    return (
      <Alert variant="destructive" className="m-4 w-auto">
        <AlertDescription>Could not load the sites.</AlertDescription>
      </Alert>
    )
  }
  return (
    <Routes>
      <Route index element={<HuntList />} />
      <Route path=":id" element={<HuntGame sites={catalog.data.features} />} />
    </Routes>
  )
}

function HuntList() {
  const hunts = useQuery({ queryKey: ['hunts'], queryFn: getHunts })
  const fresh = useNewHunt()
  const weekly = hunts.data?.find((hunt) => hunt.week)
  const own = hunts.data?.filter((hunt) => !hunt.week) ?? []

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-10 p-4 sm:py-6">
      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-3xl font-semibold">Scavenger hunt</h2>
        <p className="max-w-prose text-muted-foreground">
          Each clue describes a stream gauge, well or rain gauge in New Mexico. Explore the map,
          look up sites, and answer with one that fits. A wrong answer tells you why, and costs a
          few points. There's no clock.
        </p>
      </section>
      {hunts.isPending && <Skeleton aria-label="Loading hunts" className="h-40" />}
      {(hunts.isError || fresh.isError) && (
        <Alert variant="destructive">
          <AlertDescription>{fresh.error?.message ?? 'Could not load the hunts.'}</AlertDescription>
        </Alert>
      )}
      {weekly && (
        <section className="flex flex-col items-start gap-4 rounded-xl bg-(--team) p-5 text-white sm:p-8">
          <div>
            <h3 className="font-heading text-2xl font-semibold">This week's hunt</h3>
            <p>{weekly.finished ? `You earned ${weekly.points} points.` : describe(weekly)}</p>
          </div>
          <Button
            size="lg"
            className="bg-white text-neutral-900 hover:bg-white/90"
            nativeButton={false}
            render={<Link to={`/hunt/${weekly.id}`} />}
          >
            {weekly.finished
              ? 'See how you did'
              : weekly.clues.length > 1
                ? 'Keep hunting'
                : 'Start'}
          </Button>
        </section>
      )}
      {hunts.isSuccess && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-heading text-xl font-semibold">Your own hunts</h3>
              <p className="text-sm text-muted-foreground">
                Made just for you. They don't count on the leaderboard.
              </p>
            </div>
            <TeamButton disabled={fresh.isPending} onClick={() => fresh.mutate()}>
              New hunt
            </TeamButton>
          </div>
          <ul className="flex flex-col">
            {own.map((hunt) => (
              <li key={hunt.id} className="border-b last:border-0">
                <Link
                  to={`/hunt/${hunt.id}`}
                  className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-3 hover:bg-muted"
                >
                  <span className="min-w-0 truncate">{hunt.clues[0].text}</span>
                  <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                    {hunt.finished
                      ? `${hunt.points} points`
                      : `Clue ${hunt.clues.length} of ${hunt.total_clues}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function describe(hunt: Hunt): string {
  if (hunt.clues.length > 1) {
    return `You're on clue ${hunt.clues.length} of ${hunt.total_clues}, with ${hunt.points} points.`
  }
  const week = hunt.week ? `Week of ${formatWeek(hunt.week)}. ` : ''
  return `${week}Everyone gets the same ${hunt.total_clues} clues.`
}
