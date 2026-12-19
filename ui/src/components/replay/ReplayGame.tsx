import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useLocation, useParams } from 'react-router'
import {
  getReplay,
  getReplayOptions,
  type Replay,
  type ReplayOptions,
  type Site,
} from '@/api/client'
import { useAppShell } from '@/components/app-shell'
import { NextWeek } from '@/components/replay/NextWeek'
import { WeekResult } from '@/components/replay/WeekResult'
import { WeekWatch } from '@/components/replay/WeekWatch'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Skeleton } from '@/components/ui/skeleton'

export function ReplayGame({ sites }: { sites: Map<number, Site> }) {
  const id = Number(useParams().id)
  const replay = useQuery({ queryKey: ['replay', id], queryFn: () => getReplay(id) })
  const options = useQuery({ queryKey: ['replay-options'], queryFn: getReplayOptions })

  if (replay.isError || options.isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription>Could not load this season.</AlertDescription>
      </Alert>
    )
  }
  if (replay.isPending || options.isPending) {
    return <Skeleton aria-label="Loading the season" className="h-64" />
  }
  return <Season key={id} replay={replay.data} options={options.data} sites={sites} />
}

type View = { name: 'plan' } | { name: 'watch' | 'result'; turn: number }

type Props = { replay: Replay; options: ReplayOptions; sites: Map<number, Site> }

/** Plan the week, watch it, see the result, and plan the next. */
function Season({ replay, options, sites }: Props) {
  const justStarted = useLocation().state?.watch
  const finished = replay.turn === replay.turns
  const [view, setView] = useState<View>(() => {
    if (justStarted) return { name: 'watch', turn: 1 }
    return finished ? { name: 'result', turn: replay.turn } : { name: 'plan' }
  })
  const { content } = useAppShell()
  // Each view starts at its top, not at the button that was just pressed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the view changes
  useEffect(() => {
    content?.scrollTo(0, 0)
  }, [content, view])

  const watch = (turn: number) => setView({ name: 'watch', turn })
  if (view.name === 'watch') {
    return (
      <WeekWatch
        key={view.turn}
        replay={replay}
        turn={view.turn}
        sites={sites}
        betPoints={options.bet_points}
        onDone={() => setView({ name: 'result', turn: view.turn })}
      />
    )
  }
  if (view.name === 'result') {
    return (
      <WeekResult
        key={view.turn}
        replay={replay}
        turn={view.turn}
        sites={sites}
        onNext={() => setView({ name: 'plan' })}
        onWatch={watch}
      />
    )
  }
  return (
    <NextWeek key={replay.turn} replay={replay} options={options} sites={sites} onPlayed={watch} />
  )
}
