import { useQuery } from '@tanstack/react-query'
import type { ExpressionSpecification } from 'maplibre-gl'
import { useMemo, useState } from 'react'
import { getDrought } from '@/api/client'
import { type AreaKind, getAreas } from '@/api/records'
import type { Overlay } from '@/components/SiteMap'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { formatWeek } from '@/sites'

const AREAS: Record<AreaKind, string> = {
  river_basin: 'River basins',
  groundwater_basin: 'Groundwater basins',
  aquifer: 'Aquifers',
}
// The U.S. Drought Monitor's own colors, which people know from its maps.
const DROUGHT = [
  ['Abnormally dry', '#ffff00'],
  ['Moderate', '#fcd37f'],
  ['Severe', '#ffaa00'],
  ['Extreme', '#e60000'],
  ['Exceptional', '#730000'],
]
export const DROUGHT_COLOR: ExpressionSpecification = [
  'match',
  ['get', 'level'],
  1,
  DROUGHT[1][1],
  2,
  DROUGHT[2][1],
  3,
  DROUGHT[3][1],
  4,
  DROUGHT[4][1],
  DROUGHT[0][1],
]

type Choice = AreaKind | 'drought' | ''

/** Which map to lay under the sites, and the map. */
export function useMapOverlay() {
  const [choice, setChoice] = useState<Choice>('')
  const drought = useQuery({
    queryKey: ['drought'],
    queryFn: () => getDrought(),
    enabled: choice === 'drought',
    staleTime: 60 * 60_000,
  })
  const areas = useQuery({
    queryKey: ['areas', choice],
    queryFn: () => getAreas(choice as AreaKind),
    enabled: choice !== '' && choice !== 'drought',
    staleTime: 60 * 60_000,
  })
  const overlay = useMemo((): Overlay | null => {
    if (choice === 'drought') {
      return drought.data ? { data: drought.data, color: DROUGHT_COLOR } : null
    }
    if (choice === '' || !areas.data) return null
    return {
      data: {
        type: 'FeatureCollection',
        features: areas.data.features.map(({ geometry, properties }) => ({
          type: 'Feature',
          geometry,
          properties: { name: `${properties.title}, ${properties.sites} sites` },
        })),
      },
    }
  }, [choice, drought.data, areas.data])
  const chosen = choice === 'drought' ? drought : areas
  return {
    overlay,
    choice,
    setChoice,
    week: choice === 'drought' ? drought.data?.week : undefined,
    failed: choice !== '' && chosen.isError,
  }
}

type Props = Omit<ReturnType<typeof useMapOverlay>, 'overlay'>

export function OverlayPicker({ choice, setChoice, week, failed }: Props) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-card p-4 text-sm shadow-sm">
      <Label htmlFor="map-overlay">Show under the sites</Label>
      <NativeSelect
        id="map-overlay"
        className="w-full"
        value={choice}
        onChange={(event) => setChoice(event.target.value as Choice)}
      >
        <NativeSelectOption value="">Nothing</NativeSelectOption>
        <NativeSelectOption value="drought">Drought</NativeSelectOption>
        {Object.entries(AREAS).map(([kind, label]) => (
          <NativeSelectOption key={kind} value={kind}>
            {label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {failed && <p role="status">Could not load that map.</p>}
      {week && (
        <>
          <ul aria-label="Drought levels" className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
            {DROUGHT.map(([name, color]) => (
              <li key={name} className="flex items-center gap-1.5">
                <span className="size-3 rounded-xs border" style={{ background: color }} />
                {name}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            {formatWeek(week)}, from the{' '}
            <a className="underline" href="https://droughtmonitor.unl.edu">
              U.S. Drought Monitor
            </a>
          </p>
        </>
      )}
    </div>
  )
}
