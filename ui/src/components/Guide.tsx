import { type ReactNode, useEffect } from 'react'
import { useLocation } from 'react-router'

type GuideProps = {
  title: string
  intro: string
  /** The sections, by the id each one has. */
  contents: [id: string, title: string][]
  children: ReactNode
}

/** A long page to read, with links to its sections. */
export function Guide({ title, intro, contents, children }: GuideProps) {
  // A link from another page can name a section, which wasn't there for the browser to find.
  const { hash } = useLocation()
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView?.()
  }, [hash])
  return (
    <article className="mx-auto flex w-full max-w-3xl flex-col gap-14 p-4 pb-16 sm:py-6 sm:pb-20">
      <header className="flex flex-col gap-4">
        <h2 className="font-heading text-3xl font-semibold sm:text-4xl">{title}</h2>
        <p className="max-w-prose text-lg text-muted-foreground">{intro}</p>
        <nav aria-label="On this page">
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {contents.map(([id, name]) => (
              <li key={id}>
                <a href={`#${id}`} className="text-primary underline underline-offset-4">
                  {name}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      {children}
    </article>
  )
}

export function Section({
  id,
  title,
  children,
}: {
  id: string
  title: string
  children: ReactNode
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-4 flex-col gap-4">
      <h3 id={`${id}-title`} className="font-heading text-2xl font-semibold">
        {title}
      </h3>
      {children}
    </section>
  )
}

export function Text({ children }: { children: ReactNode }) {
  return <p className="max-w-prose leading-relaxed">{children}</p>
}

/** A picture and what it shows. */
export function Figure({ caption, children }: { caption: ReactNode; children: ReactNode }) {
  return (
    <figure className="flex flex-col gap-3">
      <div className="rounded-xl border p-4 sm:p-6">{children}</div>
      <figcaption className="max-w-prose text-sm text-muted-foreground">{caption}</figcaption>
    </figure>
  )
}
