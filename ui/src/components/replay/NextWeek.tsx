import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { getReplayPool, playTurn, type Replay, type ReplayOptions, type Site } from '@/api/client'
import type { Bets } from '@/components/replay/BetPicker'
import { LineupBoard } from '@/components/replay/LineupBoard'
import { joinPool } from '@/components/replay/PickTable'
import { type PlanStep, PlanWeek } from '@/components/replay/PlanWeek'
import { SitePicker } from '@/components/replay/SitePicker'
import { Button } from '@/components/ui/button'
import { addWeeks } from '@/sites'

type Props = {
  replay: Replay
  options: ReplayOptions
  sites: Map<number, Site>
  onPlayed: (turn: number) => void
}

/** Trades and bets for the week after the last one played. */
export function NextWeek({ replay, options, sites, onPlayed }: Props) {
  const queryClient = useQueryClient()
  const [step, setStep] = useState<PlanStep>('Lineup')
  // Site to drop, and the one to add in its place.
  const [trades, setTrades] = useState<Map<number, number>>(new Map())
  const [dropping, setDropping] = useState<number | null>(null)
  const [bets, setBets] = useState<Bets>(new Map())
  const week = addWeeks(replay.first_week, replay.turn)
  const choices = useQuery({
    queryKey: ['replay-pool', replay.id, replay.turn],
    queryFn: () => getReplayPool(replay.id),
  })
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
      onPlayed(next.turn)
    },
  })

  const pool = joinPool(choices.data?.sites ?? [], sites)
  const outlooks = new Map(pool.map(({ site, outlook }) => [site.id, outlook]))
  const lineup = replay.history[replay.history.length - 1].sites.map(({ site_id }) => site_id)
  const taken = new Set([...lineup, ...trades.values()])
  const dropped = dropping === null ? undefined : sites.get(dropping)

  function undo(siteId: number) {
    const next = new Map(trades)
    next.delete(siteId)
    setTrades(next)
  }

  const slots = lineup.flatMap((siteId) => {
    const site = sites.get(siteId)
    if (!site) return []
    const added = sites.get(trades.get(siteId) ?? -1)
    return {
      site: added ?? site,
      outlook: outlooks.get((added ?? site).id),
      instead: added && site,
      action: added ? (
        <Button
          size="sm"
          variant="ghost"
          aria-label={`Keep ${site.name}`}
          onClick={() => undo(siteId)}
        >
          Undo
        </Button>
      ) : (
        <Button
          size="sm"
          variant="outline"
          aria-label={`Trade ${site.name}`}
          disabled={trades.size >= options.max_trades}
          onClick={() => setDropping(siteId)}
        >
          Trade
        </Button>
      ),
    }
  })

  return (
    <>
      <PlanWeek
        number={replay.turn + 1}
        weeks={replay.turns}
        week={week}
        options={options}
        choices={choices}
        pool={pool}
        step={step}
        onStep={setStep}
        bets={bets}
        onBets={setBets}
        ready={choices.isSuccess}
        play={play}
        summary={`${trades.size} of ${options.max_trades} trades made`}
        lineup={<LineupBoard size={options.lineup} slots={slots} />}
      />
      <SitePicker
        title={dropped ? `Trade ${dropped.name}` : null}
        description="Pick a site of the same kind to take its place."
        pool={pool.filter(
          ({ site }) => site.site_type === dropped?.site_type && !taken.has(site.id),
        )}
        status={choices.status}
        week={week}
        onToggle={(adding) => {
          if (dropping !== null) setTrades(new Map(trades).set(dropping, adding))
          setDropping(null)
        }}
        onClose={() => setDropping(null)}
      />
    </>
  )
}
