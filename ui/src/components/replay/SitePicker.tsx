import type { ReactNode } from 'react'
import { PickTable, type PoolSite } from '@/components/replay/PickTable'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'

type Props = {
  /** What is being picked. Null closes the sheet. */
  title: string | null
  description: ReactNode
  pool: PoolSite[]
  status: 'pending' | 'error' | 'success'
  week: string
  picked?: Set<number>
  full?: boolean
  onToggle: (siteId: number) => void
  onClose: () => void
}

export function SitePicker(props: Props) {
  const { title, description, pool, status, week, picked = new Set(), full = false } = props
  return (
    <Sheet open={title !== null} onOpenChange={(open) => !open && props.onClose()}>
      <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        <SheetHeader className="border-b">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {status === 'pending' && <Skeleton aria-label="Loading sites" className="h-64" />}
          {status === 'error' && (
            <Alert variant="destructive">
              <AlertDescription>Could not load the sites.</AlertDescription>
            </Alert>
          )}
          {status === 'success' && (
            <PickTable
              pool={pool}
              week={week}
              picked={picked}
              full={full}
              onToggle={props.onToggle}
            />
          )}
        </div>
        <div className="border-t p-4">
          <Button variant="outline" className="w-full" onClick={props.onClose}>
            Back to lineup
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
