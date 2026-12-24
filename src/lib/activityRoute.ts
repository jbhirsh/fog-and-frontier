import { createContext, useCallback, useContext, useLayoutEffect, useRef } from 'react';
import { matchPath, useLocation, useNavigate, type Location } from 'react-router-dom';
import { withContributors } from './useCatalogFilters';

// Permalinks (#86): every activity is /activity/:id. The opener stays rendered
// underneath (history state's "background location"), keeping filters and
// scroll.

export const ACTIVITY_PATH = '/activity/:id';

export function activityPath(id: string): string {
  return `/activity/${encodeURIComponent(id)}`;
}

export function isActivityPath(pathname: string): boolean {
  return matchPath(ACTIVITY_PATH, pathname) !== null;
}

/** History state carried by an activity opened over another page. */
export interface ActivityRouteState {
  /** The page rendered underneath the detail. */
  backgroundLocation: Location;
  /** Activities opened in a row (nearby taps add one), so close can pop them all. */
  depth: number;
  /** Opened from a link straight to an activity, with no page of ours behind it. */
  cold?: boolean;
  /** The browse list it opened from, in order (#64), for previous and next. */
  list?: string[];
}

export function readActivityState(state: unknown): ActivityRouteState | null {
  // Anything but null or undefined destructures; a non-object just lacks the fields.
  if (state == null) return null;
  const { backgroundLocation, depth, cold, list } = state as Partial<ActivityRouteState>;
  if (
    typeof backgroundLocation !== 'object' ||
    backgroundLocation === null ||
    typeof backgroundLocation.pathname !== 'string' ||
    typeof depth !== 'number'
  ) {
    return null;
  }
  const ids = Array.isArray(list) && list.every((id) => typeof id === 'string') ? { list } : {};
  return { backgroundLocation, depth, cold: cold === true, ...ids };
}

/** Where an activity sits in the list it was opened from, and its neighbours. */
export interface ListPosition {
  index: number;
  total: number;
  prev: string | null;
  next: string | null;
}

/**
 * Position in the list, or null: no list, not in it (nearby pick), or one item.
 * No wrap.
 */
export function listPosition(list: readonly string[] | undefined, id: string): ListPosition | null {
  if (!list || list.length < 2) return null;
  const index = list.indexOf(id);
  if (index < 0) return null;
  return {
    index,
    total: list.length,
    prev: index > 0 ? list[index - 1] : null,
    next: index < list.length - 1 ? list[index + 1] : null,
  };
}

/** The catalog, shown behind an activity opened from a link. */
export const CATALOG_LOCATION: Location = {
  pathname: '/',
  search: '',
  hash: '',
  state: null,
  key: 'catalog',
};

/**
 * The page to render underneath, or null when no detail is open over one. A
 * direct link to an activity has no page of ours behind it, so it gets the
 * catalog.
 */
export function backgroundFor(location: Location<unknown>): Location | null {
  const state = readActivityState(location.state);
  if (state) return state.backgroundLocation;
  return isActivityPath(location.pathname) ? CATALOG_LOCATION : null;
}

/**
 * The address bar's location. The background page's useLocation() keeps its old
 * key, so a guard on that would never reopen.
 */
export const AddressLocationContext = createContext<Location<unknown> | null>(null);

/**
 * Opens a permalink over the page. `list` is the browse list (#64), carried
 * over from an open detail.
 */
export function useOpenActivity(): (id: string, list?: readonly string[]) => void {
  const navigate = useNavigate();
  // Only the first open per entry counts: transitions would let a double click
  // push twice, and close stop short. Use the address bar's entry
  // (AddressLocationContext), so opening from behind stacks on the detail.
  const pageLocation: Location<unknown> = useLocation();
  const location = useContext(AddressLocationContext) ?? pageLocation;
  const opened = useRef<string | null>(null);
  useLayoutEffect(() => {
    opened.current = null;
  }, [location.key]);
  return useCallback(
    (id: string, list?: readonly string[]) => {
      if (opened.current === location.key) return;
      opened.current = location.key;
      const current = readActivityState(location.state);
      let state: ActivityRouteState;
      if (current) {
        // From an open detail (nearby or step): same page underneath, deeper.
        state = { ...current, depth: current.depth + 1 };
      } else if (isActivityPath(location.pathname)) {
        state = { backgroundLocation: CATALOG_LOCATION, depth: 1, cold: true };
      } else {
        state = { backgroundLocation: location, depth: 1 };
      }
      if (list) state.list = [...list];
      void navigate(activityPath(id), { state });
    },
    [navigate, location],
  );
}

/**
 * Closes back past all activities to the page underneath; linked arrivals
 * replace with the catalog. Only the first close per entry counts, or a double
 * click or Escape-then-click steps back twice. Stale closes drop.
 */
export function useCloseActivity(): () => void {
  const navigate = useNavigate();
  const location: Location<unknown> = useLocation();
  const live = useRef<string | null>(location.key);
  const closed = useRef<string | null>(null);
  useLayoutEffect(() => {
    live.current = location.key;
    // A new entry, or Forward back onto one closed before: it can close again.
    closed.current = null;
    return () => {
      live.current = null;
    };
  }, [location.key]);
  return useCallback(() => {
    if (live.current !== location.key || closed.current === location.key) return;
    closed.current = location.key;
    const state = readActivityState(location.state);
    if (state && !state.cold) {
      void navigate(-state.depth);
    } else {
      void navigate('/', { replace: true });
    }
  }, [navigate, location]);
}

/**
 * The catalog filtered to a contributor (#9), keeping view and filters if
 * opened over it. Pushes, so Back returns. Only the first call per entry
 * counts.
 */
export function useShowContributor(): (email: string) => void {
  const navigate = useNavigate();
  const location: Location<unknown> = useLocation();
  const shown = useRef<string | null>(null);
  useLayoutEffect(() => {
    shown.current = null;
  }, [location.key]);
  return useCallback(
    (email: string) => {
      if (shown.current === location.key) return;
      shown.current = location.key;
      const below = backgroundFor(location);
      const base = new URLSearchParams(below?.pathname === '/' ? below.search : '');
      void navigate({ pathname: '/', search: `?${withContributors(base, [email]).toString()}` });
    },
    [navigate, location],
  );
}
