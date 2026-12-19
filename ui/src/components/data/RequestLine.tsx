import { ExternalLinkIcon } from 'lucide-react'

/** The STAC request behind what is on the page, to open or copy. */
export function RequestLine({ url }: { url: string }) {
  return (
    <section aria-label="API request" className="rounded-lg bg-muted p-3 text-sm">
      <p className="text-muted-foreground">
        This comes from a public STAC API that any tool can use. The request:
      </p>
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="mt-1 inline-flex items-start gap-1.5 break-all text-primary underline underline-offset-4"
      >
        {url}
        <ExternalLinkIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      </a>
    </section>
  )
}
