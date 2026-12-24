import { useEffect, useEffectEvent, useMemo, useRef } from 'react';
import { useMap, useMapEvents } from 'react-leaflet';
import type { LeafletEvent } from 'leaflet';
import { HOME_LOCATION } from '../data/home';
import type { Activity } from '../data/types';
import {
  activitiesBounds,
  debounce,
  fitPaddingFor,
  toMapBounds,
  type MapBounds,
  type MoveGate,
} from '../lib/mapBounds';
import { useMediaQuery } from '../lib/useMediaQuery';

// The map's two viewport halves, rendering nothing inside MapContainer for
// `useMap()`. They share a MoveGate, so BoundsWatcher ignores FitToActivities'
// flights.

/**
 * Reports the viewport straight away and each time the map settles from a
 * pan or zoom, flights included. Unlike {@link BoundsWatcher} this drives how
 * pins draw (#109), not the list filter, so it neither waits nor skips.
 */
export function ViewportWatcher({ onChange }: { onChange: (bounds: MapBounds) => void }) {
  const map = useMap();
  const report = () => onChange(toMapBounds(map.getBounds()));
  useMapEvents({ moveend: report, zoomend: report });
  useEffect(() => {
    onChange(toMapBounds(map.getBounds()));
  }, [map, onChange]);
  return null;
}

/**
 * Reports the viewport ~400 ms after a pan/zoom settles (#95), skipping gated
 * programmatic moves (#106).
 */
export function BoundsWatcher({
  onBoundsChange,
  gate,
}: {
  onBoundsChange: (bounds: MapBounds) => void;
  gate: MoveGate;
}) {
  const map = useMap();
  const debounced = useMemo(
    () =>
      debounce(() => {
        // A pan just before a fit would restore the filter mid-flight; the
        // flight wins.
        if (!gate.isArmed()) onBoundsChange(toMapBounds(map.getBounds()));
      }, 400),
    [map, onBoundsChange, gate],
  );
  // A window resize (turned phone, browser bar) fires `resize` then `moveend`:
  // nobody panned.
  const resized = useRef(false);
  function handleMove(event: LeafletEvent) {
    if (event.type === 'moveend' && resized.current) {
      resized.current = false;
      return;
    }
    // Also drop a user pan still waiting on the debounce: the flight
    // supersedes it.
    if (gate.swallow(event.type)) debounced.cancel();
    else debounced();
  }
  useMapEvents({
    resize: () => {
      resized.current = true;
    },
    moveend: handleMove,
    zoomend: handleMove,
    // A drag stops a flight short of its own moveend; the drag's is the user's.
    dragstart: () => {
      resized.current = false;
      gate.disarm();
    },
  });
  useEffect(() => () => debounced.cancel(), [debounced]);
  return null;
}

/** Room around the fitted pins, in pixels, clear of the map's own overlays. */
export type FitPadding = { top: number; bottom: number };

// Fit side padding and max zoom, so one pin or tight cluster keeps
// surroundings.
const FIT_SIDE_PX = 48;
const FIT_MAX_ZOOM = 12;
// The view the map opens on (see ActivityMap), used when there's nothing to fit.
const HOME_ZOOM = 8;

/**
 * Fits `activities` when `signal` changes (#106), as "Clear bounds" does. Falls
 * back to home without coordinates. The mount signal isn't a request.
 */
export function FitToActivities({
  signal,
  activities,
  padding,
  gate,
}: {
  signal: number;
  activities: readonly Activity[];
  padding: FitPadding;
  gate: MoveGate;
}) {
  const map = useMap();
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  // Reads the latest activities and padding without making them reasons to
  // fly: only a new signal is.
  const fit = useEffectEvent(() => {
    const room = fitPaddingFor(map.getSize(), { ...padding, side: FIT_SIDE_PX });
    // A map with no size (not laid out) has nothing to fit into.
    if (!room) return;
    gate.arm();
    const animate = !reduceMotion;
    const corners = activitiesBounds(activities);
    if (corners) {
      map.flyToBounds(corners, {
        paddingTopLeft: [room.side, room.top],
        paddingBottomRight: [room.side, room.bottom],
        maxZoom: FIT_MAX_ZOOM,
        animate,
      });
    } else {
      const { lat, lng } = HOME_LOCATION.coords;
      map.flyTo([lat, lng], HOME_ZOOM, { animate });
    }
  });
  const handled = useRef(signal);
  useEffect(() => {
    if (signal === handled.current) return;
    handled.current = signal;
    fit();
  }, [signal]);
  return null;
}
