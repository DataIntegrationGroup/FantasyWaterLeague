import {
  CloudRainIcon,
  DamIcon,
  DropletIcon,
  type LucideIcon,
  SnowflakeIcon,
  WavesIcon,
} from 'lucide-react'
import type { LineupType, Site, SiteType, SourceName, Swing } from './api/client'

type SiteTypeInfo = {
  label: string
  shortLabel: string
  one: string
  icon: LucideIcon
  measures: string
  // A color token from the theme, used on the map and in the legend.
  color: 'chart-1' | 'chart-2' | 'chart-3' | 'snow' | 'reservoir'
  historyDays: number
}

export const SITE_TYPES: Record<SiteType, SiteTypeInfo> = {
  stream_gauge: {
    label: 'Stream gauges',
    shortLabel: 'Streams',
    one: 'stream',
    icon: WavesIcon,
    measures: 'Gage height',
    color: 'chart-1',
    historyDays: 7,
  },
  // Bureau wells are measured by hand once or twice a year.
  groundwater_well: {
    label: 'Groundwater wells',
    shortLabel: 'Wells',
    one: 'well',
    icon: DropletIcon,
    measures: 'Depth to water',
    color: 'chart-2',
    historyDays: 730,
  },
  rain_gauge: {
    label: 'Rain gauges',
    shortLabel: 'Rain',
    one: 'rain gauge',
    icon: CloudRainIcon,
    measures: 'Rain',
    color: 'chart-3',
    historyDays: 7,
  },
  snow_station: {
    label: 'Snow stations',
    shortLabel: 'Snow',
    one: 'snow station',
    icon: SnowflakeIcon,
    measures: 'Water in the snow',
    color: 'snow',
    historyDays: 14,
  },
  reservoir: {
    label: 'Reservoirs',
    shortLabel: 'Reservoirs',
    one: 'reservoir',
    icon: DamIcon,
    measures: 'Water stored',
    color: 'reservoir',
    historyDays: 14,
  },
}

export const ALL_TYPES = Object.keys(SITE_TYPES) as SiteType[]
/** The kinds a season's lineup is made of. Past weeks are in summer, without the others. */
export const LINEUP_TYPES: LineupType[] = ['stream_gauge', 'groundwater_well', 'rain_gauge']

export const SOURCE_LABELS: Record<SourceName, string> = {
  usgs: 'USGS',
  ocotillo: 'NMBGMR (Ocotillo)',
  nws: 'National Weather Service',
  cocorahs: 'CoCoRaHS',
  snotel: 'NRCS SNOTEL',
  usace: 'Army Corps of Engineers',
  usbr: 'Bureau of Reclamation',
}

export function matchesSearch(site: Site, search: string): boolean {
  const term = search.trim().toLowerCase()
  return site.name.toLowerCase().includes(term) || site.source_id.toLowerCase().includes(term)
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    timeZone: 'America/Denver',
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

export function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    timeZone: 'America/Denver',
    dateStyle: 'medium',
  })
}

/** A calendar date like 2026-07-06, which has no time zone to convert. */
export function formatWeek(date: string): string {
  return new Date(date).toLocaleDateString('en-US', { timeZone: 'UTC', dateStyle: 'medium' })
}

export function formatHour(at: Date): string {
  return at.toLocaleString('en-US', {
    timeZone: 'America/Denver',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
  })
}

/** "2.30 ft" or "414,970 acre-feet" */
export function formatAmount(type: SiteType, value: number): string {
  if (type === 'reservoir') return `${formatNumber(type, value)} acre-feet`
  const unit = type === 'rain_gauge' || type === 'snow_station' ? 'in' : 'ft'
  return `${formatNumber(type, value)} ${unit}`
}

/** The same without its unit. */
export function formatNumber(type: SiteType, value: number): string {
  return type === 'reservoir' ? Math.round(value).toLocaleString('en-US') : value.toFixed(2)
}

/** "Rises 0.12 ft" or "0.30 in of rain" */
export function describeSwing(type: SiteType, { change }: Swing): string {
  const amount = formatAmount(type, change)
  return type === 'rain_gauge' ? `${amount} of rain` : `Rises ${amount}`
}

/** When the game in a past week started: Monday 5 PM. Past weeks are all in summer time. */
export function gameStart(week: string): string {
  return `${week}T17:00:00-06:00`
}

/** The Monday some weeks after another. */
export function addWeeks(monday: string, weeks: number): string {
  const date = new Date(monday)
  date.setUTCDate(date.getUTCDate() + 7 * weeks)
  return date.toISOString().slice(0, 10)
}
