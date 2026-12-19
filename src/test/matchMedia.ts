import { vi } from 'vitest';

// The test setup takes jsdom's window.matchMedia away, so each test starts on a
// phone: this stubs one where a query matches when `matches` says so. Undo with
// vi.unstubAllGlobals().
export function stubMatchMedia(matches: (query: string) => boolean) {
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: matches(query),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
}
