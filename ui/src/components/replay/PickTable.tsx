import { useState } from 'react'
import type { Site, SiteScore } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { matchesSearch } from '@/sites'

const ROWS = 25

export type PoolSite = { site: Site; points: number }

/** Joins points to sites, best first. */
export function rankPool(scores: SiteScore[], sites: Map<number, Site>): PoolSite[] {
  return scores
    .flatMap(({ site_id, points }) => {
      const site = sites.get(site_id)
      return site ? [{ site, points }] : []
    })
    .sort((a, b) => b.points - a.points || a.site.name.localeCompare(b.site.name))
}

type Props = {
  pool: PoolSite[]
  picked: Set<number>
  /** No room for more; only picked sites can be changed. */
  full: boolean
  onToggle: (siteId: number) => void
}

export function PickTable({ pool, picked, full, onToggle }: Props) {
  const [search, setSearch] = useState('')
  const matches = pool.filter(({ site }) => matchesSearch(site, search))

  return (
    <div className="flex flex-col gap-3">
      <Input
        type="search"
        aria-label="Search sites"
        placeholder="Search by name or ID"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <Table className="table-fixed">
        <TableCaption>
          {matches.length === 0
            ? 'No sites match'
            : `Showing ${Math.min(ROWS, matches.length)} of ${matches.length}, best last week first`}
        </TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Site</TableHead>
            <TableHead className="w-24 text-right">Last week</TableHead>
            <TableHead className="w-24">
              <span className="sr-only">Pick</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {matches.slice(0, ROWS).map(({ site, points }) => {
            const isPicked = picked.has(site.id)
            return (
              <TableRow key={site.id} data-state={isPicked ? 'selected' : undefined}>
                <TableCell className="truncate" title={site.name}>
                  {site.name}
                </TableCell>
                <TableCell className="text-right tabular-nums">{points.toFixed(2)}</TableCell>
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
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
