import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { type ReactNode, useEffect, useState } from 'react'
import type { Site, SiteType } from '@/api/client'
import { findSites, recordId, siteSearchPath } from '@/api/records'
import { RequestLine } from '@/components/data/RequestLine'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { matchesSearch } from '@/sites'

const TYPING_MS = 250
// The state in quarters, which meet a little south of Albuquerque.
const AREAS: Record<string, string> = {
  Northwest: '-109.1,34.6,-106.2,37.1',
  Northeast: '-106.2,34.6,-103,37.1',
  Southwest: '-109.1,31.3,-106.2,34.6',
  Southeast: '-106.2,31.3,-103,34.6',
}
const YEARS = ['2010', '2015', '2020']

/** Finds sites by asking the catalog, which also knows their towns, rivers and owners. */
export function useSiteSearch(type: SiteType | undefined) {
  const [text, setText] = useState('')
  const [area, setArea] = useState('')
  const [by, setBy] = useState('')
  const [settled, setSettled] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), TYPING_MS)
    return () => clearTimeout(timer)
  }, [text])

  const isSearching = text.trim() !== '' || area !== '' || by !== ''
  const path = type && siteSearchPath({ type, text: settled, box: AREAS[area], by })
  const found = useQuery({
    queryKey: ['records', path],
    queryFn: async () => {
      const page = await findSites(path ?? '')
      return new Set(page.features.map(({ id }) => id))
    },
    enabled: path !== undefined && isSearching,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: false,
  })
  const matches = (site: Site) => {
    if (!isSearching) return true
    // Names can still be searched without the catalog.
    if (found.isError) return matchesSearch(site, text)
    return found.data?.has(recordId(site)) ?? true
  }
  const isStale = isSearching && (found.isFetching || text !== settled)
  return { text, setText, area, setArea, by, setBy, path, matches, isStale, isError: found.isError }
}

type Props = { search: ReturnType<typeof useSiteSearch>; children: ReactNode }

export function SiteFinder({ search, children }: Props) {
  const [showsQuery, setShowsQuery] = useState(false)
  return (
    <div className="flex flex-col gap-3">
      <Input
        type="search"
        aria-label="Search sites"
        placeholder="Search by name, river, town or ID"
        value={search.text}
        onChange={(event) => search.setText(event.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <NativeSelect
          aria-label="Part of the state"
          value={search.area}
          onChange={(event) => search.setArea(event.target.value)}
        >
          <NativeSelectOption value="">Whole state</NativeSelectOption>
          {Object.keys(AREAS).map((name) => (
            <NativeSelectOption key={name} value={name}>
              {name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label="Readings online since"
          value={search.by}
          onChange={(event) => search.setBy(event.target.value)}
        >
          <NativeSelectOption value="">Online any time</NativeSelectOption>
          {YEARS.map((year) => (
            <NativeSelectOption key={year} value={year}>
              Online by {year}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {children}
      </div>
      {search.by && (
        <p className="text-sm text-muted-foreground">
          Sites whose source doesn't say when its readings start are left out.
        </p>
      )}
      {search.isError && (
        <p role="status" className="text-sm">
          The catalog isn't answering, so this only looks at names and IDs.
        </p>
      )}
      <Label className="self-start">
        <Switch checked={showsQuery} onCheckedChange={setShowsQuery} />
        Show query
      </Label>
      {showsQuery && search.path && <RequestLine url={search.path} api="OGC Records" />}
    </div>
  )
}
