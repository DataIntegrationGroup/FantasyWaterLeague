import type { CaptureResult } from 'posthog-js'
import posthog from 'posthog-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { startAnalytics, withoutQueries } from './analytics'

describe('analytics', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('stays off without a key', () => {
    vi.stubEnv('VITE_POSTHOG_KEY', '')
    const init = vi.spyOn(posthog, 'init')
    startAnalytics()
    expect(init).not.toHaveBeenCalled()
  })

  it('never sends the login code', () => {
    const callback = 'https://league.test/callback?code=secret&state=1'
    const event = withoutQueries({
      uuid: '1',
      event: '$pageview',
      properties: { $current_url: callback, $session_entry_url: callback, title: 'League?' },
      $set_once: { $initial_current_url: callback },
    } as CaptureResult)
    expect(JSON.stringify(event)).not.toContain('secret')
    expect(event.properties.$current_url).toBe('https://league.test/callback')
    expect(event.properties.title).toBe('League?')
  })
})
