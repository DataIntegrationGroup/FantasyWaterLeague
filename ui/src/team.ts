import { useQuery } from '@tanstack/react-query'
import {
  BirdIcon,
  FishIcon,
  type LucideIcon,
  RabbitIcon,
  SnailIcon,
  SquirrelIcon,
  TurtleIcon,
} from 'lucide-react'
import { getTeam, type Team } from '@/api/client'

/** Each is dark enough for white text on it. */
export const TEAM_COLORS = {
  acequia: { label: 'Acequia blue', value: '#1f6497' },
  turquoise: { label: 'Turquoise', value: '#0b757d' },
  juniper: { label: 'Juniper green', value: '#2f734a' },
  cottonwood: { label: 'Cottonwood gold', value: '#8d6000' },
  chile: { label: 'Chile red', value: '#b7301f' },
  plum: { label: 'Wild plum', value: '#80489c' },
} as const
export type TeamColor = keyof typeof TEAM_COLORS

export const EMBLEMS = {
  fish: { label: 'Fish', icon: FishIcon },
  bird: { label: 'Bird', icon: BirdIcon },
  turtle: { label: 'Turtle', icon: TurtleIcon },
  rabbit: { label: 'Rabbit', icon: RabbitIcon },
  snail: { label: 'Snail', icon: SnailIcon },
  squirrel: { label: 'Squirrel', icon: SquirrelIcon },
} satisfies Record<string, { label: string; icon: LucideIcon }>
export type Emblem = keyof typeof EMBLEMS

/** What a team looks like before the player names it. */
export const NEW_TEAM: Team = { name: 'Your team', color: 'acequia', emblem: 'fish' }

export function useTeam() {
  const saved = useQuery({ queryKey: ['team'], queryFn: getTeam })
  return { team: saved.data ?? NEW_TEAM, named: Boolean(saved.data), ready: !saved.isPending }
}
