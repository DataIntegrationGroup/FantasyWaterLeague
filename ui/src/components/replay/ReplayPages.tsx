import { useQuery } from '@tanstack/react-query'
import { Route, Routes } from 'react-router'
import { getAllSites } from '@/api/client'
import { ReplayGame } from '@/components/replay/ReplayGame'
import { ReplayHome } from '@/components/replay/ReplayHome'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Skeleton } from '@/components/ui/skeleton'

/** Everything under /replay. */
export function ReplayPages() {
  const catalog = useQuery({ queryKey: ['sites', 'all'], queryFn: getAllSites })

  if (catalog.isPending) return <Skeleton aria-label="Loading sites" className="m-4 h-64" />
  if (catalog.isError) {
    return (
      <Alert variant="destructive" className="m-4 w-auto">
        <AlertDescription>Could not load the sites.</AlertDescription>
      </Alert>
    )
  }
  const sites = new Map(catalog.data.features.map(({ id, properties }) => [id, properties]))
  return (
    <Routes>
      <Route index element={<ReplayHome sites={sites} />} />
      <Route path=":id" element={<ReplayGame sites={sites} />} />
    </Routes>
  )
}
