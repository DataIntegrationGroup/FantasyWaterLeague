import { useQuery } from '@tanstack/react-query'
import { ArrowLeftIcon, DownloadIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import {
  getDrought,
  type Site,
  type SiteFeature,
  type SiteType,
  type SourceName,
} from '@/api/client'
import { type DataRow, getItem, getRows, itemUrl, type StacColumn } from '@/api/stac'
import { RequestLine } from '@/components/data/RequestLine'
import { DROUGHT_COLOR } from '@/components/MapOverlay'
import { SiteIcon } from '@/components/SiteIcon'
import { SiteMap } from '@/components/SiteMap'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { readableName } from '@/names'
import { formatDay, formatWeek } from '@/sites'

const ROWS = 25

/** One file in the catalog: where its sites are, what it says, and the downloads. */
export function DataFile() {
  const { collection = '', id = '' } = useParams()
  const url = itemUrl(collection, id)
  const item = useQuery({ queryKey: ['stac', 'item', url], queryFn: () => getItem(url) })
  const csv = item.data?.assets.csv?.href
  const file = useQuery({
    queryKey: ['stac', 'rows', csv],
    queryFn: () => getRows(csv ?? ''),
    enabled: csv !== undefined,
    staleTime: 10 * 60_000,
  })
  // A drought file's shapes go under its sites.
  const week = collection === 'drought' ? file.data?.[0]?.week : undefined
  const drought = useQuery({
    queryKey: ['drought', week],
    queryFn: () => getDrought(week),
    enabled: week !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
  })
  const sites = useMemo(() => sitesIn(file.data ?? []), [file.data])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const selected = sites.find((site) => site.id === selectedId) ?? null

  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row-reverse">
      <div className="h-[38%] shrink-0 lg:h-auto lg:min-w-0 lg:flex-1 lg:shrink">
        <SiteMap
          sites={sites}
          selected={selected}
          onSelect={setSelectedId}
          overlay={drought.data ? { data: drought.data, color: DROUGHT_COLOR } : null}
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto border-t p-4 lg:w-120 lg:flex-none lg:border-t-0 lg:border-r lg:p-6">
        <Link
          to={`/data?collection=${encodeURIComponent(collection)}`}
          className="inline-flex items-center gap-1.5 self-start text-sm text-primary underline underline-offset-4"
        >
          <ArrowLeftIcon aria-hidden="true" className="size-4" />
          All files
        </Link>
        {item.isPending && <Skeleton aria-label="Loading the file" className="h-40 shrink-0" />}
        {(item.isError || file.isError) && (
          <Alert variant="destructive">
            <AlertDescription>
              {item.isError
                ? 'Could not find this file in the catalog.'
                : 'Could not open the file. You can still download it.'}
            </AlertDescription>
          </Alert>
        )}
        {item.isSuccess && (
          <>
            <div className="flex flex-col gap-1">
              <h2 className="font-heading text-2xl font-semibold">{item.data.properties.title}</h2>
              <p className="text-sm text-muted-foreground">
                {formatDay(item.data.properties.start_datetime)} to{' '}
                {formatDay(item.data.properties.end_datetime)}
                {file.isSuccess && `, ${sites.length.toLocaleString()} sites`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {Object.entries(item.data.assets).map(([key, asset]) => (
                <Button
                  key={key}
                  variant="outline"
                  nativeButton={false}
                  render={<a href={asset.href} download />}
                >
                  <DownloadIcon aria-hidden="true" />
                  {asset.title}
                </Button>
              ))}
            </div>
            {file.isLoading && <Skeleton aria-label="Opening the file" className="h-64 shrink-0" />}
            {file.isSuccess && (
              <Rows
                rows={file.data}
                columns={item.data.properties['table:columns']}
                selected={selected}
                onSelect={setSelectedId}
                sites={sites}
              />
            )}
            <RequestLine url={url} api="STAC" />
          </>
        )}
      </div>
    </div>
  )
}

type RowsProps = {
  rows: DataRow[]
  columns: StacColumn[]
  sites: SiteFeature[]
  selected: SiteFeature | null
  onSelect: (siteId: number | null) => void
}

function Rows({ rows, columns, sites, selected, onSelect }: RowsProps) {
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(ROWS)
  const ids = useMemo(
    () => new Map(sites.map((site) => [keyOf(site.properties), site.id])),
    [sites],
  )
  // A drought map has a level for each site in place of points.
  const score = columns.some(({ name }) => name === 'level') ? 'level' : 'points'
  const ranked = useMemo(
    () => [...rows].sort((a, b) => number(b[score]) - number(a[score])),
    [rows, score],
  )
  const term = search.trim().toLowerCase()
  const matches = ranked.filter((row) =>
    `${row.name} ${readableName(row.name)} ${row.source_id}`.toLowerCase().includes(term),
  )
  // A season has each site once a week.
  const weekly = columns.some(({ name }) => name === 'turn')

  return (
    <>
      {selected && (
        <SiteRecord
          key={selected.id}
          name={selected.properties.name}
          type={selected.properties.site_type}
          rows={rows.filter((row) => keyOf(row) === keyOf(selected.properties))}
          columns={columns}
          onClose={() => onSelect(null)}
        />
      )}
      <section className="flex flex-col gap-3">
        <h3 className="font-heading text-lg font-semibold">What's in it</h3>
        <Input
          type="search"
          aria-label="Search sites"
          placeholder="Search by name or ID"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Table className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead>Site</TableHead>
              {weekly && <TableHead className="w-28">Week</TableHead>}
              <TableHead className={score === 'level' ? 'w-40' : 'w-18 text-right'}>
                {score === 'level' ? 'Drought' : 'Points'}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {matches.slice(0, limit).map((row) => {
              const siteId = ids.get(keyOf(row)) ?? null
              return (
                <TableRow
                  key={`${keyOf(row)} ${row.week}`}
                  data-state={siteId === selected?.id ? 'selected' : undefined}
                >
                  <TableCell>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 text-left"
                      onClick={() => onSelect(siteId)}
                    >
                      <SiteIcon type={row.site_type as SiteType} className="size-6" />
                      <span className="line-clamp-2 whitespace-normal">
                        {readableName(row.name)}
                      </span>
                    </button>
                  </TableCell>
                  {weekly && <TableCell>{formatWeek(row.week)}</TableCell>}
                  {score === 'level' ? (
                    <TableCell>{row.drought}</TableCell>
                  ) : (
                    <TableCell className="text-right tabular-nums">
                      {row.points ? number(row.points).toFixed(1) : 'None'}
                    </TableCell>
                  )}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
        <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
          <p role="status">
            {matches.length === 0
              ? 'No sites match'
              : `Showing ${Math.min(limit, matches.length)} of ${matches.length}, ${score === 'level' ? 'driest' : 'most points'} first`}
          </p>
          {matches.length > limit && (
            <Button size="sm" variant="outline" onClick={() => setLimit(limit + ROWS)}>
              Show more
            </Button>
          )}
        </div>
      </section>
    </>
  )
}

type SiteRecordProps = {
  name: string
  type: SiteType
  rows: DataRow[]
  columns: StacColumn[]
  onClose: () => void
}

/** Every column for one site, with the catalog's own descriptions of them. */
function SiteRecord({ name, type, rows, columns, onClose }: SiteRecordProps) {
  const section = useRef<HTMLElement>(null)
  // The site may have been picked on the map, or far down the table.
  useEffect(() => {
    section.current?.scrollIntoView?.({ block: 'nearest' })
  }, [])

  return (
    <section ref={section} aria-label={name} className="flex flex-col gap-3 rounded-xl border p-4">
      <div className="flex items-start gap-3">
        <SiteIcon type={type} />
        <h3 className="min-w-0 flex-1 font-heading text-lg leading-tight font-semibold">{name}</h3>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      {rows.map((row) => (
        <dl key={row.week} className="flex flex-col border-t first-of-type:border-0">
          {columns.map((column) => (
            <div
              key={column.name}
              className="flex justify-between gap-4 border-b py-2 last:border-0"
            >
              <dt className="min-w-0 text-sm">
                <span className="font-medium">{column.name}</span>
                <span className="block text-muted-foreground">{column.description}</span>
              </dt>
              <dd className="max-w-[45%] shrink-0 text-right text-sm break-words tabular-nums">
                <Value column={column.name} value={row[column.name]} />
              </dd>
            </div>
          ))}
        </dl>
      ))}
    </section>
  )
}

function Value({ column, value }: { column: string; value: string }) {
  if (!value) return <span className="text-muted-foreground">None</span>
  if (column === 'slots') return <Steps slots={value.split('|')} />
  if (column === 'url' && value.startsWith('https://')) {
    return (
      <a
        href={value}
        target="_blank"
        rel="noreferrer"
        className="text-primary underline underline-offset-4"
      >
        Open
      </a>
    )
  }
  return value
}

/** The week's steps as small bars, from the lowest reading to the highest. */
function Steps({ slots }: { slots: string[] }) {
  const values = slots.map((slot) => (slot === '' ? null : Number(slot)))
  const known = values.filter((value) => value !== null)
  const low = Math.min(...known)
  const span = Math.max(...known) - low
  return (
    <svg
      role="img"
      aria-label={`${known.length} of ${slots.length} steps measured`}
      viewBox={`0 0 ${slots.length * 3} 32`}
      className="h-8 w-30 text-(--team)"
    >
      {values.map((value, index) => {
        if (value === null) return null
        const height = span === 0 ? 2 : 2 + (30 * (value - low)) / span
        return (
          <rect
            // biome-ignore lint/suspicious/noArrayIndexKey: a step is its place in the week
            key={index}
            x={index * 3}
            y={32 - height}
            width="2"
            height={height}
            fill="currentColor"
          />
        )
      })}
    </svg>
  )
}

const number = (text: string) => (text ? Number(text) : -1)

/** A place can have both a stream and a rain gauge under one ID. */
const keyOf = (site: DataRow | Site) => `${site.source} ${site.source_id} ${site.site_type}`

/** Each site in the file once, for the map. The file has no IDs of its own for them. */
function sitesIn(rows: DataRow[]): SiteFeature[] {
  const unique = new Map(rows.map((row) => [keyOf(row), row]))
  return [...unique.values()].map((row, index) => ({
    type: 'Feature',
    id: index + 1,
    geometry: { type: 'Point', coordinates: [Number(row.lon), Number(row.lat)] },
    properties: siteOf(row, index + 1),
  }))
}

function siteOf(row: DataRow, id: number) {
  return {
    id,
    source: row.source as SourceName,
    source_id: row.source_id,
    site_type: row.site_type as SiteType,
    name: readableName(row.name),
    unit: row.unit ?? '',
    url: row.url,
    is_active: true,
    latest_value: null,
    latest_at: null,
  }
}
