import { ChevronDownIcon } from 'lucide-react'
import type { BetOffer } from '@/api/client'
import type { PoolSite } from '@/components/replay/PickTable'
import { SiteIcon } from '@/components/SiteIcon'
import { SiteOutlook } from '@/components/SiteOutlook'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { gameStart } from '@/sites'

/** Over (true) or under (false) by site. */
export type Bets = Map<number, boolean>

type Props = {
  offers: BetOffer[]
  pool: PoolSite[]
  week: string
  bets: Bets
  maxBets: number
  betPoints: number
  onChange: (bets: Bets) => void
}

export function BetPicker({ offers, pool, week, bets, maxBets, betPoints, onChange }: Props) {
  const sites = new Map(pool.map((entry) => [entry.site.id, entry]))

  function choose(siteId: number, side: string | undefined) {
    const next = new Map(bets)
    if (side) next.set(siteId, side === 'over')
    else next.delete(siteId)
    onChange(next)
  }

  if (offers.length === 0) {
    return <p className="text-sm text-muted-foreground">No bets this week.</p>
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="max-w-prose text-muted-foreground">
        Will each site beat its number this week? Call up to {maxBets}. A right call earns{' '}
        {betPoints} points, and a wrong one costs nothing.
      </p>
      <ul className="divide-y">
        {offers.map(({ site_id, line }) => {
          const entry = sites.get(site_id)
          if (!entry) return null
          const { site, outlook } = entry
          const side = bets.get(site_id)
          return (
            <li key={site_id}>
              <Collapsible className="flex flex-col gap-2 py-3">
                <div className="flex flex-wrap items-center justify-end gap-3">
                  <CollapsibleTrigger className="group/bet flex min-w-48 flex-1 items-center gap-3 text-left">
                    <SiteIcon type={site.site_type} />
                    <span className="min-w-0">
                      <span className="line-clamp-2 font-medium">{site.name}</span>
                      <span className="flex items-center gap-1 text-sm text-muted-foreground">
                        See its recent weeks
                        <ChevronDownIcon
                          aria-hidden="true"
                          className="size-4 group-data-panel-open/bet:rotate-180"
                        />
                      </span>
                    </span>
                  </CollapsibleTrigger>
                  <p className="text-right">
                    <span className="block font-heading text-xl leading-none font-semibold tabular-nums">
                      {line.toFixed(1)}
                    </span>
                    <span className="text-xs text-muted-foreground">points</span>
                  </p>
                  <ToggleGroup
                    aria-label={`Bet on ${site.name}`}
                    variant="outline"
                    spacing={0}
                    disabled={side === undefined && bets.size >= maxBets}
                    value={side === undefined ? [] : [side ? 'over' : 'under']}
                    onValueChange={([value]) => choose(site_id, value)}
                  >
                    {['over', 'under'].map((value) => (
                      <ToggleGroupItem
                        key={value}
                        value={value}
                        className="capitalize aria-pressed:bg-(--team) aria-pressed:text-white"
                      >
                        {value}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </div>
                <CollapsibleContent>
                  <SiteOutlook
                    type={site.site_type}
                    outlook={outlook}
                    forecastStart={gameStart(week)}
                  />
                </CollapsibleContent>
              </Collapsible>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
