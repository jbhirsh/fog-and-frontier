import type { Activity } from '../data/types';
import { apolloClient } from './apolloClient';
import { CHECK_DUPLICATE_QUERY } from './gqlDocs';

// Saved look-alikes of a new activity (#17). A 'high' one (same name within 500 m)
// blocks saving until confirmed different; 'possible' only warns.
export type DuplicateMatch = {
  id: string;
  name: string;
  city: string;
  distanceMeters: number;
  confidence: 'high' | 'possible';
};

export async function checkDuplicates(activity: Activity): Promise<DuplicateMatch[]> {
  const { data } = await apolloClient.query({
    query: CHECK_DUPLICATE_QUERY,
    variables: {
      name: activity.name,
      lat: activity.location.coords.lat,
      lng: activity.location.coords.lng,
    },
    fetchPolicy: 'network-only',
  });
  return (data?.checkDuplicate ?? []).map((m) => ({
    id: m.id,
    name: m.name,
    city: m.city,
    distanceMeters: m.distanceMeters,
    confidence: m.confidence,
  }));
}

/**
 * Unacknowledged high matches (#17). "Save anyway" covers those on screen; new
 * ones hold the save.
 */
export function unacknowledgedHigh(
  found: readonly DuplicateMatch[],
  acknowledged: readonly string[],
): DuplicateMatch[] {
  return found.filter((m) => m.confidence === 'high' && !acknowledged.includes(m.id));
}
