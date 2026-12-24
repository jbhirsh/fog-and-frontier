import { useEffect, useRef } from 'react';

/**
 * Calls `onRestore` on a back-forward cache restore (Back from sign-in), so
 * "Opening…" stands down.
 */
export function useOnPageRestore(onRestore: () => void): void {
  const latest = useRef(onRestore);
  useEffect(() => {
    latest.current = onRestore;
  });
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) latest.current();
    };
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  }, []);
}
