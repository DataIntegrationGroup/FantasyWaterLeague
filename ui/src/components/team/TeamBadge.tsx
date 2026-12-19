import type { Team } from '@/api/client'
import { EMBLEMS } from '@/team'

/** The team's emblem. Drawn on the team's color, or in white on a surface that has it. */
export function TeamBadge({ team, className = '' }: { team: Team; className?: string }) {
  const { icon: Icon } = EMBLEMS[team.emblem]
  return (
    <span
      aria-hidden="true"
      className={`flex size-9 shrink-0 items-center justify-center rounded-full bg-(--team) text-white ${className}`}
    >
      <Icon className="size-[60%]" strokeWidth={1.75} />
    </span>
  )
}
