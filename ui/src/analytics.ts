import posthog, { type CaptureResult, type Properties } from 'posthog-js'

/** Sends page views and errors to PostHog. Off unless VITE_POSTHOG_KEY is set. */
export function startAnalytics() {
  const key = import.meta.env.VITE_POSTHOG_KEY
  if (!key) return
  posthog.init(key, {
    api_host: import.meta.env.VITE_POSTHOG_HOST ?? 'https://us.i.posthog.com',
    // The pages are one document, so each route change counts as a view.
    capture_pageview: 'history_change',
    capture_exceptions: true,
    // Not needed, and clicks and recordings could pick up who is playing.
    autocapture: false,
    disable_session_recording: true,
    // Feature flags aren't used, and their requests skip before_send.
    advanced_disable_flags: true,
    before_send: (event) => event && withoutQueries(event),
  })
}

/** Cuts the query off every address: after sign-in it holds a one-time login code. */
export function withoutQueries(event: CaptureResult): CaptureResult {
  return {
    ...event,
    properties: cutQueries(event.properties),
    $set: event.$set && cutQueries(event.$set),
    $set_once: event.$set_once && cutQueries(event.$set_once),
  }
}

function cutQueries(properties: Properties): Properties {
  return Object.fromEntries(
    Object.entries(properties).map(([name, value]) => [
      name,
      typeof value === 'string' && /^https?:/.test(value) ? value.replace(/[?#].*$/, '') : value,
    ]),
  )
}
