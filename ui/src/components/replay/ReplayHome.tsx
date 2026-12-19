import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { getReplayOptions, getReplays, type Site } from '@/api/client'
import { NewReplay } from '@/components/replay/NewReplay'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { formatDay } from '@/sites'

export function ReplayHome({ sites }: { sites: Map<number, Site> }) {
  const options = useQuery({
    queryKey: ['replay-options'],
    queryFn: getReplayOptions,
    // The first weeks load a minute or two after the API first starts.
    refetchInterval: (query) => (query.state.data?.starts.length ? false : 10_000),
  })
  const replays = useQuery({ queryKey: ['replays'], queryFn: getReplays })

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 p-4">
      <div className="flex flex-col gap-1">
        <h2 className="font-heading text-2xl font-semibold">Replay a past season</h2>
        <p className="text-muted-foreground">
          Pick 12 sites and score them week by week on what they really measured. Between weeks you
          can trade up to {options.data?.max_trades ?? 2} sites, or keep your lineup.
        </p>
      </div>

      {replays.isSuccess && replays.data.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-heading text-lg font-semibold">Your replays</h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Started at</TableHead>
                <TableHead>Progress</TableHead>
                <TableHead className="text-right">Points</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {replays.data.map((replay) => (
                <TableRow key={replay.id}>
                  <TableCell>
                    <Link
                      to={`/replay/${replay.id}`}
                      className="text-primary underline underline-offset-4"
                    >
                      {formatDay(replay.history[0].start)}
                    </Link>
                  </TableCell>
                  <TableCell>
                    {replay.turn === replay.turns
                      ? 'Finished'
                      : `Week ${replay.turn} of ${replay.turns}`}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {replay.points.toFixed(2)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h3 className="font-heading text-lg font-semibold">New replay</h3>
        {options.isPending && <Skeleton aria-label="Loading" className="h-64" />}
        {options.isError && (
          <Alert variant="destructive">
            <AlertDescription>Could not load the past weeks.</AlertDescription>
          </Alert>
        )}
        {options.isSuccess &&
          (options.data.starts.length > 0 ? (
            <NewReplay options={options.data} sites={sites} />
          ) : (
            <Alert>
              <AlertTitle>No past weeks yet</AlertTitle>
              <AlertDescription>They load after the first data pull finishes.</AlertDescription>
            </Alert>
          ))}
      </section>
    </div>
  )
}
