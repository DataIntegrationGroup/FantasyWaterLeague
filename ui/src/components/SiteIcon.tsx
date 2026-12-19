import type { SiteType } from '@/api/client'
import { SITE_TYPES } from '@/sites'

/** What kind of site it is, in the color it has on the map. */
export function SiteIcon({ type, className = 'size-8' }: { type: SiteType; className?: string }) {
  const { icon: Icon, color, one } = SITE_TYPES[type]
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-md ${className}`}
      style={{
        color: `var(--${color})`,
        background: `color-mix(in oklab, var(--${color}) 16%, transparent)`,
      }}
    >
      <Icon role="img" aria-label={one} className="size-[60%]" />
    </span>
  )
}
