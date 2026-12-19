/** The league's STAC catalog: a public API that lists its data files. */
export const STAC_URL = (
  import.meta.env.VITE_STAC_URL || 'https://fwl-stac-auejgdbofq-wn.a.run.app'
).replace(/\/+$/, '')

const PAGE_SIZE = 10

export type StacCollection = { id: string; title: string; description: string }

export type StacColumn = { name: string; type: string; description: string }

export type StacItem = {
  id: string
  collection: string
  properties: {
    title: string
    start_datetime: string
    end_datetime: string
    'table:row_count': number
    'table:columns': StacColumn[]
  }
  assets: Record<string, { href: string; title: string; type: string }>
}

export type StacPage = { features: StacItem[]; links: { rel: string; href: string }[] }

/** One line of a data file, by column. Every value is text, and empty if there was none. */
export type DataRow = Record<string, string>

async function get(url: string): Promise<Response> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} failed: ${response.status}`)
  return response
}

export async function getCollections(): Promise<StacCollection[]> {
  return (await (await get(`${STAC_URL}/collections`)).json()).collections
}

/** The address that lists a collection, newest first. Dates are like 2026-07-06, or empty. */
export function itemsUrl(collection: string, from: string, to: string): string {
  const query = [`limit=${PAGE_SIZE}`, 'sortby=-datetime']
  if (from || to) {
    const start = from ? `${from}T00:00:00Z` : '..'
    const end = to ? `${to}T23:59:59Z` : '..'
    query.push(`datetime=${start}/${end}`)
  }
  return `${STAC_URL}/collections/${encodeURIComponent(collection)}/items?${query.join('&')}`
}

export const itemUrl = (collection: string, id: string) =>
  `${STAC_URL}/collections/${encodeURIComponent(collection)}/items/${encodeURIComponent(id)}`

export const getItems = async (url: string): Promise<StacPage> => (await get(url)).json()
export const getItem = async (url: string): Promise<StacItem> => (await get(url)).json()
export const getRows = async (url: string) => parseCsv(await (await get(url)).text())

/** Site names can hold commas and quotes, so it isn't enough to split on commas. */
export function parseCsv(text: string): DataRow[] {
  const lines: string[][] = [[]]
  for (const [, quoted, plain, end] of text.matchAll(
    /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g,
  )) {
    lines.at(-1)?.push(quoted?.replaceAll('""', '"') ?? plain)
    if (!end) break
    if (end !== ',') lines.push([])
  }
  const [header, ...rows] = lines
  return rows
    .filter((row) => row.length === header.length)
    .map((row) => Object.fromEntries(header.map((column, index) => [column, row[index]])))
}
