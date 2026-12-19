import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import {
  getStartingPool,
  type ReplayOptions,
  type Site,
  type SiteType,
  startReplay,
} from '@/api/client'
import { BetPicker, type Bets } from '@/components/replay/BetPicker'
import { joinPool, PickTable, type PoolSite } from '@/components/replay/PickTable'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ALL_TYPES, formatWeek, SITE_TYPES } from '@/sites'

type Props = { options: ReplayOptions; sites: Map<number, Site> }

export function NewReplay({ options, sites }: Props) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [week, setWeek] = useState(options.starts[0].week)
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [bets, setBets] = useState<Bets>(new Map())
  const choices = useQuery({
    queryKey: ['replay-pool', week],
    queryFn: () => getStartingPool(week),
  })
  const start = useMutation({
    mutationFn: () =>
      startReplay(
        week,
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
  const ofType = (type: SiteType) => pool.filter(({ site }) => site.site_type === type)
  const countOf = (type: SiteType) => ofType(type).filter(({ site }) => picked.has(site.id)).length
  const size = ALL_TYPES.reduce((sum, type) => sum + options.lineup[type], 0)

  function toggle(siteId: number) {
    const next = new Set(picked)
    if (!next.delete(siteId)) next.add(siteId)
    setPicked(next)
  }

  function fillAtRandom() {
    const next = new Set(picked)
    for (const type of ALL_TYPES) {
      const open = ofType(type).filter(({ site }) => !picked.has(site.id))
      for (const { site } of shuffle(open).slice(0, options.lineup[type] - countOf(type))) {
        next.add(site.id)
      }
    }
    setPicked(next)
  }

  return (
    <div className="flex flex-col gap-4">
      <Field>
        <FieldLabel htmlFor="first-week">First week</FieldLabel>
        <NativeSelect
          id="first-week"
          value={week}
          onChange={(event) => {
            setWeek(event.target.value)
            setPicked(new Set())
            setBets(new Map())
          }}
        >
          {options.starts.map((option) => (
            <NativeSelectOption key={option.week} value={option.week}>
              {formatWeek(option.week)} ({option.turns} {option.turns === 1 ? 'week' : 'weeks'} to
              play)
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>

      {choices.isPending && <Skeleton aria-label="Loading sites" className="h-64" />}
      {choices.isError && (
        <Alert variant="destructive">
          <AlertDescription>Could not load the sites.</AlertDescription>
        </Alert>
      )}
      {choices.isSuccess && (
        <Tabs defaultValue={ALL_TYPES[0]}>
          <TabsList className="w-full">
            {ALL_TYPES.map((type) => (
              <TabsTrigger key={type} value={type}>
                {SITE_TYPES[type].shortLabel} {countOf(type)}/{options.lineup[type]}
              </TabsTrigger>
            ))}
            <TabsTrigger value="bets">
              Bets {bets.size}/{options.max_bets}
            </TabsTrigger>
          </TabsList>
          {ALL_TYPES.map((type) => (
            <TabsContent key={type} value={type}>
              <PickTable
                pool={ofType(type)}
                week={week}
                picked={picked}
                full={countOf(type) >= options.lineup[type]}
                onToggle={toggle}
              />
            </TabsContent>
          ))}
          <TabsContent value="bets">
            <BetPicker
              offers={choices.data.bets}
              pool={pool}
              week={week}
              bets={bets}
              maxBets={options.max_bets}
              betPoints={options.bet_points}
              onChange={setBets}
            />
          </TabsContent>
        </Tabs>
      )}

      {start.isError && (
        <Alert variant="destructive">
          <AlertDescription>{start.error.message}</AlertDescription>
        </Alert>
      )}
      <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t bg-background py-3">
        <p className="mr-auto text-sm text-muted-foreground">
          {picked.size} of {size} picked, {bets.size} of {options.max_bets} bets
        </p>
        <Button
          variant="outline"
          onClick={fillAtRandom}
          disabled={!choices.isSuccess || picked.size === size}
        >
          Fill at random
        </Button>
        <Button onClick={() => start.mutate()} disabled={picked.size !== size || start.isPending}>
          Play the first week
        </Button>
      </div>
    </div>
  )
}

function shuffle(sites: PoolSite[]): PoolSite[] {
  return sites
    .map((site) => ({ site, order: Math.random() }))
    .sort((a, b) => a.order - b.order)
    .map(({ site }) => site)
}
