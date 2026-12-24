import { useCallback, useMemo } from 'react';
import { useQuery } from '@apollo/client/react';
import type { Activity } from '../data/types';
import { apolloClient } from './apolloClient';
import { COMPLETED_QUERY, SET_COMPLETED } from './gqlDocs';

// id -> completed override. An entry overrides the activity's baseline
// `completed` flag; absence falls back to the baseline.
export type Overrides = Record<string, boolean>;

export function isEffectivelyCompleted(activity: Activity, overrides: Overrides): boolean {
  return overrides[activity.id] ?? !!activity.completed;
}

// Upsert or remove (`completed === null`) a COMPLETED_QUERY entry. False,
// writing nothing, if uncached: one entry would pose as all.
function writeCompletedEntry(cache: typeof apolloClient.cache, id: string, completed: boolean | null): boolean {
  const existing = cache.readQuery({ query: COMPLETED_QUERY })?.completed;
  if (!existing) return false;
  const filtered = existing.filter((e) => e.id !== id);
  const next = completed === null ? filtered : [...filtered, { __typename: 'CompletedEntry' as const, id, completed }];
  cache.writeQuery({ query: COMPLETED_QUERY, data: { completed: next } });
  return true;
}

export async function setCompleted(id: string, value: boolean | null): Promise<void> {
  // Whether the confirmed result reached the cached list. update runs last with
  // the server response; unset means not written.
  const written: { current?: boolean } = {};
  const { data } = await apolloClient.mutate({
    mutation: SET_COMPLETED,
    variables: { input: { id, value } },
    optimisticResponse: {
      setCompleted: { __typename: 'SetCompletedPayload', id, completed: value },
    },
    update(cache, { data }) {
      const result = data?.setCompleted;
      if (!result) return;
      written.current = writeCompletedEntry(cache, result.id, result.completed);
    },
  });
  const result = data?.setCompleted;
  if (!result || written.current) return;
  // The in-flight first read may predate this mutation. Wait for it (Apollo
  // dedupes; else fresh), then lay the confirmed result over it.
  try {
    await apolloClient.query({
      query: COMPLETED_QUERY,
      fetchPolicy: 'network-only',
    });
  } catch {
    // The list can't be read at all. Nothing is in flight to overwrite it
    // now, so show the saved toggle on its own rather than nothing.
    apolloClient.cache.writeQuery({
      query: COMPLETED_QUERY,
      data: {
        completed:
          result.completed === null || result.completed === undefined
            ? []
            : [
                {
                  __typename: 'CompletedEntry' as const,
                  id: result.id,
                  completed: result.completed,
                },
              ],
      },
    });
    return;
  }
  writeCompletedEntry(apolloClient.cache, result.id, result.completed);
}

// Mirrors the server's completion write-through (transitionTrip to=past), so badges and filters
// update. Unchecked eligible ones get false over stale baselines. Only merges into a cached list
// (writeCompletedEntry).
export function applyCompletionMirror(completed: string[], uncompleted: string[]): void {
  if (completed.length === 0 && uncompleted.length === 0) return;
  const cache = apolloClient.cache;
  const existing = cache.readQuery({ query: COMPLETED_QUERY })?.completed;
  if (existing) {
    const map = new Map<string, boolean>(existing.map((e) => [e.id, e.completed]));
    for (const id of completed) map.set(id, true);
    for (const id of uncompleted) map.set(id, false);
    cache.writeQuery({
      query: COMPLETED_QUERY,
      data: {
        completed: [...map].map(([id, c]) => ({
          __typename: 'CompletedEntry' as const,
          id,
          completed: c,
        })),
      },
    });
  }
  // Also reflect onto the normalized Activity.completed baseline (N5).
  const setActivityCompleted = (id: string, c: boolean) =>
    cache.modify({
      id: cache.identify({ __typename: 'Activity', id }),
      fields: { completed: () => c },
    });
  for (const id of completed) setActivityCompleted(id, true);
  for (const id of uncompleted) setActivityCompleted(id, false);
}

// Cache-first: cache-and-network made each new card refetch
// (catalogReads.test.tsx). setCompleted writes the cache.
export function useOverrides(): Overrides {
  const { data } = useQuery(COMPLETED_QUERY);
  return useMemo(() => {
    const out: Overrides = {};
    for (const e of data?.completed ?? []) out[e.id] = e.completed;
    return out;
  }, [data]);
}

export function useCompleted(activity: Activity) {
  const overrides = useOverrides();
  const completed = isEffectivelyCompleted(activity, overrides);

  const toggle = useCallback(() => {
    const next = !completed;
    const baseline = !!activity.completed;
    // Back to baseline clears the override; otherwise persist the new value.
    void setCompleted(activity.id, next === baseline ? null : next);
  }, [activity.id, activity.completed, completed]);

  return { completed, toggle };
}
