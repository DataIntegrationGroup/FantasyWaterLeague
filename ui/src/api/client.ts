export type Health = { status: string }

export type SiteType = 'stream_gauge' | 'groundwater_well' | 'rain_gauge'
export type SourceName = 'usgs' | 'ocotillo' | 'nws' | 'cocorahs'

export type Site = {
  id: number
  source: SourceName
  source_id: string
  site_type: SiteType
  name: string
  unit: string
  url: string
  is_active: boolean
  latest_value: number | null
  latest_at: string | null
}

export type SiteFeature = {
  type: 'Feature'
  id: number
  geometry: { type: 'Point'; coordinates: [number, number] }
  properties: Site
}

export type SiteCollection = { type: 'FeatureCollection'; features: SiteFeature[] }

export type Observation = { observed_at: string; value: number; qualifier: string | null }

async function get<T>(path: string): Promise<T> {
  const response = await fetch(`/api/v1${path}`)
  if (!response.ok) {
    throw new Error(`GET ${path} failed: ${response.status}`)
  }
  return response.json()
}

export const getHealth = () => get<Health>('/health')
export const getSites = () => get<SiteCollection>('/sites')

export function getObservations(siteId: number, start: Date): Promise<Observation[]> {
  const query = new URLSearchParams({ start: start.toISOString(), limit: '10000' })
  return get(`/sites/${siteId}/observations?${query}`)
}
