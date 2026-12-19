import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, Route, Routes, useSearchParams } from 'react-router'
import { getCollections, getItems, itemsUrl, type StacItem } from '@/api/stac'
import { DataFile } from '@/components/data/DataFile'
import { RequestLine } from '@/components/data/RequestLine'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { formatDay } from '@/sites'

/** Everything under /data: the league's STAC catalog. */
export function DataPages() {
  return (
    <Routes>
      <Route index element={<Catalog />} />
      <Route path=":collection/:id" element={<DataFile />} />
    </Routes>
  )
}

function Catalog() {
  const collections = useQuery({ queryKey: ['stac', 'collections'], queryFn: getCollections })
  const [params, setParams] = useSearchParams()
  const chosen =
    collections.data?.find(({ id }) => id === params.get('collection')) ?? collections.data?.[0]

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 p-4 sm:py-6">
      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-3xl font-semibold">Explore the data</h2>
        <p className="max-w-prose text-muted-foreground">
          Every week the league has played is a file you can look through here, or download for a
          spreadsheet, a map or a notebook.
        </p>
      </section>
      {collections.isPending && <Skeleton aria-label="Loading the catalog" className="h-64" />}
      {collections.isError && (
        <Problem onRetry={collections.refetch}>Could not reach the catalog.</Problem>
      )}
      {collections.isSuccess && !chosen && <p>The catalog is empty.</p>}
      {collections.isSuccess && chosen && (
        <section className="flex flex-col gap-5">
          <div className="flex flex-col gap-3">
            {collections.data.length > 1 ? (
              <ToggleGroup
                aria-label="Kind of data"
                variant="outline"
                value={[chosen.id]}
                onValueChange={([id]) => {
                  if (id) setParams({ collection: id }, { replace: true })
                }}
              >
                {collections.data.map(({ id, title }) => (
                  <ToggleGroupItem key={id} value={id}>
                    {title}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            ) : (
              <h3 className="font-heading text-xl font-semibold">{chosen.title}</h3>
            )}
            <p className="max-w-prose text-sm text-muted-foreground">{chosen.description}</p>
          </div>
          <Files key={chosen.id} collection={chosen.id} />
        </section>
      )}
    </div>
  )
}

function Files({ collection }: { collection: string }) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const backwards = from !== '' && to !== '' && from > to
  const url = itemsUrl(collection, from, to)
  const pages = useInfiniteQuery({
    queryKey: ['stac', 'items', url],
    queryFn: ({ pageParam }) => getItems(pageParam),
    initialPageParam: url,
    getNextPageParam: (page) => page.links.find(({ rel }) => rel === 'next')?.href,
    enabled: !backwards,
  })
  const items = pages.data?.pages.flatMap((page) => page.features) ?? []

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <DateField id="data-from" label="From" value={from} onChange={setFrom} />
        <DateField id="data-to" label="To" value={to} onChange={setTo} />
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
          <RequestLine url={url} />
          {pages.isPending && <Skeleton aria-label="Loading files" className="h-64" />}
          {pages.isError && (
            <Problem onRetry={pages.refetch}>Could not load the list of files.</Problem>
          )}
          {pages.isSuccess && items.length === 0 && (
            <p role="status">Nothing was played between those dates.</p>
          )}
          <ul className="flex flex-col">
            {items.map((item) => (
              <li key={item.id} className="border-b last:border-0">
                <FileLink item={item} />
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

function FileLink({ item }: { item: StacItem }) {
  const { title, start_datetime, end_datetime, 'table:row_count': rows } = item.properties
  return (
    <Link
      to={`/data/${item.collection}/${item.id}`}
      className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-3 hover:bg-muted"
    >
      <span className="min-w-0">
        <span className="block truncate font-medium">{title}</span>
        <span className="block text-sm text-muted-foreground">
          {formatDay(start_datetime)} to {formatDay(end_datetime)}
        </span>
      </span>
      <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
        {rows.toLocaleString()} rows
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
