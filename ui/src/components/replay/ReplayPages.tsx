import { useQuery } from '@tanstack/react-query'
import { Navigate, Route, Routes } from 'react-router'
import { getAllSites, getReplays } from '@/api/client'
import { NewReplay } from '@/components/replay/NewReplay'
import { ReplayGame } from '@/components/replay/ReplayGame'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Skeleton } from '@/components/ui/skeleton'

/** Everything under /replay. */
export function ReplayPages() {
  const catalog = useQuery({ queryKey: ['sites', 'all'], queryFn: getAllSites })
  const sites = new Map(catalog.data?.features.map(({ id, properties }) => [id, properties]))

  return (
    <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col p-4 pb-0 sm:pt-6">
      {catalog.isPending && <Skeleton aria-label="Loading sites" className="h-64" />}
      {catalog.isError && (
        <Alert variant="destructive">
          <AlertDescription>Could not load the sites.</AlertDescription>
        </Alert>
      )}
      {catalog.isSuccess && (
        <Routes>
          <Route index element={<Resume />} />
          <Route path="new" element={<NewReplay sites={sites} />} />
          <Route path=":id" element={<ReplayGame sites={sites} />} />
        </Routes>
      )}
    </div>
  )
}

/** Goes to the season being played or, without one, to a new one. */
function Resume() {
  const replays = useQuery({ queryKey: ['replays'], queryFn: getReplays })
  if (replays.isPending) return <Skeleton aria-label="Loading" className="h-64" />
  const current = replays.data?.find((replay) => replay.turn < replay.turns)
  return <Navigate replace to={current ? `/replay/${current.id}` : '/replay/new'} />
}
