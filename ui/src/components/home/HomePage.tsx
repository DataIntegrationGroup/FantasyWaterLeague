import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { getReplays, type LineupType, type SiteFeature, type SourceName } from '@/api/client'
import { FloodDemo } from '@/components/home/FloodDemo'
import { RisingNow } from '@/components/home/RisingNow'
import { SiteIcon } from '@/components/SiteIcon'
import { Button } from '@/components/ui/button'
import { LINEUP_TYPES, SITE_TYPES } from '@/sites'

type Props = { sites: SiteFeature[]; onSelectSite: (siteId: number) => void }

/** What the league is, for someone who has never heard of it. */
export function HomePage({ sites, onSelectSite }: Props) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-16 p-4 pb-16 sm:py-6 sm:pb-20">
      <Hero />

      <Part
        title="Your players are real places"
        intro="You build a lineup of twelve monitoring sites around New Mexico. They score when there's more water than when the week began."
      >
        <ul className="grid gap-8 sm:grid-cols-3">
          {LINEUP_TYPES.map((type) => (
            <Player key={type} type={type} sites={sites} />
          ))}
        </ul>
      </Part>

      <Part
        title="How a week goes"
        intro="You play past summers, so a week that took five days to happen takes a few minutes to play. A season is up to ten of them."
        more={<More to="/help">Read the rules</More>}
      >
        <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(([title, text], index) => (
            <li key={title} className="flex flex-col gap-2">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-(--team) text-sm font-semibold text-white">
                {index + 1}
              </span>
              <p className="font-medium">{title}</p>
              <p className="text-sm text-muted-foreground">{text}</p>
            </li>
          ))}
        </ol>
      </Part>

      <Part title="More than one way in" intro="None of these need a season, or any practice.">
        <ul className="grid gap-x-10 sm:grid-cols-2">
          {WAYS.map(({ to, title, text }) => (
            <li key={to} className="border-t py-4">
              <Link to={to} className="font-medium text-primary underline underline-offset-4">
                {title}
              </Link>
              <p className="mt-1 text-sm text-muted-foreground">{text}</p>
            </li>
          ))}
        </ul>
      </Part>

      <div className="grid gap-x-10 gap-y-16 lg:grid-cols-2">
        <Part
          title="The readings are real"
          intro="Every score comes from a measurement somebody took. The league collects new ones from these people and agencies every hour."
        >
          <dl className="flex flex-col">
            {SOURCES.map(({ source, name, text }) => (
              <div key={source} className="border-t py-3">
                <dt className="flex justify-between gap-3 font-medium">
                  {name}
                  <Count sites={sites.filter((site) => site.properties.source === source)} />
                </dt>
                <dd className="text-sm text-muted-foreground">{text}</dd>
              </div>
            ))}
          </dl>
        </Part>
        <RisingNow sites={sites} onSelect={onSelectSite} />
      </div>

      <Part
        title="Why make a game of it?"
        intro="Water data mostly sits in tables that few people open. A game gives you a reason to look, and to wonder why one creek jumped a foot in an afternoon. It also shows what the Data Services team builds: the league runs on tools and open standards that the team already uses, or is trying out, for its other work."
        more={<More to="/engineering">See how it all fits together</More>}
      >
        <div>
          <div className="hidden grid-cols-2 gap-x-10 pb-2 text-sm text-muted-foreground sm:grid">
            <p>When you do this</p>
            <p>this makes it work</p>
          </div>
          <dl>
            {UNDERNEATH.map(({ act, to, tool, text }) => (
              <div key={tool} className="grid gap-x-10 gap-y-1 border-t py-4 sm:grid-cols-2">
                <dt>
                  <Link to={to} className="font-medium text-primary underline underline-offset-4">
                    {act}
                  </Link>
                </dt>
                <dd>
                  <span className="font-medium">{tool}</span>
                  <span className="block text-sm text-muted-foreground">{text}</span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </Part>
    </div>
  )
}

function Hero() {
  const replays = useQuery({ queryKey: ['replays'], queryFn: getReplays })
  const current = replays.data?.find((replay) => replay.turn < replay.turns)
  return (
    <section className="grid items-center gap-8 rounded-xl bg-(--team) p-5 text-white sm:p-8 lg:grid-cols-[1fr_minmax(0,26rem)] lg:gap-10">
      <div className="flex flex-col items-start gap-5">
        <h2 className="font-heading text-4xl leading-[1.1] font-semibold text-balance sm:text-5xl">
          Fantasy football, played with streams, wells and rain gauges
        </h2>
        <p className="max-w-prose text-lg">
          Fantasy Water League runs on real measurements from around New Mexico. Pick twelve sites,
          and score when the water rises or the rain falls.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button
            size="lg"
            className="bg-white text-neutral-900 hover:bg-white/90"
            nativeButton={false}
            render={<Link to={current ? `/replay/${current.id}` : '/replay/new'} />}
          >
            {current ? `Set up week ${current.turn + 1}` : 'Start a season'}
          </Button>
          <Button
            size="lg"
            variant="ghost"
            className="text-white hover:bg-white/15 hover:text-white dark:hover:bg-white/15"
            nativeButton={false}
            render={<Link to="/help" />}
          >
            How to play
          </Button>
        </div>
      </div>
      <FloodDemo />
    </section>
  )
}

const SCORING: Record<LineupType, { many: string; text: string }> = {
  stream_gauge: {
    many: 'stream gauges',
    text: 'A point for each percent the stream rises. Pick six. They can be quiet for weeks, then jump in a storm.',
  },
  groundwater_well: {
    many: 'wells',
    text: 'A point for each percent the water gets closer to the surface. Pick three of the ones that report by themselves. The rest, measured by hand, turn up in hunts.',
  },
  rain_gauge: {
    many: 'rain gauges',
    text: 'Ten points an inch, added up all week. Pick three, and hope for the monsoon.',
  },
}

function Player({ type, sites }: { type: LineupType; sites: SiteFeature[] }) {
  const count = sites.filter((site) => site.properties.site_type === type).length
  const { many, text } = SCORING[type]
  return (
    <li className="flex flex-col gap-2">
      <SiteIcon type={type} className="size-12" />
      <p className="font-heading text-xl font-semibold">
        {count > 0 ? `${count} ${many}` : SITE_TYPES[type].label}
      </p>
      <p className="text-sm text-muted-foreground">{text}</p>
    </li>
  )
}

const STEPS = [
  ['Set your lineup', 'Six streams, three wells, three rain gauges. Later on, trade up to two.'],
  ['Place your bets', 'Call whether a few sites will beat their number. It never costs points.'],
  ['Watch the week', 'Five days of real readings play back in about fifteen seconds.'],
  ['See who scored', 'Find out which sites came through, then set up the next week.'],
]

const WAYS = [
  {
    to: '/hunt',
    title: 'Go on a scavenger hunt',
    text: 'Five clues about real sites, solved on the map. Everyone gets the same ones each week.',
  },
  {
    to: '/wells',
    title: 'Watch a well over the years',
    text: 'Decades of hand measurements, played back as the water table rises and falls.',
  },
  {
    to: '/sites',
    title: 'Look around the map',
    text: 'Every site in the league, with its newest readings and how it would be scoring now.',
  },
  {
    to: '/leaderboard',
    title: 'See who is ahead',
    text: "The best seasons so far, and the scores in this week's hunt.",
  },
]

const SOURCES: { source: SourceName; name: string; text: string }[] = [
  {
    source: 'usgs',
    name: 'U.S. Geological Survey',
    text: 'Automatic gauges on streams, wells and rain, read as often as every five minutes.',
  },
  {
    source: 'ocotillo',
    name: 'New Mexico Bureau of Geology',
    text: "The Bureau's own wells, which its staff measure by hand.",
  },
  {
    source: 'cocorahs',
    name: 'CoCoRaHS volunteers',
    text: 'People who check a rain gauge at home each morning and send in the number.',
  },
  {
    source: 'nws',
    name: 'National Weather Service',
    text: 'Hourly rain from stations at airports.',
  },
  {
    source: 'snotel',
    name: 'Natural Resources Conservation Service',
    text: 'Mountain stations that weigh the snow, to say how much water it holds.',
  },
  {
    source: 'usbr',
    name: 'Bureau of Reclamation',
    text: 'The water stored each day in Elephant Butte, Navajo and three more reservoirs. The Army Corps of Engineers sends Abiquiu.',
  },
]

const UNDERNEATH = [
  {
    act: 'Search for a site to pick',
    to: '/replay/new',
    tool: 'OGC API Records',
    text: 'One standard way to search a catalog by words, place and time. Other mapping tools can search ours the same way.',
  },
  {
    act: "Open a past week's data",
    to: '/data',
    tool: 'STAC and GeoParquet',
    text: 'A public list of files, in a format that maps and notebooks can open straight from the web.',
  },
  {
    act: "See a well's long history",
    to: '/wells',
    tool: 'Ocotillo and Weaver',
    text: "The Bureau's own data services, which bring measurements from many agencies together.",
  },
  {
    act: 'Look back at a reservoir',
    to: '/sites',
    tool: 'OGC API EDR',
    text: 'A standard way to ask for measurements by place and time. It draws the long charts for reservoirs and snow.',
  },
  {
    act: 'Lay a drought map over the sites',
    to: '/sites',
    tool: 'PostGIS',
    text: 'A database that knows geography, so it can say which basin a site is in and how dry it is there.',
  },
  {
    act: 'Check where it all runs',
    to: '/engineering#running',
    tool: 'Terraform',
    text: 'The cloud setup written down as code, so it can be reviewed and built again from scratch.',
  },
]

function Count({ sites }: { sites: SiteFeature[] }) {
  if (sites.length === 0) return null
  return (
    <span className="shrink-0 font-normal text-muted-foreground tabular-nums">
      {sites.length} sites
    </span>
  )
}

type PartProps = { title: string; intro: string; more?: ReactNode; children: ReactNode }

function Part({ title, intro, more, children }: PartProps) {
  return (
    <section className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h3 className="font-heading text-2xl font-semibold sm:text-3xl">{title}</h3>
        <p className="max-w-prose text-muted-foreground">{intro}</p>
      </div>
      {children}
      {more}
    </section>
  )
}

function More({ to, children }: { to: string; children: string }) {
  return (
    <Link to={to} className="self-start text-primary underline underline-offset-4">
      {children}
    </Link>
  )
}
