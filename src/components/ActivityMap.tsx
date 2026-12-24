import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { MapContainer, Marker, Popup, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import type * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapZoomControls } from './MapZoomControls';
import { MapCredit } from './MapCredit';
import { WORLD_BOUNDS } from '../lib/mapFit';
import { BoundsWatcher, FitToActivities, ViewportWatcher } from './MapViewport';
import { HOME_LOCATION } from '../data/home';
import { useDistanceOrigin } from '../lib/distanceOrigin';
import { formatMiles, useDistanceTo } from '../lib/drivingMiles';
import type { Activity } from '../data/types';
import { isEffectivelyCompleted, useOverrides } from '../lib/userCompleted';
import { createMoveGate, fitPaddingFor, isInsidePadding, type MapBounds } from '../lib/mapBounds';
import { drawPins, type DrawnPins } from '../lib/pinGroups';
import { useMediaQuery } from '../lib/useMediaQuery';
import {
  CARTO_TILE_URL,
  CATEGORY_ICON,
  MINOR_PIN_MILES,
  glyphPin,
  groupPin,
  hasNearPinInView,
  homePin,
  isMinorPin,
  minorPin,
  pinZIndex,
} from '../lib/mapPins';

const COLORS = {
  completed: '#16a34a',
  pending: '#0ea5e9',
  home: '#dc2626',
};

// Color carries status: home red, completed green, pending blue. The glyph reinforces it, pending
// showing the category. Named by place for screen readers. Icons are cached (`icon`): a new one
// rewrites its marker.
function activityIcon(a: Activity, completed: boolean, highlighted: boolean, minor: boolean): L.DivIcon {
  const key = `pin:${a.id}:${completed}:${highlighted}:${minor}`;
  if (minor) return icon(key, () => minorPin(completed ? COLORS.completed : COLORS.pending, a.name));
  const color = completed ? COLORS.completed : COLORS.pending;
  const glyph = completed ? { icon: 'check' as const } : { icon: CATEGORY_ICON[a.category] };
  return icon(key, () => glyphPin(color, glyph, { highlighted, name: a.name }));
}

interface Props {
  /** Activities to plot — already filtered by the caller. */
  activities: Activity[];
  /** Open the detail modal for an activity (from a pin popup's "View details"). */
  onSelect: (activity: Activity) => void;
  /**
   * Primary pin click handler (#94): the split view opens detail and scrolls
   * the card into view. The popup's "View details" calls it too. Omit to fall
   * back to {@link onSelect}.
   */
  onActivate?: (activity: Activity) => void;
  /**
   * Id of the activity whose pin should render highlighted (a hovered/focused
   * card, #94). Larger disc + raised above neighbours; does not open a popup.
   */
  highlightedId?: string | null;
  /**
   * Notified when a pin gains/loses hover (#94): the split view outlines the
   * matching card. `null` when the pointer leaves the pin.
   */
  onPinHoverChange?: (activity: Activity | null) => void;
  /**
   * Called ~400 ms after a pan or zoom settles, with normalized
   * {@link MapBounds}. The split view refilters its list (#95). Must be stable
   * (`useCallback`), or the debounce is recreated each render. Omit to disable.
   */
  onBoundsChange?: (bounds: MapBounds) => void;
  /**
   * Edge-to-edge backdrop for the mobile map (#96): no corners, border or
   * shadow. Zoom controls, legend and attribution clear the header and list
   * sheet. Default `false` keeps the frame.
   */
  fullBleed?: boolean;
  /**
   * Bump to fit every plotted activity (#106), as "Clear bounds" does, so map
   * and list agree. Only a change is a request, not the mount value.
   */
  fitSignal?: number;
  /** A tap on the map, not a pin (#291): the mobile map closes its pin card. */
  onMapTap?: () => void;
  /**
   * The pin whose card shows over the map's foot (#291). The map pans if needed
   * to keep it clear of the card.
   */
  keepInViewId?: string | null;
}

// The map's opening zoom and deepest (CARTO's tiles end at 18). Also a group
// flight's side room, as the fit does.
const OPEN_ZOOM = 8;
const MAX_ZOOM = 18;
const SIDE_PADDING = 48;
// How far a carded pin stays above the map's foot. Clears the card (about
// 150px) and the sheet it covers.
const CARD_CLEARANCE = 240;

// Where an activity's pin sits, as Leaflet takes a point.
function pointOf(a: Activity): [number, number] {
  return [a.location.coords.lat, a.location.coords.lng];
}

// Group and home icons, cached by what they show. A new icon rewrites its
// marker, and every hover and settle renders them.
const madeIcons = new Map<string, L.DivIcon>();
function icon(key: string, make: () => L.DivIcon): L.DivIcon {
  let made = madeIcons.get(key);
  if (!made) {
    made = make();
    madeIcons.set(key, made);
  }
  return made;
}

// Home alone, as it is most of the time.
const plainHomeIcon = homePin(COLORS.home, 0, 'Home');

function plural(n: number): string {
  return `${n} ${n === 1 ? 'place' : 'places'}`;
}

/**
 * Reports the map's zoom as it settles, taps on the map itself, and a
 * popup's pan to fit itself in. Renders nothing; lives inside MapContainer
 * for its events.
 */
function MapEvents({
  onZoom,
  onTap,
  onAutoPan,
}: {
  onZoom: (zoom: number) => void;
  onTap?: () => void;
  onAutoPan: () => void;
}) {
  const map = useMap();
  useMapEvents({
    zoomend: () => onZoom(map.getZoom()),
    click: () => onTap?.(),
    autopanstart: onAutoPan,
  });
  return null;
}

/**
 * A group the deepest zoom can't part (places at one spot). A tap lists them
 * instead, each opening as its pin would.
 */
function PlacesHere({ places, onPick }: { places: Activity[]; onPick: (a: Activity) => void }) {
  return (
    <div className="min-w-[200px]">
      <div className="text-body font-bold">{plural(places.length)} here</div>
      <ul className="mt-xs space-y-xs">
        {places.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => onPick(a)}
              className="min-h-9 cursor-pointer text-left font-semibold text-primary underline"
            >
              {a.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The shared map: CARTO basemap, zoom controls, home and one pin per activity.
 * The parent sets its height. See #4 / #93.
 *
 * Overlapping pins form a counted group (#291), flown into on tap. Pin hover:
 * #94.
 */
export function ActivityMap({
  activities,
  onSelect,
  onActivate,
  highlightedId,
  onPinHoverChange,
  onBoundsChange,
  fullBleed = false,
  fitSignal = 0,
  onMapTap,
  keepInViewId = null,
}: Props) {
  const overrides = useOverrides();
  const origin = useDistanceOrigin();
  const distanceTo = useDistanceTo();
  // Shared by fit and bounds watcher: the fit's own flight isn't reported as a
  // pan re-applying the filter (#106).
  const [moveGate] = useState(createMoveGate);
  // The pin under the pointer: a far dot grows into a full pin while hovered or
  // carded (#109).
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  // The current viewport: far pins only shrink beside a near one in view.
  const [view, setView] = useState<MapBounds | null>(null);
  // The map and its zoom, to group the pins that would overlap at it (#291).
  const [map, setMap] = useState<L.Map | null>(null);
  const [zoom, setZoom] = useState(OPEN_ZOOM);
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  // Keep fitted pins clear of the header and the zoom controls above and of
  // the legend below. Full bleed, the legend sits above the peeking sheet and
  // the attribution (bottom 128px, about 36px tall).
  const padding = fullBleed ? { top: 100, bottom: 176 } : { top: 48, bottom: 56 };

  const plotted = useMemo(
    () =>
      activities.map((a) => ({
        a,
        completed: isEffectivelyCompleted(a, overrides),
        distance: distanceTo(a),
      })),
    [activities, overrides, distanceTo],
  );
  const byId = useMemo(() => new Map(plotted.map((p) => [p.a.id, p])), [plotted]);
  const nearInView = useMemo(
    () =>
      hasNearPinInView(
        plotted.map(({ a, distance }) => ({
          lat: a.location.coords.lat,
          lng: a.location.coords.lng,
          miles: distance.miles,
        })),
        view,
      ),
    [plotted, view],
  );
  // What draws at this zoom: the places that would overlap grouped, home
  // among them (src/lib/pinGroups.ts). A pan moves every pin alike, so only
  // the zoom, the places and which are far dots decide it.
  const { lat: homeLat, lng: homeLng } = origin.coords;
  const drawn = useMemo<DrawnPins[]>(() => {
    if (!map) return [];
    return drawPins(
      plotted.map(({ a, distance }) => ({
        id: a.id,
        lat: a.location.coords.lat,
        lng: a.location.coords.lng,
        minor: isMinorPin(distance.miles, false, nearInView),
      })),
      { lat: homeLat, lng: homeLng },
      (lat, lng, z) => map.project([lat, lng], z),
      zoom,
      MAX_ZOOM,
    );
  }, [map, zoom, plotted, nearInView, homeLat, homeLng]);

  // A zoom can group a hovered pin, unmounting it with no mouseout. Let go here
  // and in the list, or its card stays outlined.
  const drawnAlone = useMemo(
    () => new Set(drawn.filter((d) => !d.home && d.ids.length === 1).map((d) => d.ids[0])),
    [drawn],
  );
  const [hoverDropped, setHoverDropped] = useState(0);
  // Only a drawn pin is hovered, so there's a map whenever one is.
  if (hoveredId !== null && !drawnAlone.has(hoveredId)) {
    setHoveredId(null);
    setHoverDropped((n) => n + 1);
  }
  const letGoOfHover = useEffectEvent(() => onPinHoverChange?.(null));
  useEffect(() => {
    if (hoverDropped > 0) letGoOfHover();
  }, [hoverDropped]);
  // A keyboard view switch can drop the map under the pointer, with no
  // mouseout. Let go of the pin then.
  const hoveredAtUnmount = useRef(hoveredId);
  useEffect(() => {
    hoveredAtUnmount.current = hoveredId;
  }, [hoveredId]);
  useEffect(
    () => () => {
      if (hoveredAtUnmount.current !== null) letGoOfHover();
    },
    [],
  );

  // Keeps a carded pin clear of its card. It's the map's pan, so the area
  // filter (#95) ignores it. Gate only real pans: no pan means no disarming
  // moveend.
  const keepInView = useEffectEvent((id: string) => {
    const entry = byId.get(id);
    const size = map?.getSize();
    const room =
      size &&
      fitPaddingFor(size, {
        top: padding.top,
        bottom: CARD_CLEARANCE,
        side: SIDE_PADDING,
      });
    if (!map || !entry || !size || !room) return;
    if (isInsidePadding(map.latLngToContainerPoint(pointOf(entry.a)), size, room)) return;
    moveGate.arm();
    map.panInside(pointOf(entry.a), {
      paddingTopLeft: [room.side, room.top],
      paddingBottomRight: [room.side, room.bottom],
      animate: !reduceMotion,
    });
  });
  useEffect(() => {
    if (keepInViewId) keepInView(keepInViewId);
  }, [keepInViewId]);

  // A group tap flies in until its pins part. It's the user's move, so it takes
  // over an unfinished fit (#106). Small maps scale the padding rather than
  // fail.
  function openGroup(points: [number, number][]) {
    const room = map && fitPaddingFor(map.getSize(), { ...padding, side: SIDE_PADDING });
    if (!map || !room) return;
    moveGate.disarm();
    // The marker that had focus goes once the group parts: keep it on the map.
    if (document.activeElement?.closest('.leaflet-marker-icon')) {
      map.getContainer().focus({ preventScroll: true });
    }
    map.flyToBounds(points, {
      paddingTopLeft: [room.side, room.top],
      paddingBottomRight: [room.side, room.bottom],
      maxZoom: MAX_ZOOM,
      animate: !reduceMotion,
    });
  }

  // A place picked from a group that can't part opens as its pin would.
  function pick(a: Activity) {
    // The list's button goes with the popup: keep focus on the map, for the
    // card to hand it back to.
    map!.getContainer().focus({ preventScroll: true });
    map!.closePopup();
    (onActivate ?? onSelect)(a);
  }

  function placesOf(d: DrawnPins): Activity[] {
    // Every place drawn is one of these, as both come from `plotted`.
    return d.ids.map((id) => byId.get(id)!.a);
  }

  function renderHome(d: DrawnPins) {
    const places = placesOf(d);
    if (places.length === 0) {
      // Where distances are measured from (#66): the visitor, or home.
      return (
        <Marker key="home" position={[d.lat, d.lng]} icon={plainHomeIcon}>
          <Popup>
            {origin.source === 'device' ? (
              <div className="font-bold">You are here</div>
            ) : (
              <>
                <div className="font-bold">{origin.label}</div>
                <div className="text-on-surface-variant">Home base</div>
              </>
            )}
          </Popup>
        </Marker>
      );
    }
    // Holding the places beside it, it carries their count and opens like a
    // group.
    const highlighted = !!highlightedId && d.ids.includes(highlightedId);
    const name = `${origin.name}, and ${plural(places.length)} beside it, ${d.splits ? 'zoom in' : 'list them'}`;
    return (
      <Marker
        key="home"
        position={[d.lat, d.lng]}
        icon={icon(`home:${places.length}:${highlighted}:${name}`, () =>
          homePin(COLORS.home, places.length, name, { highlighted }),
        )}
        zIndexOffset={500}
        eventHandlers={d.splits ? { click: () => openGroup([[d.lat, d.lng], ...places.map(pointOf)]) } : {}}
      >
        {!d.splits && (
          <Popup>
            <PlacesHere places={places} onPick={pick} />
          </Popup>
        )}
      </Marker>
    );
  }

  function renderGroup(d: DrawnPins) {
    const places = placesOf(d);
    const highlighted = !!highlightedId && d.ids.includes(highlightedId);
    const label = `${plural(places.length)}, ${d.splits ? 'zoom in' : 'list them'}`;
    return (
      <Marker
        key={`group:${d.ids.join(',')}`}
        position={[d.lat, d.lng]}
        icon={icon(`group:${places.length}:${highlighted}:${d.minor}:${label}`, () =>
          groupPin(places.length, label, { highlighted, minor: d.minor }),
        )}
        zIndexOffset={d.minor ? -500 : 500}
        eventHandlers={d.splits ? { click: () => openGroup(places.map(pointOf)) } : {}}
      >
        <Tooltip direction="top" offset={[0, -10]}>
          {plural(places.length)}
        </Tooltip>
        {!d.splits && (
          <Popup>
            <PlacesHere places={places} onPick={pick} />
          </Popup>
        )}
      </Marker>
    );
  }

  function renderPin(id: string) {
    const { a, completed, distance } = byId.get(id)!;
    const highlighted = a.id === highlightedId;
    const raised = highlighted || a.id === hoveredId;
    const minor = isMinorPin(distance.miles, raised, nearInView);
    return (
      <Marker
        key={a.id}
        position={pointOf(a)}
        icon={activityIcon(a, completed, highlighted, minor)}
        zIndexOffset={pinZIndex(raised, minor)}
        eventHandlers={{
          ...(onActivate ? { click: () => onActivate(a) } : {}),
          // Pin hover → outline the matching card in the list (#94).
          mouseover: () => {
            setHoveredId(a.id);
            onPinHoverChange?.(a);
          },
          mouseout: () => {
            setHoveredId((id) => (id === a.id ? null : id));
            onPinHoverChange?.(null);
          },
        }}
      >
        {/* Brief hover tooltip — the activity title (#94). */}
        <Tooltip direction="top" offset={[0, -6]}>
          {a.name}
        </Tooltip>
        {/* With `onActivate` (split view), a pin click opens detail and
            scrolls the card. A Popup would double-open it, and its autoPan
            would refilter bounds. It's only the standalone fallback. */}
        {!onActivate && (
          <Popup>
            <div className="min-w-[200px] space-y-xs">
              <div className="text-body font-bold">{a.name}</div>
              <div className="text-emphasis text-on-surface-variant">
                {a.location.city} · {formatMiles(distance)} mi from {origin.name} · {a.duration}
              </div>
              <button
                type="button"
                onClick={() => onSelect(a)}
                className="inline-flex min-h-11 cursor-pointer items-center font-bold text-primary underline"
              >
                View details →
              </button>
            </div>
          </Popup>
        )}
      </Marker>
    );
  }

  // `isolate` traps Leaflet's pane z-indices (markers 600, controls 1000) in
  // the map's stacking context. So the mobile list sheet (#96) paints above the
  // pins.
  return (
    <div
      className={`relative isolate size-full overflow-hidden ${
        fullBleed ? '' : 'rounded-xl border border-outline-variant/30 shadow-sm'
      }`}
    >
      <MapContainer
        ref={setMap}
        center={[HOME_LOCATION.coords.lat, HOME_LOCATION.coords.lng]}
        zoom={OPEN_ZOOM}
        maxZoom={MAX_ZOOM}
        // Pins draw on one world copy. Panning to the next jumps back, so pins
        // never pan out of reach.
        worldCopyJump
        // No grey past the poles (MapZoomControls keeps the zoom from it).
        maxBounds={WORLD_BOUNDS}
        maxBoundsViscosity={1}
        scrollWheelZoom
        zoomControl={false}
        // The tiles' credit is MapCredit's ⓘ, below.
        attributionControl={false}
        style={{ height: '100%', width: '100%' }}
      >
        <TileLayer url={CARTO_TILE_URL} />
        {/* Full bleed runs under the app header: clear it (about 60px
            mobile, 80px md+). */}
        <MapZoomControls topInset={fullBleed ? 88 : 12} />
        <ViewportWatcher onChange={setView} />
        {/* A list popup's pan to fit itself in is the map's, not the user's. */}
        <MapEvents onZoom={setZoom} onTap={onMapTap} onAutoPan={() => moveGate.arm()} />
        {onBoundsChange && <BoundsWatcher onBoundsChange={onBoundsChange} gate={moveGate} />}
        <FitToActivities signal={fitSignal} activities={activities} padding={padding} gate={moveGate} />
        {drawn.map((d) => {
          if (d.home) return renderHome(d);
          if (d.ids.length > 1) return renderGroup(d);
          return renderPin(d.ids[0]);
        })}
      </MapContainer>
      {/* In full bleed the list sheet covers the bottom 5.5rem even at peek.
          Credit and legend sit above. */}
      <MapCredit bottom={fullBleed ? 'calc(5.5rem + 8px)' : 8} />
      <MapLegend bottomInset={fullBleed ? 96 : 12} />
    </div>
  );
}

// Frosted color key from the old Map page. Inline styles and high z-index, as
// in MapZoomControls: Leaflet's unlayered CSS beats Tailwind's layers.
// Bottom-left, clear of the credit and zoom controls.
function MapLegend({ bottomInset }: { bottomInset: number }) {
  return (
    <div
      style={{ position: 'absolute', left: 12, bottom: bottomInset, zIndex: 1000 }}
      // A phone goes without (#291): a completed pin carries its check, and
      // home its house.
      className="hidden items-center gap-md rounded-lg border border-white/50 bg-white/70 px-sm py-xs text-emphasis text-on-surface shadow-md backdrop-blur-sm md:flex"
    >
      <LegendDot color={COLORS.home} label="Home" />
      <LegendDot color={COLORS.completed} label="Completed" />
      <LegendDot color={COLORS.pending} label="To do" />
      {/* Far-away pins are small dots (#109). */}
      <LegendDot color={COLORS.pending} label={`${MINOR_PIN_MILES}+ mi`} small />
    </div>
  );
}

function LegendDot({ color, label, small = false }: { color: string; label: string; small?: boolean }) {
  return (
    <span className="flex items-center gap-xs">
      <span
        aria-hidden="true"
        style={{ background: color }}
        className={`inline-block rounded-full ${small ? 'size-1.5' : 'size-3'}`}
      />
      {label}
    </span>
  );
}
