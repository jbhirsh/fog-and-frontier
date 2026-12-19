import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// useUserActivities pulls /api/activities once on mount. In tests we don't
// hit the network — stub fetch to reject so the catch path keeps whatever the
// test seeded into localStorage. Individual tests can override via vi.stubGlobal.
vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

// jsdom 31.3 added window.matchMedia, which answers for a 1024px-wide window,
// so every `(min-width: …)` query up to lg matched and the suite saw a desktop.
// The tests are written phone first, against a jsdom with no matchMedia, and
// stub one where they want another screen (`./matchMedia.ts`): take jsdom's away
// so each test starts from that phone again. A plain property, not a stub, so
// vi.unstubAllGlobals() restores this rather than jsdom's.
Object.defineProperty(window, 'matchMedia', {
  value: undefined,
  writable: true,
  configurable: true,
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});
