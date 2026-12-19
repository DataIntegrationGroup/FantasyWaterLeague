import { EXAMPLE, runningPoints } from '@/scoring'

/** One stream's week, as its three-hour steps and then as the points they earn. */
export function StepsToPoints() {
  const { first, steps } = EXAMPLE
  const points = runningPoints(first, steps)
  const low = 2.2
  const high = 3.4
  const x = (step: number) => 8 + step * 8.6
  const level = (value: number) => 130 - ((value - low) / (high - low)) * 100
  const score = (value: number) => 268 - (value / 50) * 90
  const peak = steps.indexOf(Math.max(...steps))
  const line = points
    .map((value, step) => `${step ? 'H' : 'M'}${x(step)} V${score(value)}`)
    .join(' ')
    .replace(/^M([\d.]+) V/, 'M$1 ')
  return (
    <svg
      viewBox="0 0 360 296"
      role="img"
      aria-label={`The water peaks at ${steps[peak]} feet on Tuesday, and the score rises to ${points.at(-1)?.toFixed(1)} and stays there`}
      className="mx-auto w-full max-w-md"
    >
      <text x="8" y="14" className="fill-foreground text-[13px] font-semibold">
        Highest water in each three hours
      </text>
      {steps.map((value, step) => (
        <rect
          // biome-ignore lint/suspicious/noArrayIndexKey: a step is its place in the week
          key={step}
          x={x(step)}
          y={level(value)}
          width="6.6"
          height={130 - level(value)}
          fill="var(--chart-1)"
          opacity={step === peak ? 1 : 0.55}
        />
      ))}
      <path
        d={`M8 ${level(first)} H352`}
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray="5 4"
      />
      <text x="352" y={level(first) - 7} textAnchor="end" className="fill-foreground text-[12px]">
        Started at {first} ft
      </text>
      <text x={x(peak) + 14} y={level(steps[peak]) + 9} className="fill-foreground text-[12px]">
        {steps[peak]} ft
      </text>

      <text x="8" y="164" className="fill-foreground text-[13px] font-semibold">
        Points so far
      </text>
      <path d="M8 268 H352" stroke="var(--border)" />
      <path d={`${line} H352`} fill="none" stroke="currentColor" strokeWidth="2.5" />
      <text
        x="352"
        y={score(points.at(-1) ?? 0) - 8}
        textAnchor="end"
        className="fill-foreground text-[12px]"
      >
        {points.at(-1)?.toFixed(1)} points
      </text>
      {['Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, index) => (
        // The week starts at 5 PM, so midnight comes 7 hours in.
        <text
          key={day}
          x={8 + ((7 + 24 * index) / 3) * 8.6}
          y="288"
          className="fill-muted-foreground text-[12px]"
        >
          {day}
        </text>
      ))}
    </svg>
  )
}

const TABLES = [
  { name: 'observation', x: 4, y: 8 },
  { name: 'site_week', x: 126, y: 8 },
  { name: 'site_forecast', x: 248, y: 8 },
  { name: 'site', x: 126, y: 98 },
  { name: 'replay_pick', x: 4, y: 188 },
  { name: 'replay_bet', x: 126, y: 188 },
  { name: 'hunt_move', x: 248, y: 188 },
  { name: 'replay', x: 65, y: 268 },
  { name: 'hunt', x: 248, y: 268 },
]

/** The main tables. A line goes from a row to the one it belongs to. */
export function TableMap() {
  return (
    <svg
      viewBox="0 0 360 312"
      role="img"
      aria-label="Readings, past weeks, forecasts, lineup picks, bets and hunt guesses each point to a site. Picks and bets belong to a replay, and guesses to a hunt."
      className="mx-auto w-full max-w-md"
    >
      <defs>
        <marker
          id="table-arrow"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M0 0 L10 5 L0 10 Z" fill="currentColor" />
        </marker>
      </defs>
      <g fill="none" stroke="currentColor" strokeWidth="1.25">
        <path d="M58 44 V70 H150 V96" markerEnd="url(#table-arrow)" />
        <path d="M180 44 V96" markerEnd="url(#table-arrow)" />
        <path d="M302 44 V70 H210 V96" markerEnd="url(#table-arrow)" />
        <path d="M58 188 V162 H150 V136" markerEnd="url(#table-arrow)" />
        <path d="M180 188 V136" markerEnd="url(#table-arrow)" />
        <path d="M302 188 V162 H210 V136" markerEnd="url(#table-arrow)" />
        <path d="M58 224 V246 H100 V266" markerEnd="url(#table-arrow)" />
        <path d="M180 224 V246 H138 V266" markerEnd="url(#table-arrow)" />
        <path d="M302 224 V266" markerEnd="url(#table-arrow)" />
      </g>
      {TABLES.map(({ name, x, y }) => {
        const main = name === 'site'
        return (
          <g key={name}>
            <rect
              x={x}
              y={y}
              width="108"
              height="36"
              rx="4"
              fill={main ? 'var(--team)' : 'var(--muted)'}
            />
            <text
              x={x + 54}
              y={y + 23}
              textAnchor="middle"
              className={`text-[13px] ${main ? 'fill-white font-semibold' : 'fill-foreground'}`}
            >
              {name}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

const ACTORS = [
  { name: 'Browser', x: 50 },
  { name: 'Authentik', x: 180 },
  { name: 'Game API', x: 310 },
]
const MESSAGES = [
  { from: 50, to: 310, label: '1. Is login on?' },
  { from: 50, to: 180, label: '2. Sign in' },
  { from: 180, to: 50, label: '3. Access token' },
  { from: 50, to: 310, label: '4. Request, with the token' },
  { from: 310, to: 180, label: '5. Signing keys' },
  { from: 310, to: 50, label: '6. The answer' },
]

/** Who talks to whom when a player signs in, from top to bottom. */
export function SignInSequence() {
  return (
    <svg
      viewBox="0 0 360 296"
      role="img"
      aria-label="The browser signs in at Authentik, gets a token, and sends it to the game API, which checks it against Authentik's signing keys"
      className="mx-auto w-full max-w-md"
    >
      <defs>
        <marker
          id="message-arrow"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto"
        >
          <path d="M0 0 L10 5 L0 10 Z" fill="currentColor" />
        </marker>
      </defs>
      {ACTORS.map(({ name, x }) => (
        <g key={name}>
          <path d={`M${x} 34 V292`} stroke="var(--border)" strokeWidth="2" />
          <rect x={x - 46} y="4" width="92" height="30" rx="4" className="fill-muted" />
          <text
            x={x}
            y="24"
            textAnchor="middle"
            className="fill-foreground text-[13px] font-semibold"
          >
            {name}
          </text>
        </g>
      ))}
      {MESSAGES.map(({ from, to, label }, index) => {
        const y = 72 + index * 42
        const way = to > from ? 1 : -1
        return (
          <g key={label}>
            <path
              d={`M${from + 3 * way} ${y} H${to - 3 * way}`}
              stroke="currentColor"
              strokeWidth="1.5"
              markerEnd="url(#message-arrow)"
            />
            <text
              x={Math.min(from, to) + 10}
              y={y - 7}
              stroke="var(--background)"
              strokeWidth="5"
              paintOrder="stroke"
              className="fill-foreground text-[12px]"
            >
              {label}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
