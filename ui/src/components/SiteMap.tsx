import type { FeatureCollection } from 'geojson'
import { type ExpressionSpecification, type MapGeoJSONFeature, setWorkerUrl } from 'maplibre-gl'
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
const TOKENS = [
  'chart-1',
  'chart-2',
  'chart-3',
  'snow',
  'reservoir',
  'background',
  'foreground',
] as const
const NO_SITE = -1
const NEW_MEXICO: Bounds = [
  [-109.1, 31.3],
  [-103, 37],
]
// Room at the bottom for the map credits.
const PADDING = { top: 24, left: 24, right: 24, bottom: 48 }
const MILES_PER_DEGREE = 69

type Bounds = [[number, number], [number, number]]

export type Overlay = {
  data: FeatureCollection
  /** Fills the areas. Without one, only their edges show. */
  color?: ExpressionSpecification
}

type Props = {
  sites: SiteFeature[]
  selected: SiteFeature | null
  onSelect: (siteId: number) => void
  /** Circles to draw. The map shows the last one or, if there are none, the state. */
  areas?: SearchArea[]
  /** Basins or drought, drawn under the sites. */
  overlay?: Overlay | null
}

export function SiteMap({ sites, selected, onSelect, areas, overlay }: Props) {
  const map = useRef<MapRef>(null)
  const { resolvedTheme } = useTheme()
  const tokens = useCssVars(TOKENS)
  const looksAround = areas !== undefined
  const [hovered, setHovered] = useState<SiteFeature | null>(null)
  // The basin or drought level under the pointer.
  const [over, setOver] = useState<{ name: string; at: [number, number] } | null>(null)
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

  const kind: ExpressionSpecification = ['get', 'site_type']
  const points: LayerProps = {
    id: 'sites',
    type: 'circle',
    paint: {
      'circle-radius': [
        'interpolate',
        ['linear'],
        ['zoom'],
        5,
        ['match', kind, 'reservoir', 9, 'snow_station', 5, 4],
        10,
        ['match', kind, 'reservoir', 14, 'snow_station', 9, 8],
      ],
      'circle-color': [
        'match',
        kind,
        'stream_gauge',
        tokens[SITE_TYPES.stream_gauge.color],
        'groundwater_well',
        tokens[SITE_TYPES.groundwater_well.color],
        'reservoir',
        tokens[SITE_TYPES.reservoir.color],
        // Snow stations are rings, because five colors are hard to tell apart.
        'snow_station',
        tokens.background,
        tokens[SITE_TYPES.rain_gauge.color],
      ],
      'circle-stroke-color': [
        'match',
        kind,
        'snow_station',
        tokens[SITE_TYPES.snow_station.color],
        tokens.background,
      ],
      'circle-stroke-width': ['match', kind, 'snow_station', 2, 1],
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
      interactiveLayerIds={overlay ? ['sites', 'overlay'] : ['sites']}
      onClick={(event) => {
        const id = siteUnder(event.features)
        if (id !== undefined) onSelect(id)
      }}
      onMouseMove={(event) => {
        const id = siteUnder(event.features)
        event.target.getCanvas().style.cursor = id === undefined ? '' : 'pointer'
        setHovered(sites.find((site) => site.id === id) ?? null)
        const name = event.features?.find(({ layer }) => layer.id === 'overlay')?.properties.name
        setOver(name ? { name, at: [event.lngLat.lng, event.lngLat.lat] } : null)
      }}
      onMouseOut={() => {
        setHovered(null)
        setOver(null)
      }}
      showScale={false}
      initialViewState={{ bounds: view ?? NEW_MEXICO, fitBoundsOptions: { padding: PADDING } }}
    >
      <ScaleControl position="bottom-left" unit="imperial" />
      {overlay && (
        <Source id="overlay" type="geojson" data={overlay.data}>
          <Layer
            id="overlay"
            type="fill"
            beforeId="area-edge"
            paint={{
              'fill-color': overlay.color ?? tokens.foreground,
              'fill-opacity': overlay.color ? 0.45 : 0.04,
            }}
          />
          <Layer
            id="overlay-edge"
            type="line"
            beforeId="area-edge"
            paint={{
              'line-color': tokens.foreground,
              'line-width': 1,
              'line-opacity': overlay.color ? 0.25 : 0.7,
            }}
          />
        </Source>
      )}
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
      {over && !hovered && (
        <Marker
          longitude={over.at[0]}
          latitude={over.at[1]}
          anchor="bottom"
          offset={[0, -12]}
          style={{ pointerEvents: 'none' }}
        >
          <span className="rounded-md border bg-background px-2 py-1 text-xs">{over.name}</span>
        </Marker>
      )}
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

/** The site under the pointer. An area there has no say in it. */
function siteUnder(features: MapGeoJSONFeature[] | undefined): number | undefined {
  const id = features?.find(({ layer }) => layer.id === 'sites')?.id
  return typeof id === 'number' ? id : undefined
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
