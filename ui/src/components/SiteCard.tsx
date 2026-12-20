import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { Site } from '@/api/client'
import { downloadsOf, getSiteRecord, recordId, siteRecordPath } from '@/api/records'
import { Downloads } from '@/components/data/Downloads'
import { Skeleton } from '@/components/ui/skeleton'
import { formatWeek, SITE_TYPES, SOURCE_LABELS } from '@/sites'

const UNITS: Record<string, string> = { ft: 'feet', in: 'inches', 'acre-ft': 'acre-feet' }

/** Who measures a site, what, and since when, from its record in the catalog. */
export function SiteCard({ site }: { site: Site }) {
  const record = useQuery({
    queryKey: ['record', recordId(site)],
    queryFn: () => getSiteRecord(site),
    staleTime: 10 * 60_000,
    retry: false,
  })
  if (record.isPending) return <Skeleton aria-label="Loading the site's record" className="h-32" />
  const about = record.data?.properties
  const began = record.data?.time?.interval[0]
  const source = record.data?.links.find(({ rel }) => rel === 'about')

  const downloads = record.data ? downloadsOf(record.data) : []

  return (
    <section aria-label="About this site" className="flex flex-col gap-3 text-sm">
      {about && <p>{about.description}</p>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <Fact name="Measured by">{about?.provider ?? SOURCE_LABELS[site.source]}</Fact>
        <Fact name="Measures">
          {about?.parameter ?? SITE_TYPES[site.site_type].measures}, in{' '}
          {UNITS[site.unit] ?? site.unit}
        </Fact>
        {record.isSuccess && (
          <Fact name="Readings online since">{began ? formatWeek(began) : 'Not published'}</Fact>
        )}
        {about?.river_basin && <Fact name="River basin">{about.river_basin}</Fact>}
        {about?.groundwater_basin && (
          <Fact name="Groundwater basin">{about.groundwater_basin}</Fact>
        )}
        {about?.aquifer && <Fact name="On the aquifer map">{about.aquifer}</Fact>}
        {about?.drought && <Fact name="Drought there now">{about.drought}</Fact>}
        <Fact name="Site ID">{site.source_id}</Fact>
        {downloads.length > 0 && (
          <Fact name="Readings to download">
            <Downloads files={downloads} name={about?.title ?? site.name} />
          </Fact>
        )}
      </dl>
      <p className="flex flex-wrap gap-x-4 gap-y-1">
        <Out href={source?.href ?? site.url}>Open at the source</Out>
        {record.isSuccess && <Out href={siteRecordPath(site)}>Open its record</Out>}
      </p>
    </section>
  )
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  )
}

function Out({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-primary underline underline-offset-4"
    >
      {children}
    </a>
  )
}
