import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ShuffleIcon, XIcon } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import {
  getReplayOptions,
  getStartingPool,
  type LineupType,
  type ReplayOptions,
  type Site,
  startReplay,
} from '@/api/client'
import type { Bets } from '@/components/replay/BetPicker'
import { LineupBoard } from '@/components/replay/LineupBoard'
import { joinPool, type PoolSite } from '@/components/replay/PickTable'
import { type PlanStep, PlanWeek } from '@/components/replay/PlanWeek'
import { SitePicker } from '@/components/replay/SitePicker'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { formatWeek, LINEUP_TYPES, SITE_TYPES } from '@/sites'

export function NewReplay({ sites }: { sites: Map<number, Site> }) {
  const options = useQuery({
    queryKey: ['replay-options'],
    queryFn: getReplayOptions,
    // The first weeks load a minute or two after the API first starts.
    refetchInterval: (query) => (query.state.data?.starts.length ? false : 10_000),
  })
  if (options.isPending) return <Skeleton aria-label="Loading" className="h-64" />
  if (options.isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription>Could not load the past weeks.</AlertDescription>
      </Alert>
    )
  }
  if (options.data.starts.length === 0) {
    return (
      <Alert>
        <AlertTitle>No past weeks yet</AlertTitle>
        <AlertDescription>They load after the first data pull finishes.</AlertDescription>
      </Alert>
    )
  }
  return <FirstWeek options={options.data} sites={sites} />
}

function FirstWeek({ options, sites }: { options: ReplayOptions; sites: Map<number, Site> }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [start, setStart] = useState(options.starts[0])
  const [step, setStep] = useState<PlanStep>('Lineup')
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [bets, setBets] = useState<Bets>(new Map())
  const [picking, setPicking] = useState<LineupType | null>(null)
  const choices = useQuery({
    queryKey: ['replay-pool', start.week],
    queryFn: () => getStartingPool(start.week),
  })
  const play = useMutation({
    mutationFn: () =>
      startReplay(
        start.week,
        [...picked],
        [...bets].map(([site_id, over]) => ({ site_id, over })),
      ),
    onSuccess: (replay) => {
      queryClient.setQueryData(['replay', replay.id], replay)
      queryClient.invalidateQueries({ queryKey: ['replays'] })
      navigate(`/replay/${replay.id}`, { state: { watch: true } })
    },
  })

  const pool = joinPool(choices.data?.sites ?? [], sites)
  const ofType = (type: LineupType) => pool.filter(({ site }) => site.site_type === type)
  const countOf = (type: LineupType, from = picked) =>
    ofType(type).filter(({ site }) => from.has(site.id)).length
  const size = LINEUP_TYPES.reduce((sum, type) => sum + options.lineup[type], 0)

  function toggle(siteId: number) {
    const next = new Set(picked)
    if (!next.delete(siteId)) next.add(siteId)
    setPicked(next)
    // The last place of this kind is filled, so go back to the lineup.
    if (picking && next.has(siteId) && countOf(picking, next) >= options.lineup[picking]) {
      setPicking(null)
    }
  }

  function fillAtRandom() {
    const next = new Set(picked)
    for (const type of LINEUP_TYPES) {
      const open = ofType(type).filter(({ site }) => !picked.has(site.id))
      for (const { site } of shuffle(open).slice(0, options.lineup[type] - countOf(type))) {
        next.add(site.id)
      }
    }
    setPicked(next)
  }

  return (
    <>
      <PlanWeek
        number={1}
        weeks={start.turns}
        week={start.week}
        options={options}
        choices={choices}
        pool={pool}
        step={step}
        onStep={setStep}
        bets={bets}
        onBets={setBets}
        ready={picked.size === size}
        play={play}
        summary={`${picked.size} of ${size} picked`}
        extra={
          picked.size < size && (
            <Button
              variant="outline"
              size="lg"
              onClick={fillAtRandom}
              disabled={!choices.isSuccess}
            >
              <ShuffleIcon />
              Fill at random
            </Button>
          )
        }
        lineup={
          <div className="flex flex-col gap-6">
            <Field className="max-w-sm">
              <FieldLabel htmlFor="first-week">Season starts</FieldLabel>
              <NativeSelect
                id="first-week"
                value={start.week}
                onChange={(event) => {
                  const chosen = options.starts.find(({ week }) => week === event.target.value)
                  if (chosen) setStart(chosen)
                  setPicked(new Set())
                  setBets(new Map())
                }}
              >
                {options.starts.map(({ week, turns }) => (
                  <NativeSelectOption key={week} value={week}>
                    {formatWeek(week)} ({turns} {turns === 1 ? 'week' : 'weeks'} to play)
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <LineupBoard
              size={options.lineup}
              onAdd={setPicking}
              slots={pool
                .filter(({ site }) => picked.has(site.id))
                .map(({ site, outlook }) => ({
                  site,
                  outlook,
                  action: (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Remove ${site.name}`}
                      onClick={() => toggle(site.id)}
                    >
                      <XIcon />
                    </Button>
                  ),
                }))}
            />
          </div>
        }
      />
      <SitePicker
        title={picking && `Pick ${SITE_TYPES[picking].label.toLowerCase()}`}
        description={
          picking &&
          `${countOf(picking)} of ${options.lineup[picking]} picked. Open a site to see its recent weeks.`
        }
        pool={picking ? ofType(picking) : []}
        status={choices.status}
        week={start.week}
        picked={picked}
        full={picking !== null && countOf(picking) >= options.lineup[picking]}
        onToggle={toggle}
        onClose={() => setPicking(null)}
      />
    </>
  )
}

function shuffle(sites: PoolSite[]): PoolSite[] {
  return sites
    .map((site) => ({ site, order: Math.random() }))
    .sort((a, b) => a.order - b.order)
    .map(({ site }) => site)
}
