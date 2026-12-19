import { useQuery } from '@tanstack/react-query'
import { SearchIcon } from 'lucide-react'
import { Link } from 'react-router'
import { getHunts } from '@/api/client'
import { Button } from '@/components/ui/button'

/** The week's hunt, on the home page. */
export function HuntBanner() {
  const hunts = useQuery({ queryKey: ['hunts'], queryFn: getHunts })
  const weekly = hunts.data?.find((hunt) => hunt.week)
  if (!weekly) return null
  const [first] = weekly.clues
  const started = first.status !== 'open' || first.hint !== null || first.guesses.length > 0
  return (
    <section className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border p-5">
      <SearchIcon aria-hidden="true" className="size-8 shrink-0 text-(--team)" />
      <div className="min-w-56 flex-1">
        <h3 className="font-heading text-xl font-semibold">This week's scavenger hunt</h3>
        <p className="text-sm text-muted-foreground">
          {weekly.finished
            ? `You earned ${weekly.points} points. A new hunt comes out Monday at 5 PM.`
            : started
              ? `You're on clue ${weekly.clues.length} of ${weekly.total_clues}, with ${weekly.points} points.`
              : `${weekly.total_clues} clues about real water sites, solved on the map. Everyone gets the same ones.`}
        </p>
      </div>
      <Button
        variant="outline"
        size="lg"
        nativeButton={false}
        render={<Link to={weekly.finished ? '/hunt' : `/hunt/${weekly.id}`} />}
      >
        {weekly.finished ? 'Play another' : started ? 'Keep hunting' : 'Start hunting'}
      </Button>
    </section>
  )
}
