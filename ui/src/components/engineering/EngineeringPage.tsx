import { useQuery } from '@tanstack/react-query'
import { CloudIcon, LaptopIcon, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { getIngestionStatus, type SourceName, type SourceStatus } from '@/api/client'
import { SignInSequence, StepsToPoints, TableMap } from '@/components/engineering/figures'
import { SystemMap } from '@/components/engineering/SystemMap'
import { Figure, Guide, Section, Text } from '@/components/Guide'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { EXAMPLE } from '@/scoring'
import { formatTime, SOURCE_LABELS } from '@/sites'

const CONTENTS: [string, string][] = [
  ['system', 'The whole system'],
  ['readings', 'Getting readings'],
  ['points', 'Readings to points'],
  ['tables', 'The database'],
  ['sign-in', 'Signing in'],
  ['records', 'Finding things'],
  ['areas', 'What is where'],
  ['series', 'Readings over time'],
  ['files', 'Open files'],
  ['running', 'Where it runs'],
  ['checks', 'Checks'],
]

const REPOSITORY = 'https://github.com/DataIntegrationGroup/FantasyWaterLeague'

/** How the league is built. Update it when the parts it describes change. */
export function EngineeringPage() {
  return (
    <Guide
      title="How it works"
      intro="The league is a game, and a working example of how Data Services collects, stores and shares water data."
      contents={CONTENTS}
    >
      <Section id="system" title="The whole system">
        <Text>Data moves from top to bottom. Pick a part to see what it does.</Text>
        <Figure caption="Two paths leave the database. The game goes through its own API, and the files go out through an open catalog.">
          <SystemMap />
        </Figure>
      </Section>

      <Section id="readings" title="Getting readings">
        <Text>
          Every pull starts a little before the last good one ended, because sources correct their
          readings and volunteers file late. A reading that is already saved is only written again
          if it changed, so pulling twice does no harm.
        </Text>
        <Figure caption="The newest pull of readings from each source, as this server recorded it.">
          <LastPulls />
        </Figure>
      </Section>

      <Section id="points" title="From readings to points">
        <Text>
          A gauge can send over a thousand readings in a week. The game boils them down to forty
          steps of three hours, and keeps the first, lowest and highest reading and the total. That
          is enough to score a week, draw its chart and play it back.
        </Text>
        <Figure
          caption={`The ${EXAMPLE.site}, week of July 6, 2026. The score follows the highest water so far, so it never falls.`}
        >
          <StepsToPoints />
        </Figure>
        <Text>
          The database stores measurements, not points. If a scoring rule changes, nothing has to be
          loaded again.
        </Text>
      </Section>

      <Section id="tables" title="The database">
        <Figure caption="The main tables. An arrow means “belongs to”. Almost everything belongs to a site.">
          <TableMap />
        </Figure>
        <Text>
          One place that measures both a stream and rain is two sites, because each scores on its
          own. Sites are never deleted, so old seasons keep theirs after a gauge is retired.
        </Text>
      </Section>

      <Section id="sign-in" title="Signing in">
        <Text>
          Players sign in with Authentik, the login service. The game never sees a password. It gets
          a signed token, and checks the signature, who it was made for, and when it expires.
        </Text>
        <Figure caption="Read it from top to bottom. The API keeps the signing keys, so step 5 only happens now and then.">
          <SignInSequence />
        </Figure>
        <Text>
          Login can only be switched off on a developer's own computer. Anywhere else, the API
          refuses to start without it.
        </Text>
      </Section>

      <Section id="records" title="Finding things">
        <Text>
          Every site, past week and finished season has a record: a short description with a place,
          a time and links. They follow OGC API Records, an open standard, so a tool that knows the
          standard can search ours without learning anything about the league. Turn on “Show query”
          in the site picker to see the request it sends.
        </Text>
        <Figure caption="The parts of one search. Leave any out, and it looks wider.">
          <Parts path="/ogcapi/collections/sites/items?" parts={SEARCH_PARTS} />
        </Figure>
        <Text>
          Each record links to its file. You can also read the{' '}
          <a
            href="/ogcapi/collections?f=html"
            target="_blank"
            rel="noreferrer"
            className="text-primary underline underline-offset-4"
          >
            catalog's own pages
          </a>
          .
        </Text>
      </Section>

      <Section id="areas" title="What is where">
        <Text>
          The State Engineer's maps of river basins, groundwater basins and aquifers are in the
          database too, with the weekly map from the U.S. Drought Monitor. PostGIS compares each
          site's position with every shape, so a site's record can name its basins and say how dry
          it is there. Basins and aquifers have records of their own, which link to the sites in
          them.
        </Text>
        <Text>
          To see them, pick one under “Show under the sites” on the{' '}
          <InternalLink to="/sites">map</InternalLink>.
        </Text>
      </Section>

      <Section id="series" title="Readings over time">
        <Text>
          Every kind of site has a collection of time series that follows OGC API Environmental Data
          Retrieval, another open standard. You can ask for one site, a box or any polygon, over any
          time. The long charts for reservoirs and snow stations on the map are drawn from it.
        </Text>
        <Figure caption="The parts of one request, for a hundred years of Elephant Butte.">
          <Parts path="/ogcapi/collections/reservoirs/locations/" parts={SERIES_PARTS} />
        </Figure>
      </Section>

      <Section id="files" title="Open files">
        <Text>
          Each site's readings, each past week and each drought map are also published as
          GeoParquet, for maps and notebooks, and as CSV, for spreadsheets. A STAC catalog lists
          them, and describes every column in them. You can open any of them on the{' '}
          <InternalLink to="/data">Data page</InternalLink>.
        </Text>
        <Figure caption="The catalog only says where a file is. The file itself comes straight from storage.">
          <FileSteps />
        </Figure>
      </Section>

      <Section id="running" title="Where it runs">
        <Figure caption="Terraform describes everything the league has in Google Cloud, so the setup can be reviewed, repeated and changed like code.">
          <div className="grid gap-6 sm:grid-cols-2">
            <Place icon={CloudIcon} title="Online, in Google Cloud">
              <li>The STAC catalog, on Cloud Run</li>
              <li>The public files, in Cloud Storage</li>
              <li>The database, on Cloud SQL</li>
              <li>A job that pulls data and writes files, started by hand</li>
            </Place>
            <Place icon={LaptopIcon} title="Not online yet">
              <li>The game API, with the records catalog inside it</li>
              <li>These web pages</li>
              <li>The hourly pull</li>
              <li>For now, Docker Compose runs them on a developer's computer</li>
            </Place>
          </div>
        </Figure>
      </Section>

      <Section id="checks" title="Checks">
        <Text>Every change to the main branch goes through three sets of checks on GitHub.</Text>
        <Figure caption="They run side by side, and each starts from a clean machine.">
          <ul className="grid gap-6 sm:grid-cols-3">
            <Check title="API">
              Formatting, migrations, then tests against a real PostGIS database
            </Check>
            <Check title="Web pages">Formatting, types, tests, then a full build</Check>
            <Check title="Cloud setup">Formatting, then Terraform checks that it's valid</Check>
          </ul>
        </Figure>
        <Text>
          Errors and page views can go to PostHog. It doesn't record clicks or sessions. The code is
          in the{' '}
          <a
            href={REPOSITORY}
            target="_blank"
            rel="noreferrer"
            className="text-primary underline underline-offset-4"
          >
            GitHub repository
          </a>
          , and the rules of the game are on the <InternalLink to="/help">help page</InternalLink>.
        </Text>
      </Section>
    </Guide>
  )
}

function InternalLink({ to, children }: { to: string; children: string }) {
  return (
    <Link to={to} className="text-primary underline underline-offset-4">
      {children}
    </Link>
  )
}

const STATUS: Record<SourceStatus['status'], string> = {
  running: 'Running',
  succeeded: 'Worked',
  failed: 'Failed',
}
const RHYTHM: Record<SourceName, string> = {
  usgs: 'Reads every 5 to 60 minutes',
  nws: 'Reads hourly',
  cocorahs: 'Reads daily',
  ocotillo: 'Measured once or twice a year',
  snotel: 'Reads daily',
  usace: 'Reads daily',
  usbr: 'Reads daily',
}

function LastPulls() {
  const status = useQuery({ queryKey: ['ingestion-status'], queryFn: getIngestionStatus })
  if (status.isPending) return <Skeleton aria-label="Loading the last pulls" className="h-48" />
  if (status.isError) return <p className="text-sm">Could not load the last pulls.</p>
  const pulls = status.data.filter(({ kind }) => kind === 'observations')
  if (pulls.length === 0) return <p className="text-sm">Nothing has been pulled yet.</p>
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Source</TableHead>
          <TableHead>Last pull</TableHead>
          <TableHead>Result</TableHead>
          <TableHead className="text-right">New or changed</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {pulls.map((pull) => (
          <TableRow key={pull.source}>
            <TableCell>
              <span className="block font-medium">{SOURCE_LABELS[pull.source]}</span>
              <span className="text-muted-foreground">{RHYTHM[pull.source]}</span>
            </TableCell>
            <TableCell>{formatTime(pull.started_at)}</TableCell>
            <TableCell>{STATUS[pull.status]}</TableCell>
            <TableCell className="text-right tabular-nums">
              {pull.row_count.toLocaleString()}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

const SEARCH_PARTS = [
  ['type=stream_gauge', 'Only streams'],
  ['q=pecos river', 'With these words in the name, description or keywords'],
  ['bbox=-106.2,34.6,-103,37.1', 'Inside this box: west, south, east, north'],
  ['datetime=2010-01-01', 'Already had readings on this day'],
]

const SERIES_PARTS = [
  ['usbr-323-reservoir', 'The site, by the ID in its record'],
  ['?datetime=1915-01-01/2015-01-01', 'From one day to another. Leave a side as .. for no limit'],
]

function Parts({ path, parts }: { path: string; parts: string[][] }) {
  return (
    <div className="flex flex-col gap-4 text-sm">
      <p className="break-all">
        <code>{path}</code>
      </p>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[auto_1fr]">
        {parts.map(([part, meaning]) => (
          <div key={part} className="contents">
            <dt className="break-all">
              <code>{part}</code>
            </dt>
            <dd className="text-muted-foreground">{meaning}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

const FILE_STEPS = [
  ['Ask', '“Which files cover July 2026?”', 'Your tool to the STAC API'],
  ['Find', 'A list of matching weeks, each with links', 'STAC API to your tool'],
  ['Get', 'The GeoParquet or CSV file', 'Cloud Storage to your tool'],
]

function FileSteps() {
  return (
    <ol className="grid gap-5 sm:grid-cols-3">
      {FILE_STEPS.map(([title, what, way], index) => (
        <li key={title} className="flex gap-3 sm:flex-col">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-(--team) text-sm font-semibold text-white">
            {index + 1}
          </span>
          <div>
            <p className="font-medium">{title}</p>
            <p className="text-sm">{what}</p>
            <p className="text-sm text-muted-foreground">{way}</p>
          </div>
        </li>
      ))}
    </ol>
  )
}

function Place({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon
  title: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-center gap-2 font-medium">
        <Icon aria-hidden="true" className="size-5 text-primary" />
        {title}
      </p>
      <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm marker:text-muted-foreground">
        {children}
      </ul>
    </div>
  )
}

function Check({ title, children }: { title: string; children: string }) {
  return (
    <li>
      <p className="font-medium">{title}</p>
      <p className="text-sm text-muted-foreground">{children}</p>
    </li>
  )
}
