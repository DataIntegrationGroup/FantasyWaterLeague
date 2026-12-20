import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, Route, Routes, useSearchParams } from 'react-router'
import {
  downloadsOf,
  FILES_PER_PAGE,
  type FileRecord,
  fileSearchPath,
  findFiles,
} from '@/api/records'
import { getItem, itemUrl } from '@/api/stac'
import { DataFile } from '@/components/data/DataFile'
import { Downloads } from '@/components/data/Downloads'
import { RequestLine } from '@/components/data/RequestLine'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { formatDay } from '@/sites'

/** Everything under /data: a search of the league's records, and the files they lead to. */
export function DataPages() {
  return (
    <Routes>
      <Route index element={<Catalog />} />
      <Route path=":collection/:id" element={<DataFile />} />
    </Routes>
  )
}

const KINDS = {
  games: {
    label: 'Games',
    about: 'One past week each: what every site measured, and the points it earned.',
    none: 'No games match.',
  },
  seasons: {
    label: 'Seasons',
    about: 'One finished season each: its lineups, points and bets, but not whose it was.',
    none: 'No finished seasons match. For now, new ones are added by hand.',
  },
  sites: {
    label: 'Sites',
    about:
      'One site each, with the readings the league has: recent ones, the past weeks it plays, and decades of hand measurements for wells.',
    none: 'No sites match.',
  },
  drought: {
    label: 'Drought',
    about:
      'One weekly map each from the U.S. Drought Monitor: its shapes, and the level it shows at every site.',
    none: 'No drought maps match.',
  },
  areas: {
    label: 'Basins and aquifers',
    about:
      "One river basin, groundwater basin or aquifer each, from the State Engineer's maps, with the sites inside it.",
    none: 'No basins or aquifers match.',
  },
}
type Kind = keyof typeof KINDS

const EXAMPLES: Record<Kind, string> = {
  games: 'July 6, or streamflow',
  seasons: 'July 6, or streamflow',
  sites: 'Pecos River, Taos or an ID',
  drought: 'July',
  areas: 'Rio Grande, or sandstone',
}

function Catalog() {
  const [params, setParams] = useSearchParams()
  const wanted = params.get('collection')
  const kind: Kind = wanted && wanted in KINDS ? (wanted as Kind) : 'games'

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 p-4 sm:py-6">
      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-3xl font-semibold">Explore the data</h2>
        <p className="max-w-prose text-muted-foreground">
          Every week the league has played, every site in it and every drought map is a file you can
          download for a spreadsheet, a map or a notebook.
        </p>
      </section>
      <section className="flex flex-col gap-5">
        <div className="flex flex-col gap-3">
          <ToggleGroup
            aria-label="Kind of data"
            variant="outline"
            className="flex-wrap"
            value={[kind]}
            onValueChange={([id]) => {
              if (id) setParams({ collection: id }, { replace: true })
            }}
          >
            {Object.entries(KINDS).map(([id, { label }]) => (
              <ToggleGroupItem key={id} value={id}>
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <p className="max-w-prose text-sm text-muted-foreground">{KINDS[kind].about}</p>
        </div>
        {kind === 'sites' && <AllSites />}
        <Files key={kind} kind={kind} />
      </section>
    </div>
  )
}

function Files({ kind }: { kind: Kind }) {
  const [text, setText] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const backwards = from !== '' && to !== '' && from > to
  const path = fileSearchPath(kind, text, from, to)
  const pages = useInfiniteQuery({
    queryKey: ['records', path],
    queryFn: ({ pageParam }) => findFiles(path, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, all) => {
      const seen = all.length * FILES_PER_PAGE
      return seen < last.numberMatched ? seen : undefined
    },
    enabled: !backwards,
    placeholderData: keepPreviousData,
  })
  const files = pages.data?.pages.flatMap((page) => page.features) ?? []

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-48 flex-1 flex-col gap-1.5">
          <Label htmlFor="data-search">Search</Label>
          <Input
            id="data-search"
            type="search"
            placeholder={EXAMPLES[kind]}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        {/* A basin has no dates. */}
        {kind !== 'areas' && (
          <>
            <DateField id="data-from" label="From" value={from} onChange={setFrom} />
            <DateField id="data-to" label="To" value={to} onChange={setTo} />
          </>
        )}
        {(from || to) && (
          <Button
            variant="ghost"
            onClick={() => {
              setFrom('')
              setTo('')
            }}
          >
            Any date
          </Button>
        )}
      </div>
      {backwards ? (
        <p role="status">The first date is after the second. Change one to see files.</p>
      ) : (
        <>
          <RequestLine url={path} api="OGC Records" />
          {pages.isPending && <Skeleton aria-label="Loading files" className="h-64" />}
          {pages.isError && (
            <Problem onRetry={pages.refetch}>Could not load the list of files.</Problem>
          )}
          {pages.isSuccess && files.length === 0 && <p role="status">{KINDS[kind].none}</p>}
          <ul className="flex flex-col">
            {files.map((file) => (
              <li key={file.id} className="border-b last:border-0">
                {kind === 'sites' ? (
                  <SiteFile file={file} />
                ) : kind === 'areas' ? (
                  <AreaLink area={file} />
                ) : (
                  <FileLink file={file} />
                )}
              </li>
            ))}
          </ul>
          {pages.hasNextPage && (
            <Button
              variant="outline"
              className="self-start"
              disabled={pages.isFetchingNextPage}
              onClick={() => pages.fetchNextPage()}
            >
              Show more
            </Button>
          )}
        </>
      )}
    </>
  )
}

/** The one file that lists every site, if it has been published. */
function AllSites() {
  const url = itemUrl('sites', 'all-sites')
  const item = useQuery({
    queryKey: ['stac', 'item', url],
    queryFn: () => getItem(url),
    retry: false,
  })
  if (!item.data) return null
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-lg border p-4">
      <p>
        <span className="font-medium">All sites in one file.</span>{' '}
        {item.data.properties['table:row_count'].toLocaleString()} places, with a link to each one's
        readings.
      </p>
      <Downloads
        name="all sites"
        files={Object.values(item.data.assets).map(({ href, title }) => ({ href, format: title }))}
      />
    </div>
  )
}

function SiteFile({ file }: { file: FileRecord }) {
  const files = downloadsOf(file)
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="truncate font-medium">{file.properties.title}</p>
        <p className="text-sm text-muted-foreground">{file.properties.description}</p>
      </div>
      <div className="shrink-0 text-sm">
        {files.length > 0 ? (
          <Downloads files={files} name={file.properties.title} />
        ) : (
          <span className="text-muted-foreground">No file yet</span>
        )}
      </div>
    </div>
  )
}

function AreaLink({ area }: { area: FileRecord }) {
  const sites = area.links.find(({ rel }) => rel === 'related')
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="font-medium">{area.properties.title}</p>
        <p className="text-sm text-muted-foreground">{area.properties.description}</p>
      </div>
      {sites && (
        <a
          href={sites.href}
          target="_blank"
          rel="noreferrer"
          aria-label={`Sites in ${area.properties.title}`}
          className="shrink-0 text-sm text-primary underline underline-offset-4"
        >
          Its sites
        </a>
      )}
    </div>
  )
}

function FileLink({ file }: { file: FileRecord }) {
  const [start, end] = file.time?.interval ?? []
  return (
    <Link
      to={`/data/${file.collection}/${file.id}`}
      className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-3 hover:bg-muted"
    >
      <span className="min-w-0">
        <span className="block truncate font-medium">{file.properties.title}</span>
        {start && end && (
          <span className="block text-sm text-muted-foreground">
            {formatDay(start)} to {formatDay(end)}
          </span>
        )}
      </span>
      <span className="shrink-0 text-sm text-muted-foreground">
        {file.properties.formats?.map(({ name }) => name).join(', ')}
      </span>
    </Link>
  )
}

type DateFieldProps = {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
}

function DateField({ id, label, value, onChange }: DateFieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="date"
        className="w-40"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  )
}

function Problem({ children, onRetry }: { children: string; onRetry: () => void }) {
  return (
    <Alert variant="destructive">
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        {children}
        <Button size="sm" variant="outline" onClick={() => onRetry()}>
          Try again
        </Button>
      </AlertDescription>
    </Alert>
  )
}
