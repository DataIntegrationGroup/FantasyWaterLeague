import { ArrowDownIcon } from 'lucide-react'
import { useState } from 'react'

type Part = { name: string; tech: string; about: string; code?: string }

const PARTS = {
  usgs: {
    name: 'USGS',
    tech: 'OGC API',
    about:
      'Stream gauges, wells and rain gauges across New Mexico, read every 5 to 60 minutes. One request covers the whole state for each kind of site.',
    code: 'api/app/sources/usgs.py',
  },
  ocotillo: {
    name: 'Ocotillo',
    tech: 'OGC API',
    about:
      "The Bureau's own wells, measured by hand once or twice a year. They appear on the map and in hunts. Their long records come from Weaver.",
    code: 'api/app/sources/ocotillo.py',
  },
  nws: {
    name: 'Weather Service',
    tech: 'JSON API',
    about: 'Hourly rain from airport stations that report a working rain sensor.',
    code: 'api/app/sources/nws.py',
  },
  cocorahs: {
    name: 'CoCoRaHS',
    tech: 'JSON export',
    about: 'Daily rain from volunteers, who read their own gauges at about 7 in the morning.',
    code: 'api/app/sources/cocorahs.py',
  },
  snotel: {
    name: 'SNOTEL',
    tech: 'JSON API',
    about: 'Water in the snow at mountain stations, once a day, for the last ten winters.',
    code: 'api/app/sources/snotel.py',
  },
  reservoirs: {
    name: 'Reservoirs',
    tech: 'JSON APIs',
    about:
      'Water stored in six reservoirs, once a day. The Bureau of Reclamation runs five, and the Army Corps of Engineers runs Abiquiu. Elephant Butte goes back to 1915.',
    code: 'api/app/sources/reservoirs.py',
  },
  maps: {
    name: 'Maps',
    tech: 'GeoJSON',
    about:
      "Basins and aquifers from the Office of the State Engineer, refreshed once a month, and each week's U.S. Drought Monitor map.",
    code: 'api/app/areas.py',
  },
  ingest: {
    name: 'Ingestion worker',
    tech: 'Python',
    about:
      'Pulls new readings every hour, the list of sites once a day, and forecasts from NOAA every three hours. Each source is one adapter, so adding a source means adding one file. If one source fails, the others still run.',
    code: 'api/app/ingest.py',
  },
  database: {
    name: 'Database',
    tech: 'PostgreSQL, PostGIS',
    about:
      'Holds sites and their locations, readings, past weeks, forecasts, and what players do. Alembic migrations build its tables.',
    code: 'api/app/models/',
  },
  api: {
    name: 'Game API',
    tech: 'FastAPI',
    about:
      'Applies the rules: lineups, trades, bets, hunts and scores. It checks every move, and it never sends a week the player has not reached.',
    code: 'api/app/routers/',
  },
  exporter: {
    name: 'Exporter',
    tech: 'GeoParquet, CSV',
    about:
      "Writes every site's readings, past week and finished season to a file, then lists the files in the catalog. Files never say whose season it was.",
    code: 'api/app/exports.py',
  },
  catalog: {
    name: 'Data catalog',
    tech: 'STAC API, pgSTAC',
    about:
      'A standard, public API for finding the files by date and place. It can only read. Any STAC tool can use it, and so does the Data page.',
    code: 'stac/',
  },
  records: {
    name: 'Open standards',
    tech: 'OGC APIs, pygeoapi',
    about:
      'Two public APIs. Records is a catalog of every site, basin and data file, searched by words, place and time. Environmental Data Retrieval gives the readings over time. The site picker, the Data page and the long charts use them.',
    code: 'api/app/ogcapi.py',
  },
  pages: {
    name: 'Web pages',
    tech: 'React, TypeScript',
    about:
      'What you are looking at. Built from the Data Services design system, with MapLibre for maps and TanStack Query for loading data.',
    code: 'ui/src/',
  },
} satisfies Record<string, Part>
type PartId = keyof typeof PARTS

/** Every part of the system, in the order data moves through it. Pick one to read about it. */
export function SystemMap() {
  const [chosen, setChosen] = useState<PartId>('ingest')
  const part: Part = PARTS[chosen]
  const box = (id: PartId, className = '') => (
    <button
      type="button"
      aria-pressed={chosen === id}
      onClick={() => setChosen(id)}
      className={`flex min-w-0 flex-col items-center justify-center rounded-md border px-2 py-2.5 text-center text-sm ${
        chosen === id
          ? 'border-(--team) bg-(--team) text-white'
          : 'bg-background hover:border-foreground'
      } ${className}`}
    >
      <span className="font-medium">{PARTS[id].name}</span>
      <span className={`text-xs ${chosen === id ? '' : 'text-muted-foreground'}`}>
        {PARTS[id].tech}
      </span>
    </button>
  )

  return (
    <div className="flex flex-col gap-5">
      <div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {box('usgs')}
          {box('ocotillo')}
          {box('nws')}
          {box('cocorahs')}
          {box('snotel')}
          {box('reservoirs')}
          {box('maps', 'col-span-2')}
        </div>
        <Arrow>new readings, every hour</Arrow>
        {box('ingest', 'w-full')}
        <Arrow>adds and corrects rows</Arrow>
        {box('database', 'w-full')}
        <div className="grid grid-cols-2 gap-x-3">
          <Arrow>scores and moves</Arrow>
          <Arrow>readings, weeks, seasons</Arrow>
          {box('api', 'row-span-5')}
          {box('exporter')}
          <Arrow>files and their records</Arrow>
          {box('catalog')}
          <Arrow>files, joined by sites</Arrow>
          {box('records')}
          <Arrow>JSON, after sign-in</Arrow>
          <Arrow>JSON and files, public</Arrow>
        </div>
        {box('pages', 'w-full')}
      </div>
      <div aria-live="polite" className="min-h-32 border-t pt-4 sm:min-h-28">
        <p className="font-heading text-lg font-semibold">{part.name}</p>
        <p className="max-w-prose text-sm">{part.about}</p>
        {part.code && (
          <p className="mt-1 text-sm text-muted-foreground">
            In the repository: <code>{part.code}</code>
          </p>
        )}
      </div>
    </div>
  )
}

function Arrow({ children }: { children: string }) {
  return (
    <p className="flex items-center justify-center gap-1.5 py-2 text-xs text-muted-foreground">
      <ArrowDownIcon role="img" aria-label="then" className="size-4 shrink-0 text-foreground" />
      {children}
    </p>
  )
}
