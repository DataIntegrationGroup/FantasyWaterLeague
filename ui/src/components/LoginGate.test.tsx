import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { User } from 'oidc-client-ts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getScores } from '@/api/client'
import { LoginGate } from './LoginGate'
import { UserMenu } from './UserMenu'

const AUTHORITY = 'https://auth.example.org/application/o/water-league/'
const LOGIN_ON = { login_required: true, authority: AUTHORITY, client_id: 'water-league' }
const LOGIN_OFF = { login_required: false, authority: null, client_id: null }

function stubApi(config: object, scoresStatus = 200) {
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
    const status = url.endsWith('/scores') ? scoresStatus : 200
    return { ok: status === 200, status, json: async () => config }
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function signIn() {
  const user = new User({
    access_token: 'the-token',
    token_type: 'Bearer',
    profile: {
      sub: 'abc',
      name: 'Pat Player',
      iss: AUTHORITY,
      aud: 'water-league',
      exp: 0,
      iat: 0,
    },
    expires_at: Date.now() / 1000 + 3600,
  })
  sessionStorage.setItem(`oidc.user:${AUTHORITY}:water-league`, user.toStorageString())
}

function renderGate() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <LoginGate>
        <p>The game</p>
        <UserMenu />
      </LoginGate>
    </QueryClientProvider>,
  )
}

describe('LoginGate', () => {
  beforeEach(() => sessionStorage.clear())
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('lets everyone in when login is off', async () => {
    stubApi(LOGIN_OFF)
    renderGate()
    expect(await screen.findByText('The game')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Account' })).not.toBeInTheDocument()
  })

  it('asks for sign-in when login is on', async () => {
    stubApi(LOGIN_ON)
    renderGate()
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.queryByText('The game')).not.toBeInTheDocument()
  })

  it('sends the token with API calls', async () => {
    const fetchMock = stubApi(LOGIN_ON)
    signIn()
    renderGate()
    await screen.findByText('The game')
    await getScores()
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/scores', {
      headers: { Authorization: 'Bearer the-token' },
    })
  })

  it('goes back to sign-in when the API rejects the token', async () => {
    stubApi(LOGIN_ON, 401)
    signIn()
    renderGate()
    await screen.findByText('The game')
    await expect(getScores()).rejects.toThrow('401')
    expect(await screen.findByText('Your session ended. Sign in again.')).toBeInTheDocument()
    expect(screen.queryByText('The game')).not.toBeInTheDocument()
  })

  it('signs out', async () => {
    stubApi(LOGIN_ON)
    signIn()
    renderGate()
    fireEvent.click(await screen.findByRole('button', { name: 'Account' }))
    expect(await screen.findByText('Pat Player')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }))
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    await waitFor(() => expect(sessionStorage).toHaveLength(0))
  })

  it('offers a retry when the API is down', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }))
    renderGate()
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})
