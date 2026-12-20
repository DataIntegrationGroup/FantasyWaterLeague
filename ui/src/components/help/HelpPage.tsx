import { ArrowLeftRightIcon, MapPinIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { SiteType } from '@/api/client'
import { Figure, Guide, Section, Text } from '@/components/Guide'
import { Hydrograph } from '@/components/Hydrograph'
import { ScoreTrier } from '@/components/help/ScoreTrier'
import { SiteIcon } from '@/components/SiteIcon'
import { EXAMPLE, runningPoints } from '@/scoring'
import { gameStart, SITE_TYPES } from '@/sites'

const CONTENTS: [string, string][] = [
  ['scoring', 'Scoring'],
  ['lineup', 'Your lineup'],
  ['week', 'A week'],
  ['bets', 'Bets'],
  ['season', 'A season'],
  ['hunt', 'Scavenger hunt'],
  ['leaderboard', 'Leaderboard'],
  ['questions', 'Questions'],
]

/** How to play. The numbers come from scoring.py, replays.py and hunts.py in the API. */
export function HelpPage() {
  return (
    <Guide
      title="How to play"
      intro="Pick real streams, wells and rain gauges around New Mexico. When their water rises, you score."
      contents={CONTENTS}
    >
      <Section id="scoring" title="Water goes up, you score">
        <Text>
          Streams and wells earn a point for each percent the water rises above where it started the
          week. Rain gauges earn 10 points an inch. Drag the sliders to try it.
        </Text>
        <Figure caption="The dashed line is where the water was on Monday. Only its highest point of the week counts, so a flood that comes and goes still scores in full. Rain adds up all week.">
          <ScoreTrier />
        </Figure>
        <Text>
          Here's one that happened. One Tuesday afternoon in July 2026, the {EXAMPLE.site} jumped
          from about {EXAMPLE.first} to {Math.max(...EXAMPLE.steps)} feet. Most of that was gone by
          morning, and it still earned{' '}
          {runningPoints(EXAMPLE.first, EXAMPLE.steps).at(-1)?.toFixed(1)} points.
        </Text>
        <Figure caption={`${EXAMPLE.site}, Monday to Saturday.`}>
          <Hydrograph
            type="stream_gauge"
            start={gameStart(EXAMPLE.week)}
            measured={EXAMPLE.steps}
          />
        </Figure>
      </Section>

      <Section id="lineup" title="Your lineup is twelve sites">
        <Figure caption="Six streams, three wells and three rain gauges. Every lineup has the same mix.">
          <ul className="flex flex-wrap gap-x-8 gap-y-5">
            <Picks type="stream_gauge" count={6} />
            <Picks type="groundwater_well" count={3} />
            <Picks type="rain_gauge" count={3} />
          </ul>
        </Figure>
        <Text>
          Before you pick, you can see how each site did in up to eight earlier weeks, its usual
          week, and the forecast if it has one. You never see the week you're about to play.
        </Text>
      </Section>

      <Section id="week" title="Every week has four steps">
        <Figure caption="A week runs from Monday at 5 PM to Saturday at 5 PM, Mountain Time. Watching it takes about fifteen seconds.">
          <WeekPicture />
        </Figure>
        <ol className="grid gap-4 sm:grid-cols-2">
          <Step number={1} title="Lineup">
            Choose your twelve sites. After the first week, keep them or trade.
          </Step>
          <Step number={2} title="Bets">
            Call whether a few sites will beat their line.
          </Step>
          <Step number={3} title="Watch">
            The real readings play back three hours at a time.
          </Step>
          <Step number={4} title="Result">
            See what each site and bet earned, then set up the next week.
          </Step>
        </ol>
      </Section>

      <Section id="bets" title="Bets are free points">
        <Text>
          Each week offers up to six sites to bet on, and you can take three. Each has a line, in
          points. Say whether the site will finish over or under it. A right call earns 10 points. A
          wrong one costs nothing.
        </Text>
        <Figure caption="The line sits halfway between the site's usual week and its forecast. For rain it's set lower, because forecasts tend to promise more rain than falls.">
          <BetPicture />
        </Figure>
      </Section>

      <Section id="season" title="A season is up to ten weeks">
        <Figure caption="Between weeks you can trade up to two sites, each for another of the same kind. You can also keep all twelve.">
          <TradePicture />
        </Figure>
        <Text>
          You choose the Monday your season starts. Your score is everything your sites and bets
          earned, added up over the weeks.
        </Text>
      </Section>

      <Section id="hunt" title="The scavenger hunt">
        <Text>
          A hunt is five clues about real sites. Find a site on the map that fits each one. Everyone
          gets the same hunt each week, starting Monday at 5 PM, and you can make as many extra ones
          as you like.
        </Text>
        <Figure caption="A clue is worth 20 points. Each wrong answer or hint takes off 5. A hint draws a circle on the map with an answer somewhere inside.">
          <HuntPicture />
        </Figure>
        <Text>
          If you're stuck, you can see an answer and move on. That clue then earns nothing.
        </Text>
      </Section>

      <Section id="leaderboard" title="The leaderboard">
        <Text>
          It ranks each player's best finished season of five weeks or more by its average week, so
          a short season can compete with a long one. It also ranks this week's hunt. Other players
          see your team name, color and emblem, never your own name.
        </Text>
      </Section>

      <Section id="questions" title="Questions">
        <dl className="flex flex-col gap-5">
          <Question ask="What if a stream drops?">
            It earns nothing for the drop. Scores never go below zero.
          </Question>
          <Question ask="What if a site stops reporting?">
            It earns nothing in a week with no readings. Trade it before the next one.
          </Question>
          <Question ask="Why can't a site earn more than 100?">
            So one broken sensor, or one huge flood, can't decide a season.
          </Question>
          <Question ask="Why can't I pick the Bureau's own wells?">
            They're measured by hand once or twice a year, which is too far apart to score a week.
            They're on the map, and hunt clues use them.
          </Question>
          <Question ask="Why can't I pick a reservoir or a snow station?">
            Seasons use weeks from summer 2026, when there was no snow to score. Both are on the
            map, with how they would score this week.
          </Question>
          <Question ask="Can I play the current week?">
            Not yet. Seasons use past weeks. The home page shows which sites are rising now.
          </Question>
        </dl>
        <Text>
          Curious how it works underneath? Read the{' '}
          <Link to="/engineering" className="text-primary underline underline-offset-4">
            engineering page
          </Link>
          .
        </Text>
      </Section>
    </Guide>
  )
}

function Picks({ type, count }: { type: SiteType; count: number }) {
  return (
    <li className="flex flex-col gap-2">
      <span className="flex gap-1.5" aria-hidden="true">
        {Array.from({ length: count }, (_, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: they are all the same
          <SiteIcon key={index} type={type} className="size-9" />
        ))}
      </span>
      <span className="text-sm">
        {count} {SITE_TYPES[type].label.toLowerCase()}
      </span>
    </li>
  )
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-(--team) text-sm font-semibold text-white">
        {number}
      </span>
      <div>
        <p className="font-medium">{title}</p>
        <p className="text-sm text-muted-foreground">{children}</p>
      </div>
    </li>
  )
}

function Question({ ask, children }: { ask: string; children: ReactNode }) {
  return (
    <div>
      <dt className="font-medium">{ask}</dt>
      <dd className="max-w-prose text-muted-foreground">{children}</dd>
    </div>
  )
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function WeekPicture() {
  // A day is 60 wide, and 5 PM is 17/24 of the way through it.
  const from = 60 * (17 / 24)
  const to = 300 + from
  return (
    <svg
      viewBox="0 0 360 104"
      role="img"
      aria-label="Lineup and bets come before Monday at 5 PM, and the result after Saturday at 5 PM"
      className="mx-auto w-full max-w-md"
    >
      {DAYS.map((day, index) => (
        <g key={day}>
          <rect x={index * 60 + 1} y="34" width="58" height="36" rx="3" className="fill-muted" />
          <text
            x={index * 60 + 30}
            y="88"
            textAnchor="middle"
            className="fill-foreground text-[12px]"
          >
            {day}
          </text>
        </g>
      ))}
      <rect x={from} y="34" width={to - from} height="36" rx="3" fill="var(--team)" />
      <text
        x={(from + to) / 2}
        y="57"
        textAnchor="middle"
        className="fill-white text-[13px] font-semibold"
      >
        The week counts
      </text>
      <path d={`M${from} 20 V34 M${to} 20 V34`} stroke="currentColor" strokeWidth="1.5" />
      <text x={from} y="14" textAnchor="middle" className="fill-foreground text-[12px]">
        5 PM
      </text>
      <text x={to} y="14" textAnchor="middle" className="fill-foreground text-[12px]">
        5 PM
      </text>
    </svg>
  )
}

function BetPicture() {
  return (
    <svg
      viewBox="0 0 360 128"
      role="img"
      aria-label="A site whose usual week is 8 points and whose forecast is 28 gets a line of 18"
      className="mx-auto w-full max-w-md"
    >
      <rect x="10" y="46" width="168" height="30" rx="3" className="fill-muted" />
      <rect x="182" y="46" width="168" height="30" rx="3" fill="var(--team)" />
      <text x="94" y="66" textAnchor="middle" className="fill-foreground text-[13px] font-semibold">
        Under
      </text>
      <text x="266" y="66" textAnchor="middle" className="fill-white text-[13px] font-semibold">
        Over
      </text>
      <path d="M180 30 V82" stroke="currentColor" strokeWidth="2.5" />
      <text
        x="180"
        y="20"
        textAnchor="middle"
        className="fill-foreground text-[13px] font-semibold"
      >
        Line: 18 points
      </text>
      {[
        { x: 84, label: 'Usual week: 8' },
        { x: 276, label: 'Forecast: 28' },
      ].map(({ x, label }) => (
        <g key={label}>
          <path d={`M${x} 82 l-6 10 h12 Z`} fill="currentColor" />
          <text x={x} y="110" textAnchor="middle" className="fill-foreground text-[12px]">
            {label}
          </text>
        </g>
      ))}
    </svg>
  )
}

const LINEUP: SiteType[] = [
  ...Array<SiteType>(6).fill('stream_gauge'),
  ...Array<SiteType>(3).fill('groundwater_well'),
  ...Array<SiteType>(3).fill('rain_gauge'),
]
const TRADED = [4, 10]

function TradePicture() {
  return (
    <div className="flex flex-col gap-4">
      <div
        className="grid grid-cols-6 justify-items-center gap-2 sm:grid-cols-12"
        aria-hidden="true"
      >
        {LINEUP.map((type, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a place in the lineup
          <span key={index} className="relative">
            <SiteIcon
              type={type}
              className={`size-10 ${TRADED.includes(index) ? 'outline-2 outline-offset-2 outline-(--team) outline-dashed' : ''}`}
            />
            {TRADED.includes(index) && (
              <span className="absolute -right-2 -bottom-2 flex size-5 items-center justify-center rounded-full bg-(--team) text-white">
                <ArrowLeftRightIcon className="size-3" />
              </span>
            )}
          </span>
        ))}
      </div>
      <p className="text-sm">
        This player trades one stream and one rain gauge, and keeps the other ten.
      </p>
    </div>
  )
}

const CLUE = [
  { points: 20, label: 'Right away' },
  { points: 15, label: 'One wrong answer' },
  { points: 10, label: 'Then a hint' },
]

function HuntPicture() {
  return (
    <div className="grid items-center gap-6 sm:grid-cols-2">
      <ol className="flex flex-col gap-3">
        {CLUE.map(({ points, label }) => (
          <li key={points} className="flex flex-col gap-1">
            <span className="flex justify-between text-sm">
              {label}
              <span className="font-medium tabular-nums">{points} points</span>
            </span>
            <span className="h-2.5 rounded-full bg-muted">
              <span
                className="block h-full rounded-full bg-(--team)"
                style={{ width: `${(points / 20) * 100}%` }}
              />
            </span>
          </li>
        ))}
      </ol>
      <div
        role="img"
        aria-label="A circle on a map, with the answer inside it but not at its center"
        className="relative mx-auto h-44 w-full max-w-72 overflow-hidden rounded-md bg-muted"
      >
        <svg aria-hidden="true" viewBox="0 0 280 176" className="size-full">
          <path
            d="M96 -4 C120 40 84 70 112 104 S104 150 132 184"
            fill="none"
            stroke="var(--chart-1)"
            strokeWidth="4"
            opacity="0.6"
          />
          <circle
            cx="140"
            cy="88"
            r="62"
            fill="var(--team)"
            fillOpacity="0.2"
            stroke="var(--team)"
            strokeWidth="2.5"
          />
          {[
            [40, 40],
            [58, 140],
            [226, 50],
            [242, 132],
            [160, 60],
            [128, 128],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r="5" className="fill-muted-foreground" />
          ))}
        </svg>
        <MapPinIcon
          aria-hidden="true"
          className="absolute top-[51%] left-[38%] size-8 -translate-x-1/2 -translate-y-full fill-background"
        />
      </div>
    </div>
  )
}
