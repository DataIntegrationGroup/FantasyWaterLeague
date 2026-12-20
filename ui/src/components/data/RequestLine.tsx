import { ExternalLinkIcon } from 'lucide-react'
import { fullAddress } from '@/api/records'

const APIS = {
  STAC: 'a public STAC API',
  'OGC Records': 'an open OGC API of Records',
  'OGC EDR': 'an open OGC API for environmental data',
}

/** The request behind what is on the page, to open or copy. */
export function RequestLine({ url, api }: { url: string; api: keyof typeof APIS }) {
  const address = url.startsWith('/') ? fullAddress(url) : url
  return (
    <section aria-label="API request" className="rounded-lg bg-muted p-3 text-sm">
      <p className="text-muted-foreground">
        This comes from {APIS[api]} that any tool can use. The request:
      </p>
      <a
        href={address}
        target="_blank"
        rel="noreferrer"
        className="mt-1 inline-flex items-start gap-1.5 break-all text-primary underline underline-offset-4"
      >
        {address}
        <ExternalLinkIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      </a>
    </section>
  )
}
