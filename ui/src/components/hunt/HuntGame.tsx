import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckIcon, CircleDashedIcon, EyeIcon, XIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import {
  getHunt,
  type Hunt,
  type HuntClue,
  type HuntMove,
  makeHuntMove,
  type SearchArea,
  type Site,
  type SiteFeature,
  type SiteType,
} from '@/api/client'
import { SiteFacts } from '@/components/hunt/SiteFacts'
import { useNewHunt } from '@/components/hunt/useNewHunt'
import { TeamButton } from '@/components/replay/PlanWeek'
import { StaffGage } from '@/components/replay/StaffGage'
import { SiteMap } from '@/components/SiteMap'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCountUp } from '@/motion'

const TYPE_NAMES: Record<SiteType, string> = {
  stream_gauge: 'stream gauge',
  groundwater_well: 'well',
  rain_gauge: 'rain gauge',
  snow_station: 'snow station',
  reservoir: 'reservoir',
}

export function HuntGame({ sites }: { sites: SiteFeature[] }) {
  const id = Number(useParams().id)
  const hunt = useQuery({ queryKey: ['hunt', id], queryFn: () => getHunt(id) })
  if (hunt.isPending) return <Skeleton aria-label="Loading the hunt" className="m-4 h-64" />
  if (hunt.isError) {
    return (
      <Alert variant="destructive" className="m-4 w-auto">
        <AlertDescription>Could not load this hunt.</AlertDescription>
      </Alert>
    )
  }
  return <Play key={id} hunt={hunt.data} sites={sites} />
}

/** The site a settled clue was about. */
const answerOf = (clue: HuntClue) => clue.revealed ?? clue.guesses.find((guess) => guess.correct)

function Play({ hunt, sites }: { hunt: Hunt; sites: SiteFeature[] }) {
  const client = useQueryClient()
  // A settled clue stays up until the player moves on. Past the last one is the result.
  const [step, setStep] = useState(hunt.finished ? hunt.total_clues : hunt.clues.length - 1)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const clue: HuntClue | undefined = hunt.clues[step]
  const answer = clue && answerOf(clue)
  const byId = useMemo(() => new Map(sites.map((site) => [site.id, site])), [sites])

  const move = useMutation({
    mutationFn: (made: Omit<HuntMove, 'clue'>) => makeHuntMove(hunt.id, { ...made, clue: step }),
    onSuccess: (next) => {
      client.setQueryData(['hunt', hunt.id], next)
      client.invalidateQueries({ queryKey: ['hunts'] })
      client.invalidateQueries({ queryKey: ['leaderboard'] })
    },
  })

  const type = clue?.site_type
  const area = clue?.area ?? null
  const hint = clue?.hint ?? null
  const areas = useMemo(() => [area, hint].filter((circle) => circle !== null), [area, hint])
  const shown = useMemo(() => {
    const found = new Set(hunt.clues.map((each) => answerOf(each)?.site_id))
    return sites.filter((site) =>
      type
        ? site.properties.site_type === type &&
          site.properties.is_active &&
          areas.every((circle) => isInside(site, circle))
        : found.has(site.id),
    )
  }, [sites, type, areas, hunt.clues])
  const selected = byId.get(answer?.site_id ?? selectedId ?? -1) ?? null

  function goTo(next: number) {
    setSelectedId(null)
    move.reset()
    setStep(next)
  }

  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row-reverse">
      <div className="h-[42%] shrink-0 lg:h-auto lg:min-w-0 lg:flex-1 lg:shrink">
        <SiteMap
          sites={shown}
          selected={selected}
          areas={areas}
          onSelect={(siteId) => {
            if (!answer) setSelectedId(siteId)
          }}
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto border-t p-4 lg:w-100 lg:flex-none lg:border-t-0 lg:border-r lg:p-6">
        {clue ? (
          <>
            <Progress hunt={hunt} step={step} />
            <div className="flex flex-col gap-2">
              <h2 className="font-heading text-xl leading-tight font-semibold text-balance lg:text-2xl">
                {clue.text}
              </h2>
              {clue.status === 'open' && (
                <p className="text-sm text-muted-foreground">
                  Worth {clue.points} points. A wrong answer or a hint takes {hunt.penalty} off.
                </p>
              )}
            </div>
            {answer ? (
              <Settled
                key={step}
                clue={clue}
                site={byId.get(answer.site_id)?.properties}
                last={step === hunt.total_clues - 1}
                onNext={() => goTo(step + 1)}
              />
            ) : (
              <OpenClue
                clue={clue}
                site={selected?.properties ?? null}
                names={byId}
                busy={move.isPending}
                error={move.error}
                onMove={move.mutate}
              />
            )}
          </>
        ) : (
          <Result hunt={hunt} sites={byId} />
        )}
      </div>
    </div>
  )
}

function Progress({ hunt, step }: { hunt: Hunt; step: number }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <div className="flex items-center gap-2">
        <span className="font-medium">
          Clue {step + 1} of {hunt.total_clues}
        </span>
        <span aria-hidden="true" className="flex gap-1">
          {Array.from({ length: hunt.total_clues }, (_, index) => index).map((index) => (
            <span
              key={index}
              className={`h-1.5 w-5 rounded-full ${index <= step ? 'bg-(--team)' : 'bg-muted'} ${index === step ? '' : 'opacity-60'}`}
            />
          ))}
        </span>
      </div>
      <span className="font-semibold tabular-nums">{hunt.points} points</span>
    </div>
  )
}

type OpenClueProps = {
  clue: HuntClue
  site: Site | null
  names: Map<number, SiteFeature>
  busy: boolean
  error: Error | null
  onMove: (move: Omit<HuntMove, 'clue'>) => void
}

function OpenClue({ clue, site, names, busy, error, onMove }: OpenClueProps) {
  const [givingUp, setGivingUp] = useState(false)
  const picked = useRef<HTMLElement>(null)
  const tried = clue.guesses.find((guess) => guess.site_id === site?.id)
  // On a phone the panel is short, so bring the pick up.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the pick changes
  useEffect(() => {
    picked.current?.scrollIntoView?.({ block: 'nearest' })
  }, [site?.id, tried])

  return (
    <>
      {site ? (
        <section ref={picked} aria-label="Picked site" className="rounded-xl border p-4">
          <SiteFacts key={site.id} site={site} week={clue.week}>
            {tried ? (
              <p role="status" className="flex items-start gap-2 text-sm font-medium">
                <XIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
                Not this one. {tried.reason}
              </p>
            ) : (
              <TeamButton
                disabled={busy}
                onClick={() => onMove({ kind: 'guess', site_id: site.id })}
              >
                Answer with this {TYPE_NAMES[site.site_type]}
              </TeamButton>
            )}
          </SiteFacts>
        </section>
      ) : (
        <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          Pick a {TYPE_NAMES[clue.site_type]} on the map to look it up. Looking is free.
        </p>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          disabled={busy || clue.hint !== null}
          onClick={() => onMove({ kind: 'hint' })}
        >
          <CircleDashedIcon />
          {clue.hint ? 'Look inside the circle' : 'Get a hint'}
        </Button>
        {givingUp ? (
          <>
            <Button variant="outline" disabled={busy} onClick={() => onMove({ kind: 'reveal' })}>
              Show it for 0 points
            </Button>
            <Button variant="ghost" onClick={() => setGivingUp(false)}>
              Keep looking
            </Button>
          </>
        ) : (
          <Button variant="ghost" onClick={() => setGivingUp(true)}>
            Show me the answer
          </Button>
        )}
      </div>

      {clue.guesses.length > 0 && (
        <section className="flex flex-col gap-1">
          <h3 className="text-sm font-medium">Already tried</h3>
          <ul className="flex flex-col gap-2 text-sm">
            {clue.guesses.map((guess) => (
              <li key={guess.site_id}>
                <p>{names.get(guess.site_id)?.properties.name}</p>
                <p className="text-muted-foreground">{guess.reason}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

type SettledProps = { clue: HuntClue; site: Site | undefined; last: boolean; onNext: () => void }

/** A clue that was solved or given up on, with the site's story. */
function Settled({ clue, site, last, onNext }: SettledProps) {
  const points = useCountUp(clue.points, 600, 0)
  const solved = clue.status === 'solved'
  return (
    <>
      <div role="status" className="flex items-center gap-3 rounded-xl bg-(--team) p-4 text-white">
        {solved ? (
          <CheckIcon aria-hidden="true" className="size-8 shrink-0" />
        ) : (
          <EyeIcon aria-hidden="true" className="size-8 shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-heading text-lg font-semibold">
            {solved ? 'You found it' : 'One that fits'}
          </p>
          <p className="text-sm">{answerOf(clue)?.reason}</p>
        </div>
        <p className="font-heading text-3xl font-semibold tabular-nums">
          {solved && '+'}
          {points.toFixed(0)}
        </p>
      </div>
      <TeamButton onClick={onNext}>{last ? 'See how you did' : 'Next clue'}</TeamButton>
      {site && <SiteFacts site={site} week={clue.week} reveal />}
    </>
  )
}

function Result({ hunt, sites }: { hunt: Hunt; sites: Map<number, SiteFeature> }) {
  const points = useCountUp(hunt.points, 900, 0)
  const fresh = useNewHunt()
  return (
    <>
      <div className="flex gap-5">
        <StaffGage points={points} className="h-44" />
        <div className="flex min-w-0 flex-col justify-center">
          <p className="text-muted-foreground">{hunt.week ? "This week's hunt" : 'Your hunt'}</p>
          <p className="font-heading text-5xl font-semibold tabular-nums">{points.toFixed(0)}</p>
          <p className="text-sm text-muted-foreground">
            points, with {hunt.clues.filter((clue) => clue.status === 'solved').length} of{' '}
            {hunt.total_clues} clues solved
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <TeamButton disabled={fresh.isPending} onClick={() => fresh.mutate()}>
          Play another hunt
        </TeamButton>
        {hunt.week && (
          <Button
            variant="outline"
            size="lg"
            nativeButton={false}
            render={<Link to="/leaderboard" />}
          >
            Leaderboard
          </Button>
        )}
      </div>
      <ol className="flex flex-col">
        {hunt.clues.map((clue) => {
          const answer = answerOf(clue)
          const site = sites.get(answer?.site_id ?? -1)?.properties
          return (
            <li key={clue.text} className="flex gap-3 border-b py-3 text-sm last:border-0">
              <div className="min-w-0 flex-1">
                <p className="text-muted-foreground">{clue.text}</p>
                <p className="font-medium">
                  {site && (
                    <a
                      href={site.url}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-4"
                    >
                      {site.name}
                    </a>
                  )}
                </p>
                <p>{answer?.reason}</p>
              </div>
              <span className="font-heading text-lg font-semibold tabular-nums">{clue.points}</span>
            </li>
          )
        })}
      </ol>
    </>
  )
}

const EARTH_MILES = 3959
const radians = (degrees: number) => (degrees * Math.PI) / 180

function isInside(site: SiteFeature, { coordinates, miles }: SearchArea): boolean {
  const [lon, lat] = site.geometry.coordinates
  const north = radians(lat - coordinates[1]) / 2
  const east = radians(lon - coordinates[0]) / 2
  const part =
    Math.sin(north) ** 2 +
    Math.cos(radians(lat)) * Math.cos(radians(coordinates[1])) * Math.sin(east) ** 2
  return 2 * EARTH_MILES * Math.asin(Math.sqrt(part)) <= miles
}
