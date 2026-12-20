import type { Geometry } from 'geojson'
import { readableName } from '@/names'
import type { Emblem, TeamColor } from '@/team'

export type Health = { status: string }

/** The kinds a season's lineup is made of. */
export type LineupType = 'stream_gauge' | 'groundwater_well' | 'rain_gauge'
export type SiteType = LineupType | 'snow_station' | 'reservoir'
export type SourceName = 'usgs' | 'ocotillo' | 'nws' | 'cocorahs' | 'snotel' | 'usace' | 'usbr'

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

/** A U.S. Drought Monitor map: a shape for each level, 0 to 4. */
export type DroughtMap = {
  type: 'FeatureCollection'
  week: string
  features: {
    type: 'Feature'
    geometry: Geometry
    properties: { level: number; name: string }
  }[]
}

export type SiteScore = { site_id: number; points: number }

/** How far a site moved in a game: how much it rose, or inches of rain. */
export type Swing = { points: number; change: number }

/** A game in three-hour steps. Null where nothing was measured. */
export type Slots = (number | null)[]

export type Outlook = {
  site_id: number
  weeks: (Swing & { week: string })[]
  usual: Swing | null
  forecast: (Swing & { first: number; slots: Slots }) | null
}

export type LiveOutlook = Outlook & {
  forecast_start: string
  game: { start: string; end: string; first: number | null; slots: Slots; points: number[] }
}

export type WellLevel = { measured_at: string; depth: number }

/** A well as it was built, and its long record of hand measurements. */
export type WellHistory = {
  well_depth: number | null
  aquifer: string | null
  levels: WellLevel[]
}

/** A well with enough of a record to watch over time. */
export type WellSummary = {
  site_id: number
  first_measured: string
  last_measured: string
  measurements: number
  drop: number
}

export type BetOffer = { site_id: number; line: number }

export type ReplayPool = { sites: Outlook[]; bets: BetOffer[] }

export type Bet = { site_id: number; over: boolean }

export type SettledBet = Bet & { line: number; points: number; won: boolean }

export type SiteRun = {
  site_id: number
  first: number | null
  slots: Slots
  points: number[]
  forecast: Slots | null
}

export type ReplayRun = { start: string; end: string; sites: SiteRun[] }

export type ReplayOptions = {
  starts: { week: string; turns: number }[]
  lineup: Record<LineupType, number>
  max_trades: number
  max_bets: number
  bet_points: number
}

export type ReplayTurn = {
  turn: number
  start: string
  end: string
  points: number
  sites: SiteScore[]
  bets: SettledBet[]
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

export type GameScores = { start: string; end: string; scores: SiteScore[] }

export type Team = { name: string; color: TeamColor; emblem: Emblem }

/** A circle on the map to look in. */
export type SearchArea = { coordinates: [number, number]; miles: number }

/** A site, and why it is or isn't an answer. */
export type HuntGuess = { site_id: number; correct: boolean; reason: string }

export type HuntClue = {
  text: string
  site_type: SiteType
  week: string | null
  status: 'open' | 'solved' | 'revealed'
  /** What it earned or, while it is open, what it would earn now. */
  points: number
  area: SearchArea | null
  hint: SearchArea | null
  guesses: HuntGuess[]
  revealed: HuntGuess | null
}

export type Hunt = {
  id: number
  /** Set for the hunt everyone plays that week. */
  week: string | null
  points: number
  total_clues: number
  penalty: number
  finished: boolean
  /** Those solved, and the one being worked on. */
  clues: HuntClue[]
}

export type HuntMove = { clue: number; kind: 'guess' | 'hint' | 'reveal'; site_id?: number }

export type HuntSite = {
  record: {
    first_measured: string
    last_measured: string
    measurements: number
    first_depth: number
    last_depth: number
  } | null
  weeks: { week: string; change: number }[]
}

export type Standing = { rank: number; team: Team | null; is_you: boolean; points: number }
export type SeasonStanding = Standing & { first_week: string; weeks: number }
export type HuntStanding = Standing & { solved: number; total_clues: number }

export type Leaderboard = {
  min_season_weeks: number
  seasons: SeasonStanding[]
  hunt_week: string
  hunt: HuntStanding[]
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

/** The last time a source was pulled, for its sites or its readings. */
export type SourceStatus = {
  source: SourceName
  kind: 'sites' | 'observations'
  status: 'running' | 'succeeded' | 'failed'
  started_at: string
  row_count: number
}

export const getHealth = () => get<Health>('/health')
export const getIngestionStatus = () => get<SourceStatus[]>('/ingestion/status')
export const getAuthConfig = () => get<AuthConfig>('/auth/config')
export const getSites = () => getCatalog('/sites')

// Old games can hold sites that have since stopped reporting.
export const getAllSites = () => getCatalog('/sites?include_inactive=true')

async function getCatalog(path: string): Promise<SiteCollection> {
  const catalog = await get<SiteCollection>(path)
  return {
    ...catalog,
    features: catalog.features.map((feature) => ({
      ...feature,
      properties: { ...feature.properties, name: readableName(feature.properties.name) },
    })),
  }
}

export const getWellHistory = (siteId: number) => get<WellHistory>(`/sites/${siteId}/history`)
/** The newest drought map, or the one for a week like 2026-07-07. */
export const getDrought = (week?: string) =>
  get<DroughtMap>(week ? `/drought?week=${week}` : '/drought')
export const getWells = () => get<WellSummary[]>('/sites/wells')
export const getOutlook = (siteId: number) => get<LiveOutlook>(`/sites/${siteId}/outlook`)

export function getObservations(siteId: number, start: Date): Promise<Observation[]> {
  const query = new URLSearchParams({ start: start.toISOString(), limit: '10000' })
  return get(`/sites/${siteId}/observations?${query}`)
}

export const getScores = () => get<GameScores>('/scores')

export const getTeam = () => get<Team | null>('/team')
export const saveTeam = (team: Team) => request<Team>('/team', team)

/** The week's hunt first, then the player's own. */
export const getHunts = () => get<Hunt[]>('/hunts')
export const getHunt = (id: number) => get<Hunt>(`/hunts/${id}`)
export const startHunt = () => request<Hunt>('/hunts', {})
export const makeHuntMove = (id: number, move: HuntMove) =>
  request<Hunt>(`/hunts/${id}/moves`, move)
export const getHuntSite = (siteId: number) => get<HuntSite>(`/hunts/sites/${siteId}`)

export const getLeaderboard = () => get<Leaderboard>('/leaderboard')

export const getReplayOptions = () => get<ReplayOptions>('/replays/options')
export const getStartingPool = (week: string) => get<ReplayPool>(`/replays/pool?start=${week}`)
export const getReplays = () => get<Replay[]>('/replays')
export const getReplay = (id: number) => get<Replay>(`/replays/${id}`)
export const getReplayPool = (id: number) => get<ReplayPool>(`/replays/${id}/pool`)
export const getReplayRun = (id: number, turn: number) =>
  get<ReplayRun>(`/replays/${id}/turns/${turn}`)

export const startReplay = (firstWeek: string, siteIds: number[], bets: Bet[]) =>
  request<Replay>('/replays', { first_week: firstWeek, site_ids: siteIds, bets })

export const playTurn = (id: number, turn: number, trades: Trade[], bets: Bet[]) =>
  request<Replay>(`/replays/${id}/turns`, { turn, trades, bets })
