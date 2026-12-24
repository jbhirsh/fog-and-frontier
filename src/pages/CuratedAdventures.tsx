import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useSearchParams, type Location } from 'react-router-dom';
import { useDistanceOrigin } from '../lib/distanceOrigin';
import { useDrivingMiles } from '../lib/drivingMiles';
import { ActivityCard, type ParkStack } from '../components/ActivityCard';
import { ActivityMap } from '../components/ActivityMap';
import { PinCard } from '../components/PinCard';
import { AddActivity } from '../components/AddActivity';
import { AddToTripDialog } from '../components/AddToTripDialog';
import { AddToTripDropdown } from '../components/AddToTripDropdown';
import { BottomSheet } from '../components/BottomSheet';
import { CompactFilters } from '../components/CompactFilters';
import { InlineError } from '../components/InlineError';
import { ParkSection } from '../components/ParkSection';
import { PendingSuggestions } from '../components/PendingSuggestions';
import { ViewModeToggle } from '../components/ViewModeToggle';
import type { ViewMode } from '../components/ViewModeToggle';
import { isViewMode } from '../lib/viewMode';
import type { SheetSnap } from '../lib/bottomSheetSnap';
import type { Activity } from '../data/types';
import {
  CONTRIBUTORS_PARAM,
  contributorOptions,
  parseContributors,
  readCompletedOnly,
  useCatalogFilters,
  withCompletedOnly,
  withContributors,
} from '../lib/useCatalogFilters';
import { filterByBounds, type MapBounds } from '../lib/mapBounds';
import { useMediaQuery } from '../lib/useMediaQuery';
import { useRevealedCount, useWhenVisible } from '../lib/useRevealedCount';
import { useOpenActivity } from '../lib/activityRoute';
import { useUserActivities } from '../lib/userActivities';
import { useOverrides } from '../lib/userCompleted';
import { useOwner } from '../lib/useOwner';
import { usePendingSuggestions } from '../lib/suggestions';
import { addActivityToTrip } from '../lib/userTrips';
import { glyphBleed } from '../lib/iconMetrics';
import { useHeaderSlot } from '../lib/headerSlot';
import { nestUnderParks, parkBarId, parkSectionId, type Nested } from '../lib/parks';

/** The park whose hikes and stops are open below its row (#269). */
interface OpenPark {
  id: string;
  held: Activity[];
}
import { rowEnd, useGridColumns } from '../lib/useGridColumns';
import { type FilterValues } from '../lib/catalogFilterOptions';
import { Icon } from '../components/Icon';

type TargetTrip = { id: string; title: string };

type LocationState = {
  target_trip_id?: string;
  target_trip_title?: string;
  // The phone's Add or Suggest tab (#289) asks for the dialog.
  add?: boolean;
} | null;

// A list card's root element by activity id (cards carry data-activity-id).
function cardElement(id: string): Element | null {
  const safeId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id;
  return document.querySelector(`[data-activity-id="${safeId}"]`);
}

export function CuratedAdventures() {
  // Router state is whatever a link put there: unknown until narrowed.
  const location: Location<unknown> = useLocation();
  const navigate = useNavigate();
  const incomingState = location.state as LocationState;
  const initialTarget: TargetTrip | null =
    incomingState?.target_trip_id && incomingState.target_trip_title
      ? {
          id: incomingState.target_trip_id,
          title: incomingState.target_trip_title,
        }
      : null;

  const { isOwner, email } = useOwner();
  // Trip adding is a member power (#51), hidden signed out (#112),
  // server-enforced. "Add activity" stays owner-only; others suggest (#73).
  // Signed-out arrivals with location.state get plain Curated.
  const isSignedIn = !!email;
  const acceptTarget = isSignedIn && initialTarget !== null;

  const {
    setSearch,
    maxDistance,
    setMaxDistance,
    duration,
    setDuration,
    category,
    setCategory,
    parkType,
    setParkType,
    dogOnly,
    setDogOnly,
    maxCost,
    setMaxCost,
    setCompletedOnly,
    setContributors,
    applyFilters,
  } = useCatalogFilters();
  // Layout (#4 / #93) from `?view=`, shareable. Default Split desktop, List
  // mobile. `isLg` gates the map column; below `lg`, Map is full-screen with a
  // list sheet (#96).
  const [searchParams, setSearchParams] = useSearchParams();
  const isLg = useMediaQuery('(min-width: 1024px)');
  const viewParam = searchParams.get('view');
  const requestedView: ViewMode = isViewMode(viewParam) ? viewParam : isLg ? 'split' : 'list';
  // Below `lg` Split has no room, so it falls back to List.
  const view: ViewMode = requestedView === 'split' && !isLg ? 'list' : requestedView;
  // Split is requested only at `lg`, so the URL never holds a latent
  // `?view=split`.
  function setView(next: ViewMode) {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.set('view', next);
        return params;
      },
      { replace: true },
    );
  }
  // Mobile Map mode (#96): a full-screen map with the list riding in a
  // draggable bottom sheet, Apple-Maps style. Only below `lg`; at lg+ Split
  // already pairs the list and the map side by side.
  const mobileMap = view === 'map' && !isLg;
  // Page controls go in the header slot, filter chips in a row below. Alone
  // (tests), a local toolbar.
  const headerSlot = useHeaderSlot();
  const inHeader = headerSlot !== undefined;
  const [chipsRow, setChipsRow] = useState<HTMLElement | null>(null);
  // The sheet starts collapsed, so the map leads, and again on each open.
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('peek');
  // The pin tapped on the mobile map, whose card shows over the sheet (#291).
  const [pinCardId, setPinCardId] = useState<string | null>(null);

  // Header search is shared via `?q=`; mirror it into filter state.
  const query = searchParams.get('q') ?? '';
  useEffect(() => {
    setSearch(query);
  }, [query, setSearch]);

  // "Completed only" (#5) is URL-sourced (`?completed=1`, /adventures redirects
  // here), mirrored into filter state.
  const completedOnly = readCompletedOnly(searchParams);
  useEffect(() => {
    setCompletedOnly(completedOnly);
  }, [completedOnly, setCompletedOnly]);
  // `?contributors=` (#9). Only signed-in callers get contributor data;
  // otherwise off, with no chip.
  const contributorsRaw = searchParams.get(CONTRIBUTORS_PARAM);
  const selectedContributors = useMemo(
    () => (isSignedIn ? parseContributors(contributorsRaw) : []),
    [isSignedIn, contributorsRaw],
  );
  useEffect(() => {
    setContributors(selectedContributors);
  }, [selectedContributors, setContributors]);
  // Filter sheet and chips change several filters at once, URL ones in one
  // history entry.
  const filterValues: FilterValues = {
    maxDistance,
    duration,
    category,
    parkType,
    dogOnly,
    maxCost,
    completedOnly,
    contributors: selectedContributors,
  };
  function changeFilters(patch: Partial<FilterValues>) {
    if (patch.maxDistance !== undefined) setMaxDistance(patch.maxDistance);
    if (patch.duration !== undefined) setDuration(patch.duration);
    if (patch.category !== undefined) setCategory(patch.category);
    if (patch.parkType !== undefined) setParkType(patch.parkType);
    if (patch.dogOnly !== undefined) setDogOnly(patch.dogOnly);
    if (patch.maxCost !== undefined) setMaxCost(patch.maxCost);
    const { completedOnly: completed, contributors } = patch;
    if (completed === undefined && contributors === undefined) return;
    setSearchParams(
      (prev) => {
        const next = completed === undefined ? prev : withCompletedOnly(prev, completed);
        return contributors === undefined ? next : withContributors(next, contributors);
      },
      { replace: true },
    );
  }
  // Completion overrides, so "Completed only" agrees with the badges.
  const overrides = useOverrides();

  // Opening a card goes to its permalink (#86), drawn over this page.
  const openActivity = useOpenActivity();
  // The owners' review queue (#73); nothing is asked for anyone else.
  const pending = usePendingSuggestions(isOwner);
  // The Review button (#259) shows the queue. Map has no list header, so switch
  // to Split (desktop) or List (phone, dropping the area filter).
  const [revealQueue, setRevealQueue] = useState(false);
  const queueRevealed = useCallback(() => setRevealQueue(false), []);
  function showQueue() {
    if (view === 'map') setView(isLg ? 'split' : 'list');
    setRevealQueue(true);
  }
  const [adding, setAdding] = useState(false);
  // The phone's Add or Suggest tab (#289) passes `add`: open once, clear it for
  // reloads and Back.
  const addAsked = isSignedIn || isOwner ? incomingState?.add === true : false;
  const [prevAddKey, setPrevAddKey] = useState<string | null>(null);
  if (addAsked && prevAddKey !== location.key) {
    setPrevAddKey(location.key);
    setAdding(true);
  }
  useEffect(() => {
    if (addAsked) {
      void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    }
  }, [addAsked, location.pathname, location.search, navigate]);
  const [selectionMode, setSelectionMode] = useState(acceptTarget);
  const [selectedForTrip, setSelectedForTrip] = useState<Set<string>>(() => new Set());
  const [tripDialogOpen, setTripDialogOpen] = useState(false);
  // Signed out (e.g. another tab) with the dialog up: close it (#73).
  if (adding && !isOwner && !isSignedIn) setAdding(false);
  const [tripAddedToast, setTripAddedToast] = useState<string | null>(null);
  const [targetTrip, setTargetTrip] = useState<TargetTrip | null>(acceptTarget ? initialTarget : null);
  // Selection is signed-in only (#112), restarting on sign-in changes. A
  // reloaded location.state target applies once the session loads. Sign-out
  // drops selection and the trip dialog.
  const [prevSignedIn, setPrevSignedIn] = useState(isSignedIn);
  if (prevSignedIn !== isSignedIn) {
    setPrevSignedIn(isSignedIn);
    setSelectionMode(acceptTarget);
    setSelectedForTrip(new Set());
    setTripDialogOpen(false);
    setTargetTrip(acceptTarget ? initialTarget : null);
  }
  const [submittingTarget, setSubmittingTarget] = useState(false);
  // Guards a second press before "Adding…" re-renders.
  const submittingTargetRef = useRef(false);
  const { activities: all, error: loadError } = useUserActivities();
  const contributorChoices = useMemo(() => contributorOptions(all), [all]);
  const anyCost = useMemo(() => all.some((a) => a.costTier !== undefined), [all]);

  const MAX_BULK_ADD = 50;
  const overBulkCap = selectedForTrip.size > MAX_BULK_ADD;

  function toggleSelected(id: string) {
    setSelectedForTrip((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clearSelection() {
    setSelectionMode(false);
    setSelectedForTrip(new Set());
    setTargetTrip(null);
  }

  // The mobile map sheet (#96) covers selection bar and dialog, and selecting
  // covers the tab bar (#289). Narrowing mid-select ends selection, so taps
  // don't keep toggling. The sheet opens at peek.
  const [prevMobileMap, setPrevMobileMap] = useState(mobileMap);
  if (prevMobileMap !== mobileMap) {
    setPrevMobileMap(mobileMap);
    setPinCardId(null);
    if (mobileMap) {
      clearSelection();
      setSheetSnap('peek');
    }
  }

  async function handleAddToTarget() {
    if (!targetTrip || submittingTargetRef.current) return;
    submittingTargetRef.current = true;
    setSubmittingTarget(true);
    try {
      for (const id of selectedForTrip) {
        const { tripPast } = await addActivityToTrip(targetTrip.id, id);
        if (tripPast) {
          // Trip flipped to past between the navigation and now (e.g. a
          // second tab). Drop the target so the action bar reverts to
          // generic mode and the user can pick a different trip.
          setTripAddedToast(`"${targetTrip.title}" is now past — pick a different trip.`);
          window.setTimeout(() => setTripAddedToast(null), 3500);
          setTargetTrip(null);
          return;
        }
      }
      // The trip opens listing what was added; a note here would vanish unread.
      void navigate(`/trips/${targetTrip.id}`);
    } catch (err) {
      setTripAddedToast(err instanceof Error ? err.message : 'Failed to add to trip.');
      window.setTimeout(() => setTripAddedToast(null), 3000);
    } finally {
      submittingTargetRef.current = false;
      setSubmittingTarget(false);
    }
  }

  const origin = useDistanceOrigin();
  const driving = useDrivingMiles();
  const results = useMemo(
    () => applyFilters(all, overrides, origin.coords, driving),
    [applyFilters, all, overrides, origin, driving],
  );

  // Bounds filter (#95): pan or zoom narrows the list to the viewport. `null` is
  // inactive. The map keeps all `results`, as parks (#269).
  const [bounds, setBounds] = useState<MapBounds | null>(null);
  // Leaving the phone map (Hide map, tab #289, Review) drops its filter.
  // Rotating to lg keeps it.
  const [prevMobileMapForBounds, setPrevMobileMapForBounds] = useState(mobileMap);
  if (prevMobileMapForBounds !== mobileMap) {
    setPrevMobileMapForBounds(mobileMap);
    if (!mobileMap && view !== 'map') setBounds(null);
  }
  // Card-pin link (#94), shared by list and map. `hoveredId` highlights a pin;
  // `pinHoveredId` outlines a card. Card clicks never move the map.
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pinHoveredId, setPinHoveredId] = useState<string | null>(null);
  const handleBoundsChange = useCallback((next: MapBounds) => setBounds(next), []);
  // "Clear bounds" also re-fits the map to all results (#106), via this signal.
  const [fitSignal, setFitSignal] = useState(0);
  const clearBounds = useCallback(() => {
    setBounds(null);
    setFitSignal((n) => n + 1);
  }, []);
  const visibleResults = useMemo(() => (bounds ? filterByBounds(results, bounds) : results), [bounds, results]);
  // A park's hikes and stops (#269) open below its row. Decided from the filtered catalog,
  // so panning never unfolds. Off while selecting: everything must be pickable.
  const nested = useMemo(
    (): Nested => (selectionMode ? { top: results, subItems: new Map() } : nestUnderParks(results)),
    [results, selectionMode],
  );
  // The viewport (#95) narrows the list: a card stays while it, or one of
  // its park's own, is in view.
  // Without bounds every result is in view, which keeps every card.
  const visibleTop = useMemo(() => {
    const inView = new Set(visibleResults.map((a) => a.id));
    return nested.top.filter((a) => inView.has(a.id) || nested.subItems.get(a.id)?.some((s) => inView.has(s.id)));
  }, [nested, visibleResults]);
  const topIds = useMemo(() => visibleTop.map((a) => a.id), [visibleTop]);
  // Desktop Map mode shows no list, so there's no card to reveal or scroll to.
  const listShown = !(view === 'map' && isLg);
  // Paged rendering (#102): a screenful, more on scroll. Desktop List's three
  // columns get bigger pages. Prev/next and filtering see all.
  const {
    count: revealedCount,
    remaining,
    showMore,
    revealTo,
  } = useRevealedCount(visibleTop.length, view === 'list' && isLg ? 12 : 6);
  const endOfListRef = useWhenVisible<HTMLDivElement>(showMore, `${revealedCount}/${visibleTop.length}`);
  const [gridRef, columns] = useGridColumns<HTMLDivElement>();
  const [openPark, setOpenPark] = useState<string | null>(null);
  // Open only while its card shows with contents: filter, search, viewport or
  // Map closes it for good.
  const opened = useMemo((): OpenPark | null => {
    const held = nested.subItems.get(openPark ?? '');
    return held && listShown && topIds.slice(0, revealedCount).includes(openPark ?? '')
      ? { id: openPark ?? '', held }
      : null;
  }, [listShown, nested, openPark, revealedCount, topIds]);
  if (openPark !== null && !opened) setOpenPark(null);
  // The map plots the parks rather than everything in them, plus the open
  // park's own pins. Desktop Map mode has no list to open a park from, so
  // there it plots every pin.
  const mapActivities = useMemo(() => {
    if (!listShown) return results;
    return opened ? [...nested.top, ...opened.held] : nested.top;
  }, [listShown, nested, results, opened]);
  // A pin's card goes once a filter takes its pin off the map.
  const pinCard = pinCardId ? (mapActivities.find((a) => a.id === pinCardId) ?? null) : null;
  // Stable, as the card's Escape listener depends on it.
  const closePinCard = useCallback(() => setPinCardId(null), []);
  // The list as shown, for stepping (#64): cards in order, open park's after
  // its row, `shownCount` rendered. Desktop Map: pins in view.
  const idsShowing = useCallback(
    (park: OpenPark | null, shownCount: number) => {
      if (!park) return topIds;
      const after = rowEnd(topIds.indexOf(park.id), columns, shownCount);
      return [...topIds.slice(0, after + 1), ...park.held.map((a) => a.id), ...topIds.slice(after + 1)];
    },
    [columns, topIds],
  );
  const visibleIds = useMemo(
    () => (listShown ? idsShowing(opened, revealedCount) : visibleResults.map((a) => a.id)),
    [idsShowing, listShown, revealedCount, opened, visibleResults],
  );
  const openFromList = useCallback((id: string) => openActivity(id, visibleIds), [openActivity, visibleIds]);
  // Which cards the list holds, for a scroll asked of it to still apply.
  const visibleKey = useMemo(() => topIds.join('|'), [topIds]);

  // A pin card to scroll to once rendered (#94, #102). The ref marks it served,
  // so later pages don't rescroll; changed lists drop it.
  const [scrollRequest, setScrollRequest] = useState<{ id: string; list: string } | null>(null);
  const servedScroll = useRef<{ id: string; list: string } | null>(null);
  useEffect(() => {
    if (!scrollRequest || servedScroll.current === scrollRequest) return;
    if (scrollRequest.list !== visibleKey) return;
    const card = cardElement(scrollRequest.id);
    if (!card) return; // Not rendered yet: the reveal re-runs this.
    card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    servedScroll.current = scrollRequest;
  }, [scrollRequest, revealedCount, visibleKey, opened]);

  // "Show more" focuses the first added card, so focus isn't lost or skipped.
  const focusAfterShowMore = useRef<string | null>(null);
  function handleShowMore() {
    focusAfterShowMore.current = topIds[revealedCount] ?? null;
    showMore();
  }
  useEffect(() => {
    const id = focusAfterShowMore.current;
    if (id === null) return;
    focusAfterShowMore.current = null;
    cardElement(id)?.querySelector<HTMLElement>('button, a[href]')?.focus();
  }, [revealedCount]);

  // Pin click (#94): open detail and scroll to the card (Split, mobile sheet),
  // rendering down to it (#102). Park hikes open their park (#269).
  function handlePinActivate(activity: Activity) {
    const held = nested.subItems.get(activity.parentId ?? '');
    const park = held?.includes(activity) ? { id: activity.parentId ?? '', held } : null;
    const index = topIds.indexOf(park ? park.id : activity.id);
    if (!listShown || index === -1) {
      openFromList(activity.id);
      return;
    }
    const shownCount = revealTo(index);
    // Stepped through as the list will show it, with its park open.
    openActivity(activity.id, park ? idsShowing(park, shownCount) : visibleIds);
    if (park) setOpenPark(park.id);
    setScrollRequest({ id: activity.id, list: visibleKey });
  }

  // Closing a park's section puts focus back on its bar, rather than losing
  // it with the button that closed it.
  const focusBarAfterClose = useRef<string | null>(null);
  useEffect(() => {
    const id = focusBarAfterClose.current;
    if (id === null || opened) return;
    focusBarAfterClose.current = null;
    document.getElementById(parkBarId(id))?.focus();
  }, [opened]);

  // Two cards per phone row (#290), more when wider. Split is narrower than
  // List, sharing with the map.
  const gridColsClass =
    view === 'split'
      ? 'grid-cols-2 xl:grid-cols-3'
      : view === 'map'
        ? 'grid-cols-2'
        : 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5';
  // An open park's hikes and stops sit smaller, one more to a row. (The
  // mobile map's sheet is never wide enough for Split's third column.)
  const parkGridClass =
    view === 'list' ? 'grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6' : 'grid-cols-2 xl:grid-cols-3';

  function card(a: Activity, stack?: ParkStack) {
    return (
      <ActivityCard
        key={a.id}
        activity={a}
        stack={stack}
        selectionMode={selectionMode}
        selected={selectedForTrip.has(a.id)}
        highlighted={a.id === pinHoveredId}
        onHoverChange={(hovering) => setHoveredId(hovering ? a.id : null)}
        onClick={() => {
          if (selectionMode) {
            toggleSelected(a.id);
          } else {
            openFromList(a.id);
          }
        }}
        actionSlot={
          // Per-card "Add to trip" shows only while building a trip
          // (#112), keeping the default browse view uncluttered. An
          // active trip target (location.state) always opens selection
          // mode, so selectionMode covers both cases.
          isSignedIn && selectionMode ? (
            <AddToTripDropdown
              activityId={a.id}
              onAdded={(msg) => {
                setTripAddedToast(msg);
                window.setTimeout(() => setTripAddedToast(null), 3000);
              }}
            />
          ) : undefined
        }
      />
    );
  }

  // Shown cards, parks with bars, the open park's section after its row (#269).
  const shown = visibleTop.slice(0, revealedCount);
  // -1 with no park open: no card's id is undefined.
  const openIndex = shown.findIndex((a) => a.id === opened?.id);
  const section = opened && (
    <ParkSection
      key={`park-${opened.id}`}
      park={shown[openIndex]}
      gridClass={parkGridClass}
      onViewPark={() => openFromList(opened.id)}
      onClose={() => {
        focusBarAfterClose.current = opened.id;
        setOpenPark(null);
      }}
    >
      {opened.held.map((a) => card(a))}
    </ParkSection>
  );
  const sectionAfter = rowEnd(openIndex, columns, shown.length);
  const gridItems = shown.flatMap((a, i) => {
    const held = nested.subItems.get(a.id);
    const open = a.id === opened?.id;
    const toggle = () => {
      // Revealed for good, so a smaller page (List to Split) keeps it.
      revealTo(i);
      setOpenPark((was) => (was === a.id ? null : a.id));
    };
    // A park card is a stack with its count, opening the section.
    const item = !held
      ? card(a)
      : card(a, {
          count: held.length,
          open,
          onToggle: toggle,
          id: parkBarId(a.id),
          controls: open ? parkSectionId(a.id) : undefined,
          covers: held.slice(0, 2).map((h) => h.coverImage),
        });
    return i === sectionAfter && section ? [item, section] : [item];
  });

  const listContent =
    visibleResults.length === 0 ? (
      <div className="py-xl text-center text-on-surface-variant">
        {bounds && results.length > 0 ? 'No activities in this area.' : 'No activities match those filters.'}
      </div>
    ) : (
      <>
        <div ref={gridRef} className={`grid gap-x-sm gap-y-md md:gap-gutter ${gridColsClass}`}>
          {gridItems}
        </div>
        {remaining > 0 && (
          // The end of the list: coming into view adds the next page. The
          // button does the same for keyboards and browsers without
          // IntersectionObserver.
          <div ref={endOfListRef} className="flex justify-center pt-lg">
            <button
              type="button"
              onClick={handleShowMore}
              className="inline-flex min-h-11 items-center rounded-full border border-outline-variant/40 px-md font-body-md text-primary hover:bg-surface-variant"
            >
              Show more ({remaining} left)
            </button>
          </div>
        )}
      </>
    );

  // List-head for List and Split; Map gets the whole viewport.
  const listHeader = (
    <div className="mb-md space-y-sm">
      <div>
        {/* The phone tab bar names the page (#289): keep the heading for
            screen readers, one short count line. */}
        <h1 className="sr-only font-display text-h2 text-primary md:not-sr-only">Curated Adventures</h1>
        <p className="font-body-sm text-emphasis text-on-surface-variant md:mt-xs">
          <span className="md:hidden">
            {results.length} place{results.length === 1 ? '' : 's'} near {origin.name}
          </span>
          <span className="hidden md:inline">
            {results.length} place{results.length === 1 ? '' : 's'} · sorted by distance from {origin.label}
          </span>
        </p>
      </div>
      {isOwner && (
        <PendingSuggestions
          suggestions={pending}
          onOpenActivity={openActivity}
          reveal={revealQueue}
          onRevealed={queueRevealed}
        />
      )}
      {/* Bounds indicator (#95): why the list narrowed, with a way to undo. */}
      {bounds && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-sm rounded-lg border border-secondary/30 bg-secondary/5 px-sm py-xs text-emphasis text-on-surface"
        >
          <Icon
            name="my_location"
            className="inline-flex shrink-0 items-center justify-center overflow-hidden text-secondary"
            style={{ fontSize: 18, width: 18, height: 18 }}
          />
          <span>
            Showing <b>{visibleResults.length}</b> in this area
          </span>
          <button
            type="button"
            onClick={clearBounds}
            className="ml-auto inline-flex items-center gap-xs font-semibold text-secondary hover:underline"
          >
            <Icon
              name="close"
              className="inline-flex shrink-0 items-center justify-center overflow-hidden"
              style={{ fontSize: 18, width: 18, height: 18 }}
            />
            Clear bounds
          </button>
        </div>
      )}
    </div>
  );

  // How many suggestions wait for the owners (#259), in every view: the
  // queue itself only shows above the list. Tapping it goes there.
  const waiting = pending.length;
  // 44px in the header (symbol with corner count), 36px in the map sheet
  // ("Review" and count).
  const reviewButton = (inRow: boolean) =>
    isOwner &&
    waiting > 0 && (
      <button
        type="button"
        onClick={showQueue}
        aria-label={`Review ${waiting} suggestion${waiting === 1 ? '' : 's'}`}
        title={inRow ? 'Review suggestions' : undefined}
        // Ends in its count's circle, so the right padding matches the space
        // above and below it.
        className={`inline-flex shrink-0 items-center rounded-full border border-outline-variant/40 bg-surface-container-low text-emphasis whitespace-nowrap text-on-surface-variant transition-colors hover:bg-surface-variant ${
          inRow ? 'relative size-11 justify-center' : 'h-9 gap-xs pr-base pl-sm'
        }`}
      >
        {inRow ? (
          <Icon
            name="inbox"
            className="inline-flex size-5 shrink-0 items-center justify-center overflow-hidden text-[20px]"
          />
        ) : (
          'Review'
        )}
        <span
          aria-hidden="true"
          className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-[5px] leading-none text-on-primary tabular-nums ${
            inRow ? 'absolute -top-1 -right-1' : ''
          }`}
        >
          {waiting}
        </span>
      </button>
    );

  // A Filters button (#291) and active chips, in header and mobile map sheet
  // (#96).
  const filterProps = {
    values: filterValues,
    onChange: changeFilters,
    // What the list shows: on the mobile map, the places in view.
    count: visibleResults.length,
    originName: origin.name,
    showCost: anyCost || maxCost !== 'Any',
    contributorOptions: isSignedIn ? contributorChoices : [],
  };
  const compactFilters = <CompactFilters {...filterProps} />;
  // The sheet header (#96): phone Filters (#291), exit from md, review count
  // (#259), place count (at peek, opens the list).
  function renderMobileSheetHeader() {
    const count = bounds ? visibleResults.length : results.length;
    const countText = (
      <>
        <b className="text-on-surface">{count}</b> place{count === 1 ? '' : 's'}
        {/* too wide for one row at 320px, and a second is under the tab bar */}
        {bounds && <span className="max-[359px]:hidden"> in this area</span>}
      </>
    );
    return (
      <div className="flex flex-wrap items-center gap-x-sm gap-y-xs">
        {compactFilters}
        <button
          type="button"
          // Leaving the map drops its area filter (see prevMobileMapForBounds).
          onClick={() => setView('list')}
          // A phone leaves by its Places tab (#289).
          className="hidden h-9 items-center gap-xs rounded-full border border-outline-variant/40 bg-surface-container-low px-sm text-emphasis font-medium text-on-surface transition-colors hover:bg-surface-variant md:inline-flex"
        >
          <Icon
            name="close"
            className="inline-flex shrink-0 items-center justify-center overflow-hidden"
            style={{ fontSize: 18, width: 18, height: 18 }}
          />
          Hide map
        </button>
        {reviewButton(false)}
        <div
          role="status"
          aria-live="polite"
          className="ml-auto flex items-center gap-sm text-emphasis text-on-surface-variant"
        >
          {sheetSnap === 'peek' ? (
            <button
              type="button"
              aria-label={`${count} place${count === 1 ? '' : 's'}${bounds ? ' in this area' : ''}, see list`}
              onClick={() => setSheetSnap('full')}
              // No ^: the grab bar shows it slides, and the count opens it. 36px drawn;
              // the tap area reaches 4px above and below.
              className="relative inline-flex h-9 items-center rounded-full px-sm transition-colors after:absolute after:inset-x-0 after:-inset-y-1 after:content-[''] hover:bg-surface-variant"
            >
              <span>{countText}</span>
            </button>
          ) : (
            <span>{countText}</span>
          )}
          {bounds && (
            <button
              type="button"
              aria-label="Clear bounds"
              // Drop the sheet to peek first, so the fit's flight (sized for a
              // peeking sheet) isn't hidden behind it.
              onClick={() => {
                setSheetSnap('peek');
                clearBounds();
              }}
              className="font-semibold text-secondary hover:underline"
            >
              Clear
            </button>
          )}
        </div>
      </div>
    );
  }

  // Header row (#289), all 44px: Filters, view toggle, review count, Select,
  // Add (symbols with tooltips).
  const pageControls = (
    <>
      <CompactFilters {...filterProps} inHeader chipsIn={inHeader ? chipsRow : undefined} />
      {/* Segmented control only at lg+, like Split. Below, "Show map"/"Hide
          map" (md+, #96) or the phone's Map tab (#289). */}
      {isLg && <ViewModeToggle value={view} onChange={setView} />}
      {reviewButton(true)}
      {isSignedIn && (
        <button
          type="button"
          aria-label={selectionMode ? 'Cancel select' : 'Select for trip'}
          title={selectionMode ? 'Cancel select' : 'Select for trip'}
          onClick={() => {
            if (selectionMode) {
              clearSelection();
            } else {
              setSelectionMode(true);
            }
          }}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-outline-variant/40 bg-surface-container-low text-on-surface-variant transition-colors hover:bg-surface-variant"
        >
          <Icon
            name={selectionMode ? 'close' : 'check_box'}
            className="inline-flex size-5 shrink-0 items-center justify-center overflow-hidden text-[20px]"
          />
        </button>
      )}
      {/* Owners add; any other signed-in account suggests one for the
          owners to review (#73). Signed-out visitors see neither. */}
      {(isOwner || isSignedIn) && (
        <button
          type="button"
          onClick={() => setAdding(true)}
          aria-label={isOwner ? 'Add activity' : 'Suggest activity'}
          title={isOwner ? 'Add activity' : 'Suggest activity'}
          // A phone adds from its tab bar (#289).
          className="hidden size-11 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary transition-opacity hover:opacity-90 motion-reduce:transition-none md:inline-flex"
        >
          <Icon
            name={isOwner ? 'add' : 'lightbulb'}
            className="inline-flex size-5 shrink-0 items-center justify-center overflow-hidden text-[20px]"
          />
        </button>
      )}
    </>
  );

  // Under the header (except mobile map): filter chips and load errors, so
  // failure never looks empty.
  const loadErrorRow = loadError && (
    <div className="mx-auto max-w-screen-2xl pt-sm px-margin">
      <InlineError message={loadError} />
    </div>
  );
  // The map of the Map and Split views, which differ only in their wrapper.
  const desktopMap = (
    <ActivityMap
      activities={mapActivities}
      onSelect={(a) => openFromList(a.id)}
      onActivate={handlePinActivate}
      highlightedId={hoveredId}
      onPinHoverChange={(act) => setPinHoveredId(act?.id ?? null)}
      onBoundsChange={handleBoundsChange}
      fitSignal={fitSignal}
    />
  );
  const filterToolbar = inHeader ? (
    <>
      <div ref={setChipsRow} className="border-b border-outline-variant/20 py-sm px-margin empty:hidden" />
      {loadErrorRow}
    </>
  ) : (
    <section className="border-b border-outline-variant/20 bg-surface py-sm px-margin">
      <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center gap-sm">{pageControls}</div>
      {loadErrorRow}
    </section>
  );

  // The floating "Show map" button (#96) is the mobile list's way into the
  // map. It steps aside while the selection bar owns the bottom of the screen;
  // the dialogs open above it.
  const showMapButton = !isLg && view === 'list' && !selectionMode;

  return (
    <>
      {headerSlot && !mobileMap && createPortal(pageControls, headerSlot)}
      {mobileMap ? (
        // Mobile (#96): full-screen map behind the header, list in a draggable
        // sheet with exit, count and chips. It ends at the tab bar (#289), so
        // legend, credit and fit padding clear the sheet.
        <>
          <div className="fixed inset-x-0 top-0 bottom-(--tab-bar) z-0">
            <ActivityMap
              fullBleed
              activities={mapActivities}
              onSelect={(a) => openFromList(a.id)}
              // A tapped pin shows its card first (#291); the card opens it.
              onActivate={(a) => {
                setPinCardId(a.id);
                setSheetSnap('peek');
              }}
              highlightedId={pinCard?.id ?? hoveredId}
              onPinHoverChange={(act) => setPinHoveredId(act?.id ?? null)}
              onBoundsChange={handleBoundsChange}
              fitSignal={fitSignal}
              onMapTap={closePinCard}
              keepInViewId={pinCard?.id ?? null}
            />
          </div>
          <h1 className="sr-only">Curated Adventures — map</h1>
          {pinCard && (
            <PinCard
              // A card of its own per pin, so each takes focus as it opens.
              key={pinCard.id}
              activity={pinCard}
              onClose={closePinCard}
              onDetails={() => {
                closePinCard();
                handlePinActivate(pinCard);
              }}
            />
          )}
          <BottomSheet
            snap={sheetSnap}
            onSnapChange={setSheetSnap}
            label="Activities on the map"
            header={renderMobileSheetHeader()}
          >
            {/* No toolbar here: a failed read mustn't look empty. */}
            {loadError && (
              <div className="pb-sm">
                <InlineError message={loadError} />
              </div>
            )}
            {listContent}
          </BottomSheet>
        </>
      ) : view === 'map' ? (
        <div className="flex h-[calc(100dvh-5rem)] flex-col overflow-hidden">
          {filterToolbar}
          {/* Map fills exactly below the nav, so the page never scrolls or
              slides under the header. */}
          <section className="min-h-0 flex-1 px-gutter py-md">
            <h1 className="sr-only">Curated Adventures — map</h1>
            <div className="size-full">{desktopMap}</div>
          </section>
        </div>
      ) : view === 'split' ? (
        <>
          {filterToolbar}
          <section className="mx-auto max-w-screen-2xl lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            {/* The list scrolls with the page while the map stays pinned
              (Airbnb-style). */}
            <div className={`py-md px-margin ${selectionMode && selectedForTrip.size > 0 ? 'pb-32' : ''}`}>
              {listHeader}
              {listContent}
            </div>
            {/* Map column sticky at top-20. Split is lg+ only, so phones never
              mount Leaflet here. */}
            <div className="hidden p-md lg:sticky lg:top-20 lg:block lg:h-[calc(100vh-80px)]">{desktopMap}</div>
          </section>
        </>
      ) : (
        <>
          {filterToolbar}
          <section
            className={`mx-auto max-w-screen-2xl py-md px-margin ${
              selectionMode && selectedForTrip.size > 0 ? 'pb-32' : showMapButton ? 'md:pb-24' : ''
            }`}
          >
            {listHeader}
            {listContent}
          </section>
        </>
      )}

      {showMapButton && (
        <button
          type="button"
          onClick={() => setView('map')}
          // A phone has its Map tab instead (#289); a tablet keeps this.
          className="fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom))] left-1/2 z-40 hidden -translate-x-1/2 items-center gap-xs rounded-full bg-primary px-md py-sm text-emphasis font-semibold text-on-primary shadow-lg transition-opacity hover:opacity-90 motion-reduce:transition-none md:inline-flex"
        >
          <Icon
            name="map"
            className="inline-flex shrink-0 items-center justify-center overflow-hidden"
            style={{ fontSize: 20, width: 20, height: 20, marginLeft: glyphBleed('map') }}
          />
          Show map
        </button>
      )}

      {selectionMode && (
        // Over the tab bar (#289) while selecting, so Map can't end selection.
        <div className="fixed inset-x-0 bottom-0 z-46 border-t border-outline-variant/30 bg-surface/95 pt-md px-margin pb-[calc(var(--spacing-md)+env(safe-area-inset-bottom))] backdrop-blur-xl">
          <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center justify-between gap-md">
            <div className="font-body-md text-on-surface">
              {targetTrip ? (
                <>
                  Adding to{' '}
                  <span className="font-bold">
                    &quot;<span data-lint-input>{targetTrip.title}</span>&quot;
                  </span>
                  {' · '}
                  {selectedForTrip.size} selected
                </>
              ) : (
                <>{selectedForTrip.size} selected</>
              )}
              {overBulkCap && (
                <span className="ml-sm font-body-md text-emphasis leading-5 text-error">
                  Pick at most {MAX_BULK_ADD} at a time.
                </span>
              )}
            </div>
            <div className="ml-auto flex items-center gap-md">
              <button
                type="button"
                onClick={clearSelection}
                className="min-h-11 px-xs font-body-md text-on-surface-variant"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (targetTrip) {
                    void handleAddToTarget();
                  } else {
                    setTripDialogOpen(true);
                  }
                }}
                disabled={selectedForTrip.size === 0 || submittingTarget || overBulkCap}
                title={overBulkCap ? `Pick at most ${MAX_BULK_ADD}` : undefined}
                className="inline-flex min-h-11 items-center gap-xs rounded-full bg-primary px-md py-sm font-body-md text-on-primary hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submittingTarget ? 'Adding…' : targetTrip ? `Add to "${targetTrip.title}"` : 'Add to trip'}
              </button>
            </div>
          </div>
        </div>
      )}

      {tripAddedToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-24 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-outline-variant/30 bg-surface-container-lowest px-md py-sm font-body-md shadow-lg"
        >
          {tripAddedToast}
        </div>
      )}

      {tripDialogOpen && (
        <AddToTripDialog
          activityIds={Array.from(selectedForTrip)}
          onClose={() => setTripDialogOpen(false)}
          onAdded={(trip, added, skipped) => {
            const parts: string[] = [];
            if (added > 0) parts.push(`Added ${added} to "${trip.title}"`);
            if (skipped > 0) parts.push(`${skipped} already on trip`);
            setTripAddedToast(parts.join(' · '));
            window.setTimeout(() => setTripAddedToast(null), 3000);
            clearSelection();
          }}
        />
      )}

      {adding && (
        <AddActivity
          suggest={!isOwner}
          onClose={() => setAdding(false)}
          onOpenActivity={(id) => {
            setAdding(false);
            openActivity(id);
          }}
        />
      )}
    </>
  );
}
