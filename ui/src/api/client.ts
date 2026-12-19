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

export type GameScores = {
  start: string
  end: string
  scores: { site_id: number; points: number }[]
}

export type AuthConfig = {
  login_required: boolean
  authority: string | null
  client_id: string | null
}

/** The signed-in player's token. Unset when login is off. */
type Login = { getToken: () => Promise<string | undefined>; onRejected: () => void }
let login: Login | null = null

export function setLogin(value: Login | null) {
  login = value
}

async function get<T>(path: string): Promise<T> {
  const token = await login?.getToken()
  const response = await fetch(
    `/api/v1${path}`,
    token ? { headers: { Authorization: `Bearer ${token}` } } : undefined,
  )
  if (response.status === 401) login?.onRejected()
  if (!response.ok) {
    throw new Error(`GET ${path} failed: ${response.status}`)
  }
  return response.json()
}

export const getHealth = () => get<Health>('/health')
export const getAuthConfig = () => get<AuthConfig>('/auth/config')
export const getSites = () => get<SiteCollection>('/sites')

export const getScores = () => get<GameScores>('/scores')

export function getObservations(siteId: number, start: Date): Promise<Observation[]> {
  const query = new URLSearchParams({ start: start.toISOString(), limit: '10000' })
  return get(`/sites/${siteId}/observations?${query}`)
}
