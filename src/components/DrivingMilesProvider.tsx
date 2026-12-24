import { useMemo, type ReactNode } from 'react';
import { useQuery } from '@apollo/client/react';
import { DRIVING_MILES_QUERY } from '../lib/gqlDocs';
import { useDistanceOrigin } from '../lib/distanceOrigin';
import { DrivingMilesCtx, NO_DRIVING_MILES, coarse, toDrivingMiles } from '../lib/drivingMiles';

/**
 * Fetches road miles from the origin (#66); straight-line until then or if
 * routing fails. Sends only a ~1 km origin. `no-cache`: each origin's answer is
 * fetched once per load, and origins can't overwrite each other.
 */
export function DrivingMilesProvider({ children }: { children: ReactNode }) {
  const origin = useDistanceOrigin();
  const { data } = useQuery(DRIVING_MILES_QUERY, {
    variables: { lat: coarse(origin.coords.lat), lng: coarse(origin.coords.lng) },
    fetchPolicy: 'no-cache',
  });
  const driving = useMemo(() => (data ? toDrivingMiles(data.drivingMiles) : NO_DRIVING_MILES), [data]);
  return <DrivingMilesCtx.Provider value={driving}>{children}</DrivingMilesCtx.Provider>;
}
