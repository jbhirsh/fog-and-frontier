import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// useUserActivities pulls /api/activities once on mount. In tests we don't
// hit the network — stub fetch to reject so the catch path keeps whatever the
// test seeded into localStorage. Individual tests can override via vi.stubGlobal.
vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

// jsdom 31.3 began defining window.matchMedia (matching min-width queries
// against its 1024px window, so every test rendered the desktop layout). The
// tests were written for jsdom without it; they stub it where they need it.
Reflect.deleteProperty(window, 'matchMedia');

afterEach(() => {
  cleanup();
  localStorage.clear();
});
