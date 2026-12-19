import { Badge } from '@/components/ui/badge'

export type BetStatus = 'Open' | 'Won' | 'Lost'

export function BetBadge({ status }: { status: BetStatus }) {
  return (
    <Badge
      key={status}
      variant="outline"
      className={
        status === 'Won'
          ? 'animate-in border-transparent bg-success text-success-foreground duration-300 zoom-in-50 motion-reduce:animate-none'
          : ''
      }
    >
      {status}
    </Badge>
  )
}
