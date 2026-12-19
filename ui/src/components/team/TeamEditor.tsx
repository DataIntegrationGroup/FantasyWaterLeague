import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type CSSProperties, useState } from 'react'
import { saveTeam, type Team } from '@/api/client'
import { TeamBadge } from '@/components/team/TeamBadge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { EMBLEMS, type Emblem, TEAM_COLORS, type TeamColor } from '@/team'

type Props = { team: Team; named: boolean; open: boolean; onClose: () => void }

export function TeamEditor({ team, named, open, onClose }: Props) {
  return (
    <Sheet open={open} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{named ? 'Edit your team' : 'Name your team'}</SheetTitle>
          <SheetDescription>The color follows you through the game.</SheetDescription>
        </SheetHeader>
        <TeamForm team={named ? team : { ...team, name: '' }} onSaved={onClose} />
      </SheetContent>
    </Sheet>
  )
}

function TeamForm({ team, onSaved }: { team: Team; onSaved: () => void }) {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState(team)
  const save = useMutation({
    mutationFn: () => saveTeam({ ...draft, name: draft.name.trim() }),
    onSuccess: (saved) => {
      queryClient.setQueryData(['team'], saved)
      onSaved()
    },
  })

  return (
    <form
      className="flex flex-col gap-6 px-4 pb-4"
      style={{ '--team': TEAM_COLORS[draft.color].value } as CSSProperties}
      onSubmit={(event) => {
        event.preventDefault()
        save.mutate()
      }}
    >
      <div className="flex items-center gap-3 rounded-lg bg-(--team) p-4 text-white">
        <TeamBadge team={draft} className="size-14" />
        <span className="min-w-0 truncate font-heading text-xl font-semibold">
          {draft.name.trim() || 'Your team'}
        </span>
      </div>
      <Field>
        <FieldLabel htmlFor="team-name">Name</FieldLabel>
        <Input
          id="team-name"
          maxLength={30}
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        />
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-medium">Color</legend>
        <div className="flex flex-wrap gap-2">
          {Object.entries(TEAM_COLORS).map(([color, { label, value }]) => (
            <label
              key={color}
              title={label}
              className="relative size-10 cursor-pointer rounded-full ring-offset-2 ring-offset-popover has-checked:ring-2 has-checked:ring-foreground has-focus-visible:outline-3 has-focus-visible:outline-ring"
              style={{ background: value }}
            >
              <input
                type="radio"
                name="color"
                aria-label={label}
                className="absolute inset-0 cursor-pointer opacity-0"
                checked={draft.color === color}
                onChange={() => setDraft({ ...draft, color: color as TeamColor })}
              />
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-medium">Emblem</legend>
        <div className="flex flex-wrap gap-2">
          {Object.entries(EMBLEMS).map(([emblem, { label, icon: Icon }]) => (
            <label
              key={emblem}
              title={label}
              className="relative flex size-12 cursor-pointer items-center justify-center rounded-lg border has-checked:border-transparent has-checked:bg-(--team) has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-ring"
            >
              <Icon aria-hidden="true" className="size-6" strokeWidth={1.75} />
              <input
                type="radio"
                name="emblem"
                aria-label={label}
                className="absolute inset-0 cursor-pointer opacity-0"
                checked={draft.emblem === emblem}
                onChange={() => setDraft({ ...draft, emblem: emblem as Emblem })}
              />
            </label>
          ))}
        </div>
      </fieldset>
      {save.isError && (
        <Alert variant="destructive">
          <AlertDescription>Could not save the team. Try again.</AlertDescription>
        </Alert>
      )}
      <Button type="submit" disabled={!draft.name.trim() || save.isPending}>
        Save team
      </Button>
    </form>
  )
}
