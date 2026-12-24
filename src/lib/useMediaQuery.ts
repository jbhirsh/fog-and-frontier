import { useEffect, useState } from 'react';

/**
 * Whether media `query` matches, updating on change. False without
 * `window.matchMedia` (jsdom); client-only, so `window` exists. Picks the split
 * view's default (#93) and skips the hidden map below `lg`.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => matchesQuery(query));

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(query);
    const handler = () => setMatches(mql.matches);
    // Sync immediately in case the query changed between render and effect.
    handler();
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, [query]);

  return matches;
}

function matchesQuery(query: string): boolean {
  if (typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(query).matches;
}
