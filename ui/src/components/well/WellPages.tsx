import { useQuery } from '@tanstack/react-query'
import { ArrowLeftIcon } from 'lucide-react'
import { useState } from 'react'
import { Link, Route, Routes, useParams } from 'react-router'
import { getWellHistory, getWells, type SiteFeature } from '@/api/client'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { WellTimeLapse } from '@/components/well/WellTimeLapse'

const ROWS = 15

/** Everything under /wells: wells with a long record, and each one's time-lapse. */
export function WellPages({ sites }: { sites: SiteFeature[] }) {
  return (
    <Routes>
      <Route index element={<Wells sites={sites} />} />
      <Route path=":id" element={<Well sites={sites} />} />
    </Routes>
  )
}

const useWells = () =>
  useQuery({ queryKey: ['wells'], queryFn: getWells, staleTime: Number.POSITIVE_INFINITY })

function Wells({ sites }: { sites: SiteFeature[] }) {
  const wells = useWells()
  const [limit, setLimit] = useState(ROWS)
  const names = new Map(sites.map((site) => [site.id, site.properties.name]))
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4 sm:py-6">
      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-3xl font-semibold">Watch the water table</h2>
        <p className="max-w-prose text-muted-foreground">
          People have measured these wells by hand for years. Pick one to see its water rise and
          fall over the whole record.
        </p>
      </section>
      {wells.isPending && <Skeleton aria-label="Loading the wells" className="h-96" />}
      {wells.isError && (
        <Alert variant="destructive">
          <AlertDescription>Could not load the wells.</AlertDescription>
        </Alert>
      )}
      {wells.isSuccess && wells.data.length === 0 && <p>There are no wells to watch yet.</p>}
      {wells.isSuccess && (
        <ul className="flex flex-col">
          {wells.data.slice(0, limit).map((well) => (
            <li key={well.site_id} className="border-b last:border-0">
              <Link
                to={`/wells/${well.site_id}`}
                className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-3 hover:bg-muted"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {names.get(well.site_id) ?? 'Well'}
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    {well.first_measured.slice(0, 4)} to {well.last_measured.slice(0, 4)},{' '}
                    {well.measurements} measurements
                  </span>
                </span>
                <span className="shrink-0 text-sm tabular-nums">
                  {well.drop > 0 ? 'Fell' : 'Rose'} {Math.abs(well.drop).toFixed(1)} ft
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {wells.isSuccess && wells.data.length > limit && (
        <Button
          variant="outline"
          className="self-start"
          onClick={() => setLimit(wells.data.length)}
        >
          Show all {wells.data.length}
        </Button>
      )}
    </div>
  )
}

function Well({ sites }: { sites: SiteFeature[] }) {
  const id = Number(useParams().id)
  const wells = useWells()
  const history = useQuery({
    queryKey: ['well-history', id],
    queryFn: () => getWellHistory(id),
    staleTime: Number.POSITIVE_INFINITY,
  })
  const site = sites.find((each) => each.id === id)?.properties
  const order = wells.data ?? []
  const next = order[(order.findIndex((well) => well.site_id === id) + 1) % (order.length || 1)]
  const details = [
    history.data?.well_depth && `${history.data.well_depth.toFixed(0)} ft deep`,
    history.data?.aquifer,
  ].filter(Boolean)

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 sm:py-6">
      <div className="flex items-center justify-between gap-3 text-sm">
        <Link
          to="/wells"
          className="inline-flex items-center gap-1.5 text-primary underline underline-offset-4"
        >
          <ArrowLeftIcon aria-hidden="true" className="size-4" />
          All wells
        </Link>
        {next && next.site_id !== id && (
          <Link to={`/wells/${next.site_id}`} className="text-primary underline underline-offset-4">
            Next well
          </Link>
        )}
      </div>
      <div>
        <h2 className="font-heading text-2xl font-semibold">{site?.name ?? 'Well'}</h2>
        {details.length > 0 && (
          <p className="text-sm text-muted-foreground">{details.join(', ')}</p>
        )}
      </div>
      {history.isPending && <Skeleton aria-label="Loading the record" className="h-120" />}
      {history.isError && (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            Weaver, which keeps the record, isn't answering right now.
            <Button size="sm" variant="outline" onClick={() => history.refetch()}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {history.isSuccess &&
        (history.data.levels.length > 1 ? (
          <WellTimeLapse key={id} siteId={id} history={history.data} />
        ) : (
          <p>This well has too few measurements to play.</p>
        ))}
      <p className="max-w-prose text-sm text-muted-foreground">
        The measurements come from{' '}
        <a
          className="underline underline-offset-4"
          href="https://weaver.newmexicowaterdata.org/"
          target="_blank"
          rel="noreferrer"
        >
          Weaver
        </a>
        , and straight lines fill the time between them. Depths are to scale except where the ground
        is cut. The layers of ground are only an illustration.
      </p>
    </div>
  )
}
