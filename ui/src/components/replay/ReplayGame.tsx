import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRightIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import {
  getReplay,
  getReplayOptions,
  getReplayPool,
  playTurn,
  type Replay,
  type ReplayOptions,
  type Site,
} from '@/api/client'
import { useAppShell } from '@/components/app-shell'
import { BetPicker, type Bets } from '@/components/replay/BetPicker'
import { joinPool, PickTable, type PoolSite } from '@/components/replay/PickTable'
import { BetBadge, WeekWatch } from '@/components/replay/WeekWatch'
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
import { ALL_TYPES, addWeeks, formatDay, SITE_TYPES } from '@/sites'

export function ReplayGame({ sites }: { sites: Map<number, Site> }) {
  const id = Number(useParams().id)
  const replay = useQuery({ queryKey: ['replay', id], queryFn: () => getReplay(id) })
  const options = useQuery({ queryKey: ['replay-options'], queryFn: getReplayOptions })
  // The turn being watched. A week just played is watched before its result shows.
  const [watching, setWatching] = useState<number | null>(useLocation().state?.watch ? 1 : null)
  const { content } = useAppShell()
  // Each view starts at its top, not at the button that was just pressed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the view changes
  useEffect(() => {
    content?.scrollTo(0, 0)
  }, [content, watching])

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
      {options.isError && (
        <Alert variant="destructive">
          <AlertDescription>Could not load the rules.</AlertDescription>
        </Alert>
      )}
      {replay.isSuccess &&
        options.isSuccess &&
        (watching ? (
          <WeekWatch
            key={watching}
            replay={replay.data}
            turn={watching}
            sites={sites}
            betPoints={options.data.bet_points}
            onDone={() => setWatching(null)}
          />
        ) : (
          <Board
            key={replay.data.turn}
            replay={replay.data}
            options={options.data}
            sites={sites}
            onWatch={setWatching}
          />
        ))}
    </div>
  )
}

type BoardProps = {
  replay: Replay
  options: ReplayOptions
  sites: Map<number, Site>
  onWatch: (turn: number) => void
}

/** The last week's result, and the choices for the next one. */
function Board({ replay, options, sites, onWatch }: BoardProps) {
  const queryClient = useQueryClient()
  const maxTrades = options.max_trades
  // Site to drop, and the one to add in its place.
  const [trades, setTrades] = useState<Map<number, number>>(new Map())
  const [dropping, setDropping] = useState<number | null>(null)
  const [bets, setBets] = useState<Bets>(new Map())
  const finished = replay.turn === replay.turns
  const choices = useQuery({
    queryKey: ['replay-pool', replay.id, replay.turn],
    queryFn: () => getReplayPool(replay.id),
    enabled: !finished,
  })
  const pool = joinPool(choices.data?.sites ?? [], sites)
  const nextWeek = addWeeks(replay.first_week, replay.turn)
  const play = useMutation({
    mutationFn: () =>
      playTurn(
        replay.id,
        replay.turn + 1,
        [...trades].map(([drop, add]) => ({ drop, add })),
        [...bets].map(([site_id, over]) => ({ site_id, over })),
      ),
    onSuccess: (next) => {
      queryClient.setQueryData(['replay', replay.id], next)
      queryClient.invalidateQueries({ queryKey: ['replays'] })
      onWatch(next.turn)
    },
  })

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
        {latest.bets.length > 0 && (
          <ul className="mt-3 divide-y border-y">
            {latest.bets.map((bet) => (
              <li key={bet.site_id} className="flex items-center gap-2 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{sites.get(bet.site_id)?.name}</span>
                <span className="text-muted-foreground tabular-nums">
                  {bet.over ? 'Over' : 'Under'} {bet.line.toFixed(1)}, earned{' '}
                  {bet.points.toFixed(1)}
                </span>
                <BetBadge status={bet.won ? 'Won' : 'Lost'} />
              </li>
            ))}
          </ul>
        )}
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

      {!finished && (
        <section className="flex flex-col gap-2">
          <h3 className="font-heading text-lg font-semibold">Bets for week {replay.turn + 1}</h3>
          {choices.isPending && <Skeleton aria-label="Loading bets" className="h-40" />}
          {choices.isError && (
            <Alert variant="destructive">
              <AlertDescription>Could not load the bets.</AlertDescription>
            </Alert>
          )}
          {choices.isSuccess && (
            <BetPicker
              offers={choices.data.bets}
              pool={pool}
              week={nextWeek}
              bets={bets}
              maxBets={options.max_bets}
              betPoints={options.bet_points}
              onChange={setBets}
            />
          )}
        </section>
      )}

      {play.isError && (
        <Alert variant="destructive">
          <AlertDescription>{play.error.message}</AlertDescription>
        </Alert>
      )}
      {!finished && (
        <div className="sticky bottom-0 flex items-center gap-2 border-t bg-background py-3">
          <p className="mr-auto text-sm text-muted-foreground">
            {trades.size} of {maxTrades} trades, {bets.size} of {options.max_bets} bets
          </p>
          <Button onClick={() => play.mutate()} disabled={play.isPending}>
            {trades.size ? 'Trade and play' : 'Play'} week {replay.turn + 1}
          </Button>
        </div>
      )}

      <History replay={replay} onWatch={onWatch} />

      <Sheet open={dropping !== null} onOpenChange={(open) => !open && setDropping(null)}>
        <SheetContent className="overflow-y-auto data-[side=right]:sm:max-w-lg">
          {dropping !== null && (
            <TradePicker
              site={sites.get(dropping)}
              pool={pool}
              week={nextWeek}
              status={choices.status}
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
  site: Site | undefined
  pool: PoolSite[]
  week: string
  status: 'pending' | 'error' | 'success'
  unavailable: Set<number>
  onPick: (siteId: number) => void
}

function TradePicker({ site, pool, week, status, unavailable, onPick }: TradePickerProps) {
  const choices = pool.filter(
    (other) => other.site.site_type === site?.site_type && !unavailable.has(other.site.id),
  )

  return (
    <>
      <SheetHeader>
        <SheetTitle>Trade {site?.name}</SheetTitle>
        <SheetDescription>For a site of the same type.</SheetDescription>
      </SheetHeader>
      <div className="px-4 pb-4">
        {status === 'pending' && <Skeleton aria-label="Loading sites" className="h-64" />}
        {status === 'error' && (
          <Alert variant="destructive">
            <AlertDescription>Could not load the sites.</AlertDescription>
          </Alert>
        )}
        {status === 'success' && (
          <PickTable pool={choices} week={week} picked={new Set()} full={false} onToggle={onPick} />
        )}
      </div>
    </>
  )
}

function History({ replay, onWatch }: { replay: Replay; onWatch: (turn: number) => void }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-heading text-lg font-semibold">Week by week</h3>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Week</TableHead>
            <TableHead className="text-right">Points</TableHead>
            <TableHead className="w-24">
              <span className="sr-only">Watch</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {replay.history.map((turn) => (
            <TableRow key={turn.turn}>
              <TableCell>
                {turn.turn}. {formatDay(turn.start)}
              </TableCell>
              <TableCell className="text-right tabular-nums">{turn.points.toFixed(2)}</TableCell>
              <TableCell className="text-right">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Watch week ${turn.turn}`}
                  onClick={() => onWatch(turn.turn)}
                >
                  Watch
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell>Total</TableCell>
            <TableCell className="text-right tabular-nums">{replay.points.toFixed(2)}</TableCell>
            <TableCell />
          </TableRow>
        </TableFooter>
      </Table>
    </section>
  )
}
