type Props = { files: { href: string; format: string }[]; name: string }

/** A link for each format a file comes in. */
export function Downloads({ files, name }: Props) {
  return (
    <span className="flex flex-wrap gap-x-4 gap-y-1">
      {files.map(({ href, format }) => (
        <a
          key={href}
          href={href}
          download
          aria-label={`${format} for ${name}`}
          className="text-primary underline underline-offset-4"
        >
          {format}
        </a>
      ))}
    </span>
  )
}
