import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { getScores, type SiteFeature } from '@/api/client'
import { useAppShell } from '@/components/app-shell'
import { SiteIcon } from '@/components/SiteIcon'
import { Skeleton } from '@/components/ui/skeleton'
import { formatTime } from '@/sites'

const RISERS = 6

type Props = { sites: SiteFeature[]; onSelect: (siteId: number) => void }

/** The live week's best sites so far. */
export function RisingNow({ sites, onSelect }: Props) {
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
        <h3 className="font-heading text-2xl font-semibold sm:text-3xl">Rising right now</h3>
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
