import '@testing-library/jest-dom/vitest'

// jsdom has no matchMedia; the app shell asks it whether this is a phone.
window.matchMedia = (query) =>
  ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }) as unknown as MediaQueryList
