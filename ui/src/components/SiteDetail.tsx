import { useQuery } from '@tanstack/react-query'
import { getObservations, getScores, type Site } from '@/api/client'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { formatTime, SITE_TYPES, SOURCE_LABELS } from '@/sites'

const DAY_MS = 24 * 60 * 60 * 1000
const ROWS = 12

export function SiteDetail({ site }: { site: Site }) {
  const type = SITE_TYPES[site.site_type]
  const observations = useQuery({
    queryKey: ['observations', site.id],
    queryFn: () => getObservations(site.id, new Date(Date.now() - type.historyDays * DAY_MS)),
  })
  const game = useQuery({ queryKey: ['scores'], queryFn: getScores, refetchInterval: 10 * 60_000 })
  const score = game.data?.scores.find((other) => other.site_id === site.id)
  const readings = observations.data ?? []
  const rainTotal = readings.reduce((sum, reading) => sum + reading.value, 0)
  const isRain = site.site_type === 'rain_gauge'

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant="outline">{SOURCE_LABELS[site.source]}</Badge>
        <a
          href={site.url}
          target="_blank"
          rel="noreferrer"
          className="text-primary underline underline-offset-4"
        >
          {site.source_id}
        </a>
      </div>

      {site.latest_value === null || site.latest_at === null ? (
        <p className="text-sm text-muted-foreground">No readings yet</p>
      ) : (
        (!isRain || observations.isSuccess) && (
          <div>
            <p className="font-heading text-3xl font-semibold tabular-nums">
              {(isRain ? rainTotal : site.latest_value).toFixed(2)} {site.unit}
            </p>
            <p className="text-sm text-muted-foreground">
              {isRain
                ? 'Rain in the last 7 days'
                : `${type.measures}, ${formatTime(site.latest_at)}`}
            </p>
          </div>
        )
      )}

      {game.data && (
        <div>
          <p className="font-heading text-3xl font-semibold tabular-nums">
            {score ? `${score.points.toFixed(2)} points` : 'No points'}
          </p>
          <p className="text-sm text-muted-foreground">
            {score ? 'In' : 'No readings in'} the game that started {formatTime(game.data.start)}
          </p>
        </div>
      )}

      {observations.isPending && <Skeleton aria-label="Loading readings" className="h-64" />}
      {observations.isError && (
        <Alert variant="destructive">
          <AlertDescription>Could not load the readings.</AlertDescription>
        </Alert>
      )}
      {readings.length > 0 && (
        <Table>
          <TableCaption>Newest readings, Mountain Time</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Time</TableHead>
              <TableHead className="text-right">
                {type.measures} ({site.unit})
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {readings.slice(0, ROWS).map((reading) => (
              <TableRow key={reading.observed_at}>
                <TableCell>{formatTime(reading.observed_at)}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {reading.qualifier === 'trace' ? 'trace' : reading.value.toFixed(2)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}
