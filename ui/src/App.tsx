import { useQuery } from '@tanstack/react-query'
import {
  CircleHelpIcon,
  CogIcon,
  DatabaseIcon,
  DropletIcon,
  HouseIcon,
  MapIcon,
  PlayIcon,
  SearchIcon,
  TrophyIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, Route, Routes, useLocation } from 'react-router'
import { getHealth, getSites } from '@/api/client'
import { AppShell, type AppShellNavGroup } from '@/components/app-shell'
import { DataPages } from '@/components/data/DataPages'
import { EngineeringPage } from '@/components/engineering/EngineeringPage'
import { HelpPage } from '@/components/help/HelpPage'
import { HomePage } from '@/components/home/HomePage'
import { HuntPages } from '@/components/hunt/HuntPages'
import { LeaderboardPage } from '@/components/leaderboard/LeaderboardPage'
import { ModeToggle } from '@/components/mode-toggle'
import { ReplayPages } from '@/components/replay/ReplayPages'
import { SiteDetail } from '@/components/SiteDetail'
import { SitesPage } from '@/components/SitesPage'
import { TeamBadge } from '@/components/team/TeamBadge'
import { UserMenu } from '@/components/UserMenu'
import { Badge } from '@/components/ui/badge'
import { WellPages } from '@/components/well/WellPages'
import { TEAM_COLORS, useTeam } from '@/team'

const NAV: AppShellNavGroup[] = [
  {
    items: [
      { label: 'Home', href: '/', icon: HouseIcon },
      { label: 'Play', href: '/replay', icon: PlayIcon },
      { label: 'Hunt', href: '/hunt', icon: SearchIcon },
      { label: 'Leaderboard', href: '/leaderboard', icon: TrophyIcon },
      { label: 'Map', href: '/sites', icon: MapIcon },
      { label: 'Wells', href: '/wells', icon: DropletIcon },
      { label: 'Data', href: '/data', icon: DatabaseIcon },
    ],
  },
  {
    label: 'About',
    items: [
      { label: 'Help', href: '/help', icon: CircleHelpIcon },
      { label: 'Engineering', href: '/engineering', icon: CogIcon },
    ],
  },
]
// Fast while the first pull is filling the catalog, then in step with the hourly pulls.
const EMPTY_REFRESH_MS = 10_000
const REFRESH_MS = 10 * 60_000

export default function App() {
  const { pathname } = useLocation()
  const onMap = pathname === '/sites'
  const health = useQuery({ queryKey: ['health'], queryFn: getHealth })
  const catalog = useQuery({
    queryKey: ['sites'],
    queryFn: getSites,
    refetchInterval: (query) => (query.state.data?.features.length ? REFRESH_MS : EMPTY_REFRESH_MS),
  })
  const { team } = useTeam()
  // On the root, so it also reaches what opens over the page.
  useEffect(() => {
    document.documentElement.style.setProperty('--team', TEAM_COLORS[team.color].value)
  }, [team.color])
  const [selectedId, setSelectedId] = useState<number | null>(null)

  const sites = catalog.data?.features ?? []
  const selected = sites.find((site) => site.id === selectedId) ?? null

  return (
    <AppShell
      brand="Water League"
      brandCollapsed="WL"
      nav={NAV}
      pathname={pathname}
      renderLink={({ href, ...props }) => <Link to={href} {...props} />}
      storageKey="fantasy-water-league"
      header={
        <div className="flex min-w-0 items-center gap-2">
          <TeamBadge team={team} className="size-7" />
          <h1 className="truncate font-heading font-semibold">Fantasy Water League</h1>
        </div>
      }
      actions={
        <>
          {/* Only worth the player's attention when something is wrong. */}
          {health.isError && <Badge variant="destructive">Can't reach the league</Badge>}
          <ModeToggle />
          <UserMenu />
        </>
      }
      panelTitle={onMap && selected?.properties.name}
      panel={onMap && selected && <SiteDetail key={selected.id} site={selected.properties} />}
    >
      <Routes>
        <Route index element={<HomePage sites={sites} onSelectSite={setSelectedId} />} />
        <Route
          path="/sites"
          element={
            <SitesPage
              sites={sites}
              status={catalog.status}
              selected={selected}
              onSelect={setSelectedId}
            />
          }
        />
        <Route path="/replay/*" element={<ReplayPages />} />
        <Route path="/hunt/*" element={<HuntPages />} />
        <Route path="/wells/*" element={<WellPages sites={sites} />} />
        <Route path="/data/*" element={<DataPages />} />
        <Route path="/help" element={<HelpPage />} />
        <Route path="/engineering" element={<EngineeringPage />} />
        <Route path="/leaderboard" element={<LeaderboardPage />} />
      </Routes>
    </AppShell>
  )
}
