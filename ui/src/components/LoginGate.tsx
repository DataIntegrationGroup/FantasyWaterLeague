import { useQuery } from '@tanstack/react-query'
import { type User, UserManager } from 'oidc-client-ts'
import { type ReactNode, useEffect, useState } from 'react'
import { AuthProvider, useAuth } from 'react-oidc-context'
import { type AuthConfig, getAuthConfig, setLogin } from '@/api/client'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty'
import { Spinner } from '@/components/ui/spinner'

/** Shows its children once the player is signed in, or at once if the API has login off. */
export function LoginGate({ children }: { children: ReactNode }) {
  const config = useQuery({
    queryKey: ['auth-config'],
    queryFn: getAuthConfig,
    staleTime: Number.POSITIVE_INFINITY,
  })

  if (config.isPending) return <Loading />
  if (config.isError) {
    return (
      <Screen title="Can't reach the league" description="The API isn't answering.">
        <Button onClick={() => config.refetch()} disabled={config.isFetching}>
          Try again
        </Button>
      </Screen>
    )
  }
  if (!config.data.login_required) return children
  return <RequireLogin config={config.data}>{children}</RequireLogin>
}

function RequireLogin({ config, children }: { config: AuthConfig; children: ReactNode }) {
  const [rejected, setRejected] = useState(false)
  const [userManager] = useState(() => createUserManager(config))

  useEffect(() => {
    setLogin({
      getToken: async () => (await userManager.getUser())?.access_token,
      onRejected: () => {
        setRejected(true)
        userManager.removeUser()
      },
    })
    return () => setLogin(null)
  }, [userManager])

  return (
    <AuthProvider userManager={userManager} onSigninCallback={leaveCallbackUrl}>
      <SignedIn rejected={rejected}>{children}</SignedIn>
    </AuthProvider>
  )
}

function createUserManager({ authority, client_id }: AuthConfig) {
  return new UserManager({
    authority: authority ?? '',
    client_id: client_id ?? '',
    redirect_uri: `${window.location.origin}/callback`,
    // offline_access gets a refresh token, so a session outlives the access token.
    scope: 'openid profile email offline_access',
  })
}

// Drops the one-time login code from the address bar.
function leaveCallbackUrl(_user: User | undefined) {
  window.history.replaceState({}, '', '/')
}

function SignedIn({ rejected, children }: { rejected: boolean; children: ReactNode }) {
  const auth = useAuth()

  if (auth.isAuthenticated) return children
  // Renewing in the background also sets isLoading, so check this second.
  if (auth.isLoading || auth.activeNavigator === 'signinRedirect') return <Loading />

  const problem = auth.error
    ? 'Sign-in did not work. Try again, and tell the league admin if it keeps failing.'
    : rejected && 'Your session ended. Sign in again.'
  return (
    <Screen
      title="Fantasy Water League"
      description="Sign in with your Bureau of Geology account to play."
    >
      {problem && (
        <Alert variant="destructive">
          <AlertDescription>{problem}</AlertDescription>
        </Alert>
      )}
      <Button onClick={() => auth.signinRedirect()}>Sign in</Button>
    </Screen>
  )
}

function Loading() {
  return (
    <main className="flex min-h-svh items-center justify-center">
      <Spinner />
    </main>
  )
}

function Screen(props: { title: string; description: string; children: ReactNode }) {
  return (
    <main className="flex min-h-svh">
      <Empty>
        <EmptyHeader>
          <EmptyTitle>
            <h1>{props.title}</h1>
          </EmptyTitle>
          <EmptyDescription>{props.description}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>{props.children}</EmptyContent>
      </Empty>
    </main>
  )
}
