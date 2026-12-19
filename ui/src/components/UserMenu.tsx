import { UserIcon } from 'lucide-react'
import { useContext } from 'react'
import { AuthContext } from 'react-oidc-context'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

/** Who is signed in, and the way out. Hidden when login is off. */
export function UserMenu() {
  const auth = useContext(AuthContext)
  if (!auth?.user) return null
  const { name, preferred_username, email } = auth.user.profile

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="icon" />}>
        <UserIcon />
        <span className="sr-only">Account</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            {name ?? preferred_username ?? email ?? 'Signed in'}
          </DropdownMenuLabel>
          <DropdownMenuItem onClick={() => auth.removeUser()}>Sign out</DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
