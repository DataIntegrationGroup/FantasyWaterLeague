import type { Geometry } from 'geojson'
import type { Site, SiteType } from '@/api/client'

/** The league's catalog: OGC API - Records of its sites, basins and data files. */
const CATALOG = '/ogcapi/collections'
// More sites than any one kind has, so one answer holds every match.
const EVERY_SITE = 2000
export const FILES_PER_PAGE = 10

export type RecordLink = { rel: string; href: string; title?: string; type?: string }

type BaseRecord<Properties> = {
  id: string
  time: { interval: [string, string] } | null
  properties: { title: string; description: string } & Properties
  links: RecordLink[]
}

export type SiteRecord = BaseRecord<{
  provider: string
  parameter: string
  unit: string
  river_basin?: string
  groundwater_basin?: string
  aquifer?: string
  drought?: string
}>
export type FileRecord = BaseRecord<{ formats?: { name: string }[] }> & { collection: string }
export type AreaKind = 'river_basin' | 'groundwater_basin' | 'aquifer'
export type AreaRecord = BaseRecord<{ type: AreaKind; sites: number }> & {
  type: 'Feature'
  geometry: Geometry
}
export type RecordPage<T> = { features: T[]; numberMatched: number }

export type SiteSearch = {
  type: SiteType
  text: string
  /** West, south, east, north. */
  box?: string
  /** Only sites whose readings had started by this year. */
  by?: string
}

async function get<T>(path: string): Promise<T> {
  const response = await fetch(path, { headers: { Accept: 'application/geo+json' } })
  if (!response.ok) throw new Error(`${path} failed: ${response.status}`)
  return response.json()
}

/** Commas and colons mean something in these, and read better as they are. */
const query = (params: Record<string, string | number | undefined>) =>
  Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== '')
    .map(
      ([name, value]) =>
        `${name}=${encodeURIComponent(`${value}`).replaceAll('%2C', ',').replaceAll('%3A', ':').replaceAll('%2F', '/')}`,
    )
    .join('&')

/** A site's record, which has the same ID in every copy of the league. */
export const recordId = (site: Pick<Site, 'source' | 'source_id' | 'site_type'>) =>
  `${site.source}-${site.source_id}-${site.site_type}`

export const siteRecordPath = (site: Site) =>
  `${CATALOG}/sites/items/${encodeURIComponent(recordId(site))}`

export function siteSearchPath({ type, text, box, by }: SiteSearch): string {
  const params = { type, q: text.trim(), bbox: box, datetime: by && `${by}-01-01` }
  return `${CATALOG}/sites/items?${query({ ...params, limit: EVERY_SITE })}`
}

/** Dates are like 2026-07-06, or empty. */
export function fileSearchPath(collection: string, text: string, from: string, to: string) {
  const datetime = from || to ? `${from || '..'}/${to || '..'}` : ''
  return `${CATALOG}/${collection}/items?${query({ q: text.trim(), datetime, limit: FILES_PER_PAGE })}`
}

/** The files a record leads to, by format. */
export const downloadsOf = ({ links }: { links: RecordLink[] }) =>
  links
    .filter(({ rel }) => rel === 'enclosure')
    .map(({ href, type }) => ({ href, format: type === 'text/csv' ? 'CSV' : 'GeoParquet' }))

export const getSiteRecord = (site: Site) => get<SiteRecord>(siteRecordPath(site))
/** Every basin or aquifer of a kind, with its shape. */
export const areasPath = (type: AreaKind) => `${CATALOG}/areas/items?${query({ type, limit: 100 })}`
export const getAreas = (type: AreaKind) => get<RecordPage<AreaRecord>>(areasPath(type))
export const findSites = (path: string) => get<RecordPage<SiteRecord>>(path)
export const findFiles = (path: string, offset: number) =>
  get<RecordPage<FileRecord>>(offset ? `${path}&offset=${offset}` : path)

/** The whole address, to show or to open somewhere else. */
export const fullAddress = (path: string) => `${window.location.origin}${path}`
