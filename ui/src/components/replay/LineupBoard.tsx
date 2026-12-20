import { ArrowRightIcon, PlusIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { LineupType, Outlook, Site } from '@/api/client'
import { SiteIcon } from '@/components/SiteIcon'
import { LINEUP_TYPES, SITE_TYPES } from '@/sites'

export type Slot = {
  site: Site
  outlook?: Outlook
  /** The site being traded away for this one. */
  instead?: Site
  action: ReactNode
}

type Props = {
  size: Record<LineupType, number>
  slots: Slot[]
  onAdd?: (type: LineupType) => void
}

/** The whole lineup at once, one place per site. Empty places open the list to pick from. */
export function LineupBoard({ size, slots, onAdd }: Props) {
  return (
    <div className="flex flex-col gap-6">
      {LINEUP_TYPES.map((type) => {
        const filled = slots.filter(({ site }) => site.site_type === type)
        const empty = Math.max(size[type] - filled.length, 0)
        return (
          <section key={type} className="flex flex-col gap-2">
            <h3 className="font-heading text-lg font-semibold">
              {SITE_TYPES[type].shortLabel}{' '}
              <span className="text-muted-foreground tabular-nums">
                {filled.length} of {size[type]}
              </span>
            </h3>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {filled.map((slot) => (
                <Filled key={slot.site.id} {...slot} />
              ))}
              {Array.from({ length: empty }, (_, index) => `${type}-${index}`).map((key) => (
                <li key={key}>
                  <button
                    type="button"
                    className="flex h-full min-h-20 w-full items-center gap-3 rounded-lg border-2 border-dashed p-3 text-left text-muted-foreground hover:border-(--team) hover:text-foreground"
                    onClick={() => onAdd?.(type)}
                  >
                    <PlusIcon aria-hidden="true" className="mx-1.5 size-5" />
                    Pick a {SITE_TYPES[type].one}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function Filled({ site, outlook, instead, action }: Slot) {
  const last = outlook?.weeks.at(-1)
  return (
    <li
      className={`flex min-h-20 min-w-0 items-center gap-3 rounded-lg border p-3 ${instead ? 'border-(--team)' : ''}`}
    >
      <SiteIcon type={site.site_type} />
      <div className="min-w-0 flex-1">
        {instead && (
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <span className="truncate line-through">{instead.name}</span>
            <ArrowRightIcon aria-label="traded for" className="size-3 shrink-0" />
          </p>
        )}
        <p className="line-clamp-2 text-sm leading-snug font-medium" title={site.name}>
          {site.name}
        </p>
        <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums">
          {last && <span>Last week {last.points.toFixed(1)}</span>}
          {outlook?.usual && <span>Usually {outlook.usual.points.toFixed(1)}</span>}
          {outlook?.forecast && <span>Forecast {outlook.forecast.points.toFixed(1)}</span>}
        </p>
      </div>
      {action}
    </li>
  )
}
