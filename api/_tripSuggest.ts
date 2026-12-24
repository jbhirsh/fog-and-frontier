// Trip suggestions (#78) without Gemini calls: the compact activity view it ranks
// from and the check of its answer. Kept out of gemini.ts for direct unit and
// mutation tests.

export const MAX_TRIP_SUGGESTIONS = 12;

/** The compact view of an activity Gemini ranks from. */
export interface TripCandidate {
  id: string;
  name: string;
  category: string;
  region: string;
  city: string;
  shortDescription: string;
  duration: string;
  difficulty?: string | null;
  dogFriendly?: boolean | null;
}

export interface TripPick {
  activityId: string;
  reason: string;
}

/** A parsed catalog activity, as the catalog read returns it. */
export function toCandidate(a: Record<string, unknown>): TripCandidate {
  const location = a.location as { city: string };
  return {
    id: a.id as string,
    name: a.name as string,
    category: a.category as string,
    region: a.region as string,
    city: location.city,
    shortDescription: a.shortDescription as string,
    duration: a.duration as string,
    difficulty: (a.difficulty as string | null | undefined) ?? null,
    dogFriendly: (a.dogFriendly as boolean | null | undefined) ?? null,
  };
}

/**
 * Gemini's real picks only: ids from `candidates` (excluding the trip's), once each,
 * at most MAX_TRIP_SUGGESTIONS, with reasons. Neither request nor catalog text can
 * add invented activities.
 */
export function keepTripPicks(raw: unknown, candidates: readonly TripCandidate[]): TripPick[] {
  const list = (raw as { suggestions?: unknown } | null)?.suggestions;
  if (!Array.isArray(list)) return [];
  const known = new Set(candidates.map((c) => c.id));
  const picks: TripPick[] = [];
  for (const entry of list as unknown[]) {
    const item = (entry ?? {}) as { activityId?: unknown; reason?: unknown };
    // Only the candidates' own (string) ids get through.
    const id = item.activityId as string;
    if (!known.has(id) || picks.some((p) => p.activityId === id)) continue;
    picks.push({
      activityId: id,
      reason: typeof item.reason === 'string' ? item.reason.trim() : '',
    });
    if (picks.length === MAX_TRIP_SUGGESTIONS) break;
  }
  return picks;
}
