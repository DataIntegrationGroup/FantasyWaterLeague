import { useQuery } from '@tanstack/react-query'
import { MapIcon } from 'lucide-react'
import { useState } from 'react'
import { getHealth, getSites } from '@/api/client'
import { AppShell, type AppShellNavGroup } from '@/components/app-shell'
import { ModeToggle } from '@/components/mode-toggle'
import { SiteDetail } from '@/components/SiteDetail'
import { SitesPage } from '@/components/SitesPage'
import { UserMenu } from '@/components/UserMenu'
import { Badge } from '@/components/ui/badge'

const NAV: AppShellNavGroup[] = [{ items: [{ label: 'Sites', href: '/', icon: MapIcon }] }]
// Fast while the first pull is filling the catalog, then in step with the hourly pulls.
const EMPTY_REFRESH_MS = 10_000
const REFRESH_MS = 10 * 60_000

export default function App() {
  const health = useQuery({ queryKey: ['health'], queryFn: getHealth })
  const catalog = useQuery({
    queryKey: ['sites'],
    queryFn: getSites,
    refetchInterval: (query) => (query.state.data?.features.length ? REFRESH_MS : EMPTY_REFRESH_MS),
  })
  const [selectedId, setSelectedId] = useState<number | null>(null)

  const sites = catalog.data?.features ?? []
  const selected = sites.find((site) => site.id === selectedId) ?? null
  const status = health.isPending ? 'checking' : health.isError ? 'unreachable' : health.data.status

  return (
    <AppShell
      brand="Water League"
      brandCollapsed="WL"
      nav={NAV}
      pathname="/"
      storageKey="fantasy-water-league"
      header={<h1 className="truncate font-heading font-semibold">Fantasy Water League</h1>}
      actions={
        <>
          <Badge variant={health.isError ? 'destructive' : 'outline'}>API: {status}</Badge>
          <ModeToggle />
          <UserMenu />
        </>
      }
      panelTitle={selected?.properties.name}
      panel={selected && <SiteDetail key={selected.id} site={selected.properties} />}
    >
      <SitesPage
        sites={sites}
        status={catalog.status}
        selected={selected}
        onSelect={setSelectedId}
      />
    </AppShell>
  )
}
