import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// No test reaches the network: fetch rejects unless a test stubs it.
vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

// jsdom 31.3 began defining window.matchMedia (matching min-width queries
// against its 1024px window, so every test rendered the desktop layout). The
// tests were written for jsdom without it; they stub it where they need it.
Reflect.deleteProperty(window, 'matchMedia');

afterEach(() => {
  cleanup();
  localStorage.clear();
});
