import type { Outlook, SiteType } from '@/api/client'
import { Hydrograph } from '@/components/Hydrograph'
import { describeSwing, SITE_TYPES } from '@/sites'

type Props = {
  type: SiteType
  outlook: Outlook
  /** When the game the forecast is for starts. Leave out to skip its chart. */
  forecastStart?: string
}

/** What to go on when judging a site: its recent weeks, and the forecast. */
export function SiteOutlook({ type, outlook, forecastStart }: Props) {
  const { weeks, usual, forecast } = outlook
  const top = Math.max(1, ...weeks.map((week) => week.points), forecast?.points ?? 0)

  return (
    <div className="flex flex-col gap-3 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">Usual week</dt>
        <dd>
          {usual
            ? `${describeSwing(type, usual)}, ${usual.points.toFixed(1)} points`
            : 'No recent weeks'}
        </dd>
        <dt className="text-muted-foreground">Forecast</dt>
        <dd>
          {forecast
            ? `${describeSwing(type, forecast)}, ${forecast.points.toFixed(1)} points`
            : 'None for this site'}
        </dd>
      </dl>

      {weeks.length > 0 && (
        <figure className="flex flex-col gap-1">
          <figcaption className="text-xs text-muted-foreground">Points by week</figcaption>
          <ol className="flex items-end gap-0.5">
            {weeks.map((week) => (
              <Column
                key={week.week}
                label={shortDate(week.week)}
                points={week.points}
                top={top}
                style={{ background: `var(--${SITE_TYPES[type].color})` }}
              />
            ))}
            {forecast && (
              <Column
                label="Fcst"
                points={forecast.points}
                top={top}
                className="border border-dashed border-muted-foreground"
              />
            )}
          </ol>
        </figure>
      )}

      {forecast && forecastStart && (
        <div>
          <p className="text-xs text-muted-foreground">
            Forecast {SITE_TYPES[type].measures.toLowerCase()}
          </p>
          <Hydrograph type={type} start={forecastStart} forecast={forecast.slots} />
        </div>
      )}
      {forecast && (
        <p className="text-xs text-muted-foreground">
          {type === 'rain_gauge' ? (
            <>
              Forecast: NOAA GFS via{' '}
              <a className="underline" href="https://open-meteo.com/">
                Open-Meteo
              </a>
            </>
          ) : (
            'Forecast: National Weather Service'
          )}
        </p>
      )}
    </div>
  )
}

type ColumnProps = {
  label: string
  points: number
  top: number
  className?: string
  style?: React.CSSProperties
}

function Column({ label, points, top, className = '', style }: ColumnProps) {
  return (
    <li className="flex min-w-0 flex-1 flex-col items-center text-xs tabular-nums">
      <span>{points.toFixed(points < 10 ? 1 : 0)}</span>
      <span className="flex h-14 w-full items-end justify-center">
        <span
          className={`min-h-px w-full max-w-6 rounded-t-sm ${className}`}
          style={{ ...style, height: `${(points / top) * 100}%` }}
        />
      </span>
      <span className="text-muted-foreground">{label}</span>
    </li>
  )
}

/** 2026-07-06 as 7/6. */
function shortDate(date: string): string {
  const [, month, day] = date.split('-').map(Number)
  return `${month}/${day}`
}
