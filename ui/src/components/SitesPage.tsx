import { useMemo, useState } from 'react'
import type { SiteFeature } from '@/api/client'
import { useAppShell } from '@/components/app-shell'
import { OverlayPicker, useMapOverlay } from '@/components/MapOverlay'
import { SiteFilters } from '@/components/SiteFilters'
import { SiteMap } from '@/components/SiteMap'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { ALL_TYPES, matchesSearch } from '@/sites'

type Props = {
  sites: SiteFeature[]
  status: 'pending' | 'error' | 'success'
  selected: SiteFeature | null
  onSelect: (siteId: number) => void
}

export function SitesPage({ sites, status, selected, onSelect }: Props) {
  const { openPanel } = useAppShell()
  const [types, setTypes] = useState(ALL_TYPES)
  const [search, setSearch] = useState('')
  const [layersOpen, setLayersOpen] = useState(false)
  const { overlay, ...picker } = useMapOverlay()
  const visible = useMemo(
    () =>
      sites.filter(
        ({ properties }) =>
          types.includes(properties.site_type) && matchesSearch(properties, search),
      ),
    [sites, types, search],
  )

  function select(siteId: number) {
    onSelect(siteId)
    openPanel()
  }

  return (
    <div className="relative h-full min-h-96">
      <SiteMap sites={visible} selected={selected} onSelect={select} overlay={overlay} />
      <div className="absolute top-3 left-3 flex w-72 max-w-[calc(100%-4.5rem)] flex-col gap-3">
        <SiteFilters
          sites={sites}
          matches={visible}
          types={types}
          search={search}
          onSearch={setSearch}
          onSelect={select}
          open={layersOpen}
          onToggleOpen={() => setLayersOpen(!layersOpen)}
          onToggleType={(type) =>
            setTypes(
              types.includes(type) ? types.filter((other) => other !== type) : [...types, type],
            )
          }
        />
        <div className={layersOpen ? '' : 'max-sm:hidden'}>
          <OverlayPicker {...picker} />
        </div>
        {status === 'error' && (
          <Alert variant="destructive">
            <AlertDescription>Could not load the sites.</AlertDescription>
          </Alert>
        )}
        {status === 'success' && sites.length === 0 && (
          <Alert>
            <AlertTitle>No sites yet</AlertTitle>
            <AlertDescription>
              The first data pull takes about two minutes. Sites appear here as they arrive.
            </AlertDescription>
          </Alert>
        )}
      </div>
    </div>
  )
}
