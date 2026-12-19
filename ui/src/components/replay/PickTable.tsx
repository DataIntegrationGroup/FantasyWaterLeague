import { ChevronDownIcon } from 'lucide-react'
import { Fragment, useState } from 'react'
import type { Outlook, Site } from '@/api/client'
import { SiteOutlook } from '@/components/SiteOutlook'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { gameStart, matchesSearch } from '@/sites'

const ROWS = 25

export type PoolSite = { site: Site; outlook: Outlook }

/** Matches what is known about sites to the sites themselves. */
export function joinPool(outlooks: Outlook[], sites: Map<number, Site>): PoolSite[] {
  return outlooks.flatMap((outlook) => {
    const site = sites.get(outlook.site_id)
    return site ? [{ site, outlook }] : []
  })
}

const MEASURES = {
  forecast: { label: 'Forecast', points: (outlook: Outlook) => outlook.forecast?.points },
  usual: { label: 'Usual week', points: (outlook: Outlook) => outlook.usual?.points },
  last: { label: 'Last week', points: (outlook: Outlook) => outlook.weeks.at(-1)?.points },
}
type Measure = keyof typeof MEASURES

type Props = {
  pool: PoolSite[]
  /** The Monday of the week being picked for. */
  week: string
  picked: Set<number>
  /** No room for more; only picked sites can be changed. */
  full: boolean
  onToggle: (siteId: number) => void
}

export function PickTable({ pool, week, picked, full, onToggle }: Props) {
  const [search, setSearch] = useState('')
  const [measure, setMeasure] = useState<Measure>('usual')
  const [open, setOpen] = useState<number | null>(null)
  const { label, points } = MEASURES[measure]
  const matches = pool
    .filter(({ site }) => matchesSearch(site, search))
    .sort(
      (a, b) =>
        (points(b.outlook) ?? -1) - (points(a.outlook) ?? -1) ||
        a.site.name.localeCompare(b.site.name),
    )

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Input
          type="search"
          aria-label="Search sites"
          placeholder="Search by name or ID"
          className="min-w-48 flex-1"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <NativeSelect
          aria-label="Rank by"
          value={measure}
          onChange={(event) => setMeasure(event.target.value as Measure)}
        >
          {Object.entries(MEASURES).map(([key, { label }]) => (
            <NativeSelectOption key={key} value={key}>
              Rank by {label.toLowerCase()}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      <Table className="table-fixed">
        <TableCaption>
          {matches.length === 0
            ? 'No sites match'
            : `Showing ${Math.min(ROWS, matches.length)} of ${matches.length}, most points first`}
        </TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Site</TableHead>
            <TableHead className="w-22 text-right">{label}</TableHead>
            <TableHead className="w-20">
              <span className="sr-only">Pick</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {matches.slice(0, ROWS).map(({ site, outlook }) => {
            const isPicked = picked.has(site.id)
            const isOpen = open === site.id
            return (
              <Fragment key={site.id}>
                <TableRow data-state={isPicked ? 'selected' : undefined}>
                  <TableCell>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      title={site.name}
                      className="flex w-full items-center gap-1 text-left"
                      onClick={() => setOpen(isOpen ? null : site.id)}
                    >
                      <ChevronDownIcon
                        aria-hidden="true"
                        className={`size-4 shrink-0 text-muted-foreground ${isOpen ? '' : '-rotate-90'}`}
                      />
                      <span className="line-clamp-2 whitespace-normal">{site.name}</span>
                    </button>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {points(outlook)?.toFixed(1) ?? 'None'}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant={isPicked ? 'ghost' : 'outline'}
                      aria-label={`${isPicked ? 'Remove' : 'Pick'} ${site.name}`}
                      disabled={full && !isPicked}
                      onClick={() => onToggle(site.id)}
                    >
                      {isPicked ? 'Remove' : 'Pick'}
                    </Button>
                  </TableCell>
                </TableRow>
                {isOpen && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={3} className="whitespace-normal">
                      <SiteOutlook
                        type={site.site_type}
                        outlook={outlook}
                        forecastStart={gameStart(week)}
                      />
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
