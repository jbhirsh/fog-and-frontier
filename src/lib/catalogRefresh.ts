import { useEffect } from 'react';
import { apolloClient } from './apolloClient';
import { ACTIVITIES_QUERY, COMPLETED_QUERY } from './gqlDocs';

/** How old the catalog may get before coming back to the app refetches it. */
export const CATALOG_STALE_MS = 5 * 60 * 1000;

/**
 * Cache-first reads would leave an open tab or resumed app stale, and edits
 * could overwrite another owner's. Returning after CATALOG_STALE_MS refetches
 * once.
 */
export function useCatalogRefresh(): void {
  useEffect(() => {
    let readAt = Date.now();
    const onVisible = () => {
      if (document.hidden || Date.now() - readAt < CATALOG_STALE_MS) return;
      readAt = Date.now();
      void apolloClient.refetchQueries({ include: [ACTIVITIES_QUERY, COMPLETED_QUERY] }).catch(() => {});
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
}
