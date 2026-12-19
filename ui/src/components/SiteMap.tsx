import { setWorkerUrl } from 'maplibre-gl'
// maplibre-gl 6 can't find its worker inside a bundle, so let Vite place it.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useTheme } from 'next-themes'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { SearchArea, SiteFeature } from '@/api/client'
import {
  Map as BaseMap,
  DEFAULT_MAP_STYLE,
  Layer,
  type LayerProps,
  type MapRef,
  Marker,
  ScaleControl,
  Source,
} from '@/components/ui/map'
import { useCssVars } from '@/hooks/use-css-vars'
import { SITE_TYPES } from '@/sites'

setWorkerUrl(workerUrl)

const DARK_MAP_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'
const TOKENS = ['chart-1', 'chart-2', 'chart-3', 'background', 'foreground'] as const
const NO_SITE = -1
const NEW_MEXICO: Bounds = [
  [-109.1, 31.3],
  [-103, 37],
]
// Room at the bottom for the map credits.
const PADDING = { top: 24, left: 24, right: 24, bottom: 48 }
const MILES_PER_DEGREE = 69

type Bounds = [[number, number], [number, number]]

type Props = {
  sites: SiteFeature[]
  selected: SiteFeature | null
  onSelect: (siteId: number) => void
  /** Circles to draw. The map shows the last one or, if there are none, the state. */
  areas?: SearchArea[]
}

export function SiteMap({ sites, selected, onSelect, areas }: Props) {
  const map = useRef<MapRef>(null)
  const { resolvedTheme } = useTheme()
  const tokens = useCssVars(TOKENS)
  const looksAround = areas !== undefined
  const [hovered, setHovered] = useState<SiteFeature | null>(null)
  const selectedPoint = selected?.geometry.coordinates
  const data = useMemo(() => ({ type: 'FeatureCollection' as const, features: sites }), [sites])

  // Center the pick, so neither the filters nor the side panel covers it.
  useEffect(() => {
    if (!selectedPoint || !map.current) return
    // While comparing sites in an area, the map stays put.
    if (looksAround && map.current.getBounds().contains(selectedPoint)) return
    map.current.easeTo({ center: selectedPoint })
  }, [selectedPoint, looksAround])

  const view = useMemo(() => areas && viewOf(areas.at(-1)), [areas])
  useEffect(() => {
    if (view) map.current?.fitBounds(view, { padding: PADDING })
  }, [view])

  const circles = useMemo(
    () => ({ type: 'FeatureCollection' as const, features: (areas ?? []).map(circle) }),
    [areas],
  )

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
      onMouseMove={(event) => {
        const id = event.features?.[0]?.id
        event.target.getCanvas().style.cursor = id === undefined ? '' : 'pointer'
        setHovered(sites.find((site) => site.id === id) ?? null)
      }}
      onMouseOut={() => setHovered(null)}
      showScale={false}
      initialViewState={{ bounds: view ?? NEW_MEXICO, fitBoundsOptions: { padding: PADDING } }}
    >
      <ScaleControl position="bottom-left" unit="imperial" />
      <Source id="areas" type="geojson" data={circles}>
        <Layer
          id="area-edge"
          type="line"
          paint={{
            'line-color': tokens.foreground,
            'line-width': 1.5,
            'line-dasharray': [3, 2],
          }}
        />
      </Source>
      <Source id="sites" type="geojson" data={data}>
        <Layer {...points} />
        <Layer {...ring} />
      </Source>
      {hovered && (
        <Marker
          longitude={hovered.geometry.coordinates[0]}
          latitude={hovered.geometry.coordinates[1]}
          anchor="bottom"
          offset={[0, -12]}
          style={{ pointerEvents: 'none' }}
        >
          <span className="rounded-md bg-foreground px-2 py-1 text-xs text-background">
            {hovered.properties.name}
          </span>
        </Marker>
      )}
    </BaseMap>
  )
}

function viewOf(area: SearchArea | undefined): Bounds {
  if (!area) return NEW_MEXICO
  const [lon, lat] = area.coordinates
  const [across, up] = degrees(area)
  return [
    [lon - across, lat - up],
    [lon + across, lat + up],
  ]
}

function circle(area: SearchArea) {
  const [lon, lat] = area.coordinates
  const [across, up] = degrees(area)
  const ring = Array.from({ length: 65 }, (_, index) => {
    const angle = (index / 64) * 2 * Math.PI
    return [lon + across * Math.cos(angle), lat + up * Math.sin(angle)]
  })
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: { type: 'LineString' as const, coordinates: ring },
  }
}

/** The area's radius in degrees of longitude and latitude. */
function degrees({ coordinates: [, lat], miles }: SearchArea): [number, number] {
  const up = miles / MILES_PER_DEGREE
  return [up / Math.cos((lat * Math.PI) / 180), up]
}
