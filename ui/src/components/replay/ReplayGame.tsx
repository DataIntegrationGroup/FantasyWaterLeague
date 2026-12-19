import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRightIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import {
  getReplay,
  getReplayOptions,
  getReplayPool,
  playTurn,
  type Replay,
  type Site,
} from '@/api/client'
import { useAppShell } from '@/components/app-shell'
import { PickTable, rankPool } from '@/components/replay/PickTable'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ALL_TYPES, formatDay, SITE_TYPES } from '@/sites'

export function ReplayGame({ sites }: { sites: Map<number, Site> }) {
  const id = Number(useParams().id)
  const replay = useQuery({ queryKey: ['replay', id], queryFn: () => getReplay(id) })

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4">
      <Link to="/replay" className="w-fit text-sm text-primary underline underline-offset-4">
        All replays
      </Link>
      {replay.isPending && <Skeleton aria-label="Loading the replay" className="h-64" />}
      {replay.isError && (
        <Alert variant="destructive">
          <AlertDescription>Could not load this replay.</AlertDescription>
        </Alert>
      )}
      {/* Keyed by turn, so trades clear when a week is played. */}
      {replay.isSuccess && <Board key={replay.data.turn} replay={replay.data} sites={sites} />}
    </div>
  )
}

function Board({ replay, sites }: { replay: Replay; sites: Map<number, Site> }) {
  const queryClient = useQueryClient()
  const { content } = useAppShell()
  const options = useQuery({ queryKey: ['replay-options'], queryFn: getReplayOptions })
  const maxTrades = options.data?.max_trades ?? 0
  // Site to drop, and the one to add in its place.
  const [trades, setTrades] = useState<Map<number, number>>(new Map())
  const [dropping, setDropping] = useState<number | null>(null)
  const play = useMutation({
    mutationFn: () =>
      playTurn(
        replay.id,
        replay.turn + 1,
        [...trades].map(([drop, add]) => ({ drop, add })),
      ),
    onSuccess: (next) => {
      queryClient.setQueryData(['replay', replay.id], next)
      queryClient.invalidateQueries({ queryKey: ['replays'] })
    },
  })

  // Start at the score, not at the button that was just pressed.
  useEffect(() => {
    content?.scrollTo(0, 0)
  }, [content])

  const finished = replay.turn === replay.turns
  const latest = replay.history[replay.history.length - 1]
  const lineup = latest.sites
    .flatMap((score) => {
      const site = sites.get(score.site_id)
      return site ? [{ site, points: score.points }] : []
    })
    .sort(
      (a, b) =>
        ALL_TYPES.indexOf(a.site.site_type) - ALL_TYPES.indexOf(b.site.site_type) ||
        b.points - a.points,
    )

  function undo(siteId: number) {
    const next = new Map(trades)
    next.delete(siteId)
    setTrades(next)
  }

  return (
    <>
      <div>
        <h2 className="font-heading text-2xl font-semibold">
          {finished ? 'Final score' : `Week ${replay.turn} of ${replay.turns}`}
        </h2>
        <p className="font-heading text-4xl font-semibold tabular-nums">
          {replay.points.toFixed(2)} points
        </p>
        <p className="text-sm text-muted-foreground">
          {latest.points.toFixed(2)} from {formatDay(latest.start)} to {formatDay(latest.end)}
        </p>
      </div>

      <section className="flex flex-col gap-2">
        <h3 className="font-heading text-lg font-semibold">Lineup</h3>
        <Table className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead>Site</TableHead>
              <TableHead className="w-20 text-right">Points</TableHead>
              {!finished && (
                <TableHead className="w-24">
                  <span className="sr-only">Trade</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {lineup.map(({ site, points }) => {
              const added = sites.get(trades.get(site.id) ?? -1)
              return (
                <TableRow key={site.id}>
                  <TableCell>
                    <p className={`truncate ${added ? 'text-muted-foreground line-through' : ''}`}>
                      {site.name}
                    </p>
                    {added && (
                      <p className="flex items-center gap-1">
                        <ArrowRightIcon aria-label="Trade for" className="size-4 shrink-0" />
                        <span className="truncate">{added.name}</span>
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {SITE_TYPES[site.site_type].shortLabel}
                    </p>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{points.toFixed(2)}</TableCell>
                  {!finished && (
                    <TableCell className="text-right">
                      {added ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Keep ${site.name}`}
                          onClick={() => undo(site.id)}
                        >
                          Undo
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`Trade ${site.name}`}
                          disabled={trades.size >= maxTrades}
                          onClick={() => setDropping(site.id)}
                        >
                          Trade
                        </Button>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </section>

      {play.isError && (
        <Alert variant="destructive">
          <AlertDescription>{play.error.message}</AlertDescription>
        </Alert>
      )}
      {!finished && (
        <div className="sticky bottom-0 flex items-center gap-2 border-t bg-background py-3">
          <p className="mr-auto text-sm text-muted-foreground">
            {trades.size} of {maxTrades} trades
          </p>
          <Button onClick={() => play.mutate()} disabled={play.isPending}>
            {trades.size ? 'Trade and play' : 'Play'} week {replay.turn + 1}
          </Button>
        </div>
      )}

      <History replay={replay} />

      <Sheet open={dropping !== null} onOpenChange={(open) => !open && setDropping(null)}>
        <SheetContent className="overflow-y-auto data-[side=right]:sm:max-w-lg">
          {dropping !== null && (
            <TradePicker
              replay={replay}
              sites={sites}
              dropping={dropping}
              unavailable={
                new Set([...latest.sites.map((site) => site.site_id), ...trades.values()])
              }
              onPick={(adding) => {
                setTrades(new Map(trades).set(dropping, adding))
                setDropping(null)
              }}
            />
          )}
        </SheetContent>
      </Sheet>
    </>
  )
}

type TradePickerProps = {
  replay: Replay
  sites: Map<number, Site>
  dropping: number
  unavailable: Set<number>
  onPick: (siteId: number) => void
}

function TradePicker({ replay, sites, dropping, unavailable, onPick }: TradePickerProps) {
  const site = sites.get(dropping)
  const scores = useQuery({
    queryKey: ['replay-pool', replay.id, replay.turn],
    queryFn: () => getReplayPool(replay.id),
  })
  const pool = rankPool(scores.data ?? [], sites).filter(
    (other) => other.site.site_type === site?.site_type && !unavailable.has(other.site.id),
  )

  return (
    <>
      <SheetHeader>
        <SheetTitle>Trade {site?.name}</SheetTitle>
        <SheetDescription>For a site of the same type.</SheetDescription>
      </SheetHeader>
      <div className="px-4 pb-4">
        {scores.isPending && <Skeleton aria-label="Loading sites" className="h-64" />}
        {scores.isError && (
          <Alert variant="destructive">
            <AlertDescription>Could not load the sites.</AlertDescription>
          </Alert>
        )}
        {scores.isSuccess && (
          <PickTable pool={pool} picked={new Set()} full={false} onToggle={onPick} />
        )}
      </div>
    </>
  )
}

function History({ replay }: { replay: Replay }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-heading text-lg font-semibold">Week by week</h3>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Week</TableHead>
            <TableHead className="text-right">Points</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {replay.history.map((turn) => (
            <TableRow key={turn.turn}>
              <TableCell>
                {turn.turn}. {formatDay(turn.start)}
              </TableCell>
              <TableCell className="text-right tabular-nums">{turn.points.toFixed(2)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell>Total</TableCell>
            <TableCell className="text-right tabular-nums">{replay.points.toFixed(2)}</TableCell>
          </TableRow>
        </TableFooter>
      </Table>
    </section>
  )
}
