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

export type SiteScore = { site_id: number; points: number }

export type GameScores = { start: string; end: string; scores: SiteScore[] }

export type ReplayOptions = {
  starts: { week: string; turns: number }[]
  lineup: Record<SiteType, number>
  max_trades: number
}

export type ReplayTurn = {
  turn: number
  start: string
  end: string
  points: number
  sites: SiteScore[]
}

export type Replay = {
  id: number
  first_week: string
  turn: number
  turns: number
  points: number
  history: ReplayTurn[]
}

export type Trade = { drop: number; add: number }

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

async function request<T>(path: string, body?: object): Promise<T> {
  const token = await login?.getToken()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (body) headers['Content-Type'] = 'application/json'
  const response = await fetch(`/api/v1${path}`, {
    headers,
    ...(body && { method: 'POST', body: JSON.stringify(body) }),
  })
  if (response.status === 401) login?.onRejected()
  // A broken rule, with a sentence for the player.
  if (response.status === 422) {
    const { detail } = await response.json()
    if (typeof detail === 'string') throw new Error(detail)
  }
  if (!response.ok) throw new Error(`${path} failed: ${response.status}`)
  return response.json()
}

const get = <T>(path: string) => request<T>(path)

export const getHealth = () => get<Health>('/health')
export const getAuthConfig = () => get<AuthConfig>('/auth/config')
export const getSites = () => get<SiteCollection>('/sites')

// Old games can hold sites that have since stopped reporting.
export const getAllSites = () => get<SiteCollection>('/sites?include_inactive=true')
export const getScores = () => get<GameScores>('/scores')

export function getObservations(siteId: number, start: Date): Promise<Observation[]> {
  const query = new URLSearchParams({ start: start.toISOString(), limit: '10000' })
  return get(`/sites/${siteId}/observations?${query}`)
}

export const getReplayOptions = () => get<ReplayOptions>('/replays/options')
export const getStartingPool = (week: string) => get<SiteScore[]>(`/replays/pool?start=${week}`)
export const getReplays = () => get<Replay[]>('/replays')
export const getReplay = (id: number) => get<Replay>(`/replays/${id}`)
export const getReplayPool = (id: number) => get<SiteScore[]>(`/replays/${id}/pool`)

export const startReplay = (firstWeek: string, siteIds: number[]) =>
  request<Replay>('/replays', { first_week: firstWeek, site_ids: siteIds })

export const playTurn = (id: number, turn: number, trades: Trade[]) =>
  request<Replay>(`/replays/${id}/turns`, { turn, trades })
