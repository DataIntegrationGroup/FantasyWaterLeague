import type { BetOffer } from '@/api/client'
import type { PoolSite } from '@/components/replay/PickTable'
import { SiteOutlook } from '@/components/SiteOutlook'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { gameStart, SITE_TYPES } from '@/sites'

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
      <p className="text-sm text-muted-foreground">
        Will the site earn more points than its line this week, or not? Pick up to {maxBets}. Each
        right call is worth {betPoints} points, and a wrong one costs nothing.
      </p>
      <ul className="divide-y">
        {offers.map(({ site_id, line }) => {
          const entry = sites.get(site_id)
          if (!entry) return null
          const { site, outlook } = entry
          const side = bets.get(site_id)
          return (
            <li key={site_id}>
              <Collapsible className="flex flex-col gap-2 py-2">
                <div className="flex items-center gap-2">
                  <CollapsibleTrigger className="min-w-0 flex-1 text-left">
                    <span className="block truncate">{site.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {SITE_TYPES[site.site_type].shortLabel} · line {line.toFixed(1)} points ·
                      details
                    </span>
                  </CollapsibleTrigger>
                  <ToggleGroup
                    aria-label={`Bet on ${site.name}`}
                    variant="outline"
                    size="sm"
                    spacing={0}
                    disabled={side === undefined && bets.size >= maxBets}
                    value={side === undefined ? [] : [side ? 'over' : 'under']}
                    onValueChange={([value]) => choose(site_id, value)}
                  >
                    {['over', 'under'].map((value) => (
                      <ToggleGroupItem
                        key={value}
                        value={value}
                        className="capitalize aria-pressed:bg-primary aria-pressed:text-primary-foreground"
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
