import type { SiteFeature, SiteType } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { LayerSelector, PointSwatch } from '@/components/ui/layer-selector'
import { ALL_TYPES, SITE_TYPES } from '@/sites'

const MAX_RESULTS = 8
/** The same dot as on the map, where snow stations are rings. */
const swatch = (type: SiteType) => {
  const color = `var(--${SITE_TYPES[type].color})`
  return type === 'snow_station'
    ? { color: 'var(--background)', strokeColor: color }
    : { color, strokeColor: 'var(--background)' }
}

type Props = {
  sites: SiteFeature[]
  matches: SiteFeature[]
  types: SiteType[]
  search: string
  onToggleType: (type: SiteType) => void
  onSearch: (search: string) => void
  onSelect: (siteId: number) => void
  /** On a phone, the layers stay closed until asked for, to leave room for the map. */
  open: boolean
  onToggleOpen: () => void
}

export function SiteFilters(props: Props) {
  const { sites, matches, types, search, onToggleType, onSearch, onSelect, open, onToggleOpen } =
    props
  const options = ALL_TYPES.map((type) => {
    const count = sites.filter((site) => site.properties.site_type === type).length
    return { id: type, title: `${SITE_TYPES[type].label} (${count})`, style: swatch(type) }
  })

  return (
    <div className="flex flex-col gap-4 rounded-lg border bg-card p-4 shadow-sm">
      <Input
        type="search"
        aria-label="Find a site"
        placeholder="Find a site by name or ID"
        value={search}
        onChange={(event) => onSearch(event.target.value)}
      />
      {search.trim() && (
        <ul aria-label="Matching sites" className="flex flex-col">
          {matches.slice(0, MAX_RESULTS).map(({ id, properties }) => (
            <li key={id}>
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={() => onSelect(id)}
              >
                <PointSwatch point={swatch(properties.site_type)} />
                <span className="truncate">{properties.name}</span>
              </Button>
            </li>
          ))}
          <li className="px-2.5 pt-1 text-xs text-muted-foreground">
            {matches.length === 0
              ? 'No sites match'
              : matches.length > MAX_RESULTS
                ? `${matches.length - MAX_RESULTS} more on the map`
                : null}
          </li>
        </ul>
      )}
      <Button
        variant="outline"
        size="sm"
        className="sm:hidden"
        aria-expanded={open}
        onClick={onToggleOpen}
      >
        {open ? 'Hide layers' : 'Choose layers'}
      </Button>
      <div className={open ? '' : 'max-sm:hidden'}>
        <LayerSelector
          aria-label="Site types"
          options={options}
          value={types}
          onToggle={(id) => onToggleType(id as SiteType)}
        />
      </div>
    </div>
  )
}
