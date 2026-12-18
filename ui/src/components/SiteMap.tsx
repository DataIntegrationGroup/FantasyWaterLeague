import { setWorkerUrl } from 'maplibre-gl'
// maplibre-gl 6 can't find its worker inside a bundle, so let Vite place it.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useTheme } from 'next-themes'
import { useEffect, useMemo, useRef } from 'react'
import type { SiteFeature } from '@/api/client'
import {
  Map as BaseMap,
  DEFAULT_MAP_STYLE,
  Layer,
  type LayerProps,
  type MapRef,
  Source,
} from '@/components/ui/map'
import { useCssVars } from '@/hooks/use-css-vars'
import { SITE_TYPES } from '@/sites'

setWorkerUrl(workerUrl)

const DARK_MAP_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'
const TOKENS = ['chart-1', 'chart-2', 'chart-3', 'background', 'foreground'] as const
const NO_SITE = -1

type Props = {
  sites: SiteFeature[]
  selected: SiteFeature | null
  onSelect: (siteId: number) => void
}

export function SiteMap({ sites, selected, onSelect }: Props) {
  const map = useRef<MapRef>(null)
  const { resolvedTheme } = useTheme()
  const tokens = useCssVars(TOKENS)
  const selectedPoint = selected?.geometry.coordinates
  const data = useMemo(() => ({ type: 'FeatureCollection' as const, features: sites }), [sites])

  // Center the pick, so neither the filters nor the side panel covers it.
  useEffect(() => {
    if (selectedPoint) map.current?.easeTo({ center: selectedPoint })
  }, [selectedPoint])

  const points: LayerProps = {
    id: 'sites',
    type: 'circle',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 4, 10, 8],
      'circle-color': [
        'match',
        ['get', 'site_type'],
        'stream_gauge',
        tokens[SITE_TYPES.stream_gauge.color],
        'groundwater_well',
        tokens[SITE_TYPES.groundwater_well.color],
        tokens[SITE_TYPES.rain_gauge.color],
      ],
      'circle-stroke-color': tokens.background,
      'circle-stroke-width': 1,
    },
  }
  const ring: LayerProps = {
    id: 'selected-site',
    type: 'circle',
    filter: ['==', ['id'], selected?.id ?? NO_SITE],
    paint: {
      'circle-radius': 11,
      'circle-color': 'transparent',
      'circle-stroke-color': tokens.foreground,
      'circle-stroke-width': 3,
    },
  }

  return (
    <BaseMap
      ref={map}
      mapStyle={resolvedTheme === 'dark' ? DARK_MAP_STYLE : DEFAULT_MAP_STYLE}
      interactiveLayerIds={['sites']}
      onClick={(event) => {
        const id = event.features?.[0]?.id
        if (typeof id === 'number') onSelect(id)
      }}
      onMouseEnter={(event) => {
        event.target.getCanvas().style.cursor = 'pointer'
      }}
      onMouseLeave={(event) => {
        event.target.getCanvas().style.cursor = ''
      }}
    >
      <Source id="sites" type="geojson" data={data}>
        <Layer {...points} />
        <Layer {...ring} />
      </Source>
    </BaseMap>
  )
}
