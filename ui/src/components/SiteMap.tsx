import { Map as MapLibreMap, NavigationControl } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef } from 'react'

// Centered on New Mexico. The demo style needs no API key; swap for a production basemap later.
const NEW_MEXICO: [number, number] = [-106.1, 34.4]

export function SiteMap() {
  const container = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!container.current) return
    const map = new MapLibreMap({
      container: container.current,
      style: 'https://demotiles.maplibre.org/style.json',
      center: NEW_MEXICO,
      zoom: 5.5,
    })
    map.addControl(new NavigationControl(), 'top-right')
    return () => map.remove()
  }, [])

  return <div ref={container} data-testid="site-map" style={{ height: 480 }} />
}
