import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { getHuntSite, type HuntSite, type Site } from '@/api/client'
import { SiteIcon } from '@/components/SiteIcon'
import { Skeleton } from '@/components/ui/skeleton'
import { WellHistory } from '@/components/WellHistory'
import { WellCutaway } from '@/components/well/WellCutaway'
import { formatWeek, SITE_TYPES, SOURCE_LABELS } from '@/sites'

type Props = {
  site: Site
  /** The week the clue asks about. */
  week: string | null
  /** What to do with the site. Goes above the long record, to be in reach on a phone. */
  children?: ReactNode
  /** Shows the inside of a well, once its clue is settled. */
  reveal?: boolean
}

/** What a player can look up about a site while working on a clue. */
export function SiteFacts({ site, week, children, reveal = false }: Props) {
  const facts = useQuery({
    queryKey: ['hunt-site', site.id],
    queryFn: () => getHuntSite(site.id),
    staleTime: Number.POSITIVE_INFINITY,
  })
  const isWell = site.site_type === 'groundwater_well'
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <SiteIcon type={site.site_type} />
        <div className="min-w-0">
          <h3 className="font-heading text-lg leading-tight font-semibold">{site.name}</h3>
          <a
            href={site.url}
            target="_blank"
            rel="noreferrer"
            className="text-sm text-primary underline underline-offset-4"
          >
            {SOURCE_LABELS[site.source]} {site.source_id.replace(/^USGS-/, '')}
          </a>
        </div>
      </div>
      {facts.isPending && <Skeleton aria-label="Looking it up" className="h-24" />}
      {facts.isError && (
        <p className="text-sm text-muted-foreground">Could not look this site up.</p>
      )}
      {facts.isSuccess &&
        (isWell ? (
          <Record record={facts.data.record} />
        ) : (
          <Weeks site={site} weeks={facts.data.weeks} asked={week} />
        ))}
      {children}
      {isWell && reveal && <WellCutaway site={site} />}
      {isWell && <WellHistory siteId={site.id} />}
    </div>
  )
}

function Record({ record }: { record: HuntSite['record'] }) {
  if (!record) {
    return <p className="text-sm text-muted-foreground">It has no hand measurements.</p>
  }
  const drop = record.last_depth - record.first_depth
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      <dt className="text-muted-foreground">Measured</dt>
      <dd>
        {formatWeek(record.first_measured)} to {formatWeek(record.last_measured)}
      </dd>
      <dt className="text-muted-foreground">Water now</dt>
      <dd>{record.last_depth.toFixed(1)} ft down</dd>
      <dt className="text-muted-foreground">Since the start</dt>
      <dd>
        {drop > 0 ? 'Dropped' : 'Rose'} {Math.abs(drop).toFixed(1)} ft
      </dd>
    </dl>
  )
}

type WeeksProps = { site: Site; weeks: HuntSite['weeks']; asked: string | null }

/** How much the site moved each week, with the one the clue asks about picked out. */
function Weeks({ site, weeks, asked }: WeeksProps) {
  const isRain = site.site_type === 'rain_gauge'
  const unit = isRain ? 'in of rain' : 'ft rise'
  if (weeks.length === 0) {
    return <p className="text-sm text-muted-foreground">It has no readings from the summer.</p>
  }
  const best = weeks.reduce((most, week) => (week.change > most.change ? week : most))
  const told = asked ? weeks.find((week) => week.week === asked) : best
  const top = Math.max(best.change, 0.01)
  return (
    <figure className="flex flex-col gap-2">
      <figcaption>
        <p className="font-heading text-2xl font-semibold tabular-nums">
          {told ? `${told.change.toFixed(2)} ${unit}` : 'No readings'}
        </p>
        <p className="text-sm text-muted-foreground">
          {asked
            ? `Week of ${formatWeek(asked)}`
            : `Its biggest week of the summer, ${formatWeek(best.week)}`}
        </p>
      </figcaption>
      <ol
        aria-label={`${isRain ? 'Rain' : 'Rise'} by week`}
        className="flex h-20 items-end gap-0.5"
      >
        {weeks.map(({ week, change }) => {
          const label = `Week of ${formatWeek(week)}: ${change.toFixed(2)} ${unit}`
          return (
            <li
              key={week}
              title={label}
              className={`flex h-full min-w-0 flex-1 items-end ${week === told?.week ? '' : 'opacity-40 hover:opacity-100'}`}
            >
              <span className="sr-only">{label}</span>
              <span
                aria-hidden="true"
                className="min-h-px w-full rounded-t-sm"
                style={{
                  height: `${(change / top) * 100}%`,
                  background: `var(--${SITE_TYPES[site.site_type].color})`,
                }}
              />
            </li>
          )
        })}
      </ol>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{formatWeek(weeks[0].week)}</span>
        <span>{formatWeek(weeks[weeks.length - 1].week)}</span>
      </div>
    </figure>
  )
}
