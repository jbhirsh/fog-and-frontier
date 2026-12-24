import { useEffect, useState, type ReactNode } from 'react';
import { DistanceOriginCtx, HOME_ORIGIN, localAnswerStore, locateVisitor } from '../lib/distanceOrigin';

/**
 * Asks for location once on load (#66) for all distances below: the visitor's,
 * or home if unavailable.
 */
export function DistanceOriginProvider({ children }: { children: ReactNode }) {
  const [origin, setOrigin] = useState(HOME_ORIGIN);
  useEffect(() => {
    // Geolocation is absent in some browsers (and jsdom); locateVisitor then
    // does nothing. A position landing after unmount is a no-op setState.
    locateVisitor(navigator.geolocation, localAnswerStore, setOrigin, navigator.permissions);
  }, []);
  return <DistanceOriginCtx.Provider value={origin}>{children}</DistanceOriginCtx.Provider>;
}
