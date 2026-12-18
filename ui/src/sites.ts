import type { Site, SiteType, SourceName } from './api/client'

type SiteTypeInfo = {
  label: string
  measures: string
  // A chart token from the design system theme, used on the map and in the legend.
  color: 'chart-1' | 'chart-2' | 'chart-3'
  historyDays: number
}

export const SITE_TYPES: Record<SiteType, SiteTypeInfo> = {
  stream_gauge: {
    label: 'Stream gauges',
    measures: 'Gage height',
    color: 'chart-1',
    historyDays: 7,
  },
  // Bureau wells are measured by hand once or twice a year.
  groundwater_well: {
    label: 'Groundwater wells',
    measures: 'Depth to water',
    color: 'chart-2',
    historyDays: 730,
  },
  rain_gauge: { label: 'Rain gauges', measures: 'Rain', color: 'chart-3', historyDays: 7 },
}

export const ALL_TYPES = Object.keys(SITE_TYPES) as SiteType[]

export const SOURCE_LABELS: Record<SourceName, string> = {
  usgs: 'USGS',
  ocotillo: 'NMBGMR (Ocotillo)',
  nws: 'National Weather Service',
  cocorahs: 'CoCoRaHS',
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
