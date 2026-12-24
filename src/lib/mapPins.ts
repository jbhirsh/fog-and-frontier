import * as L from 'leaflet';
import type { Category } from '../data/types';
import { isWithinBounds, type MapBounds } from './mapBounds';
import { GROUP_MAX_SIZE, groupSize } from './pinGroups';
import { glyphNudge } from './iconMetrics';
import { PIN_ICONS, type IconName, type PinIconName } from './iconPaths';
import { TYPE_SCALE } from './typeScale';

// Shared styling for every Leaflet map (the catalog's and `TripMap`), so maps
// look identical (#88).

// CARTO Positron, closest free match to the mockups' Apple Maps look (#4).
// Attribution required; `{r}` serves retina.
//
// Keyless tiles return 200 with "API KEY REQUIRED" baked in. The public `?key=`
// (`VITE_`) comes from https://carto.com/basemaps/apikey; restrict it to the
// app's domains.
const CARTO_TILE_BASE = 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png';

export function cartoTileUrl(apiKey: string | undefined): string {
  const key = apiKey?.trim();
  return key ? `${CARTO_TILE_BASE}?key=${encodeURIComponent(key)}` : CARTO_TILE_BASE;
}

export const CARTO_TILE_URL = cartoTileUrl(import.meta.env.VITE_CARTO_API_KEY);

// Category glyphs for pins, ActivityCard pills and CoverImage fallbacks, so
// places match. Each needs pin and outlined cuts
// (`npm run icons:gen -- <name> <name>:pin`).
export const CATEGORY_ICON: Record<Category, IconName & PinIconName> = {
  hiking: 'directions_walk',
  cycling: 'pedal_bike',
  water: 'water',
  food: 'restaurant',
  culture: 'museum',
  scenic: 'landscape',
  climbing: 'terrain',
  camping: 'forest',
  other: 'explore',
};

// A pin holds an icon (pin cut) or short text (number, ✓).
export type PinGlyph = { icon: PinIconName } | { text: string };

// Visual variants of a pin (#94). `highlighted` enlarges the disc and deepens
// its shadow so the pin matching a hovered/focused card stands out.
export interface PinOptions {
  highlighted?: boolean;
  /** What a screen reader reads for the pin: its place's name. A marker is a button, so it needs one. */
  name?: string;
}

// Beyond this from the origin (home or visitor), pins are minor dots. It's the
// "Within 100 mi" filter step, about a day trip.
export const MINOR_PIN_MILES = 100;

/**
 * Whether a near pin (within {@link MINOR_PIN_MILES}) is in view, or anywhere
 * if unknown. Far pins shrink only beside near ones; far-only maps keep them
 * whole.
 */
export function hasNearPinInView(
  pins: readonly { lat: number; lng: number; miles: number }[],
  bounds: MapBounds | null,
): boolean {
  return pins.some((p) => p.miles <= MINOR_PIN_MILES && (bounds === null || isWithinBounds(p.lat, p.lng, bounds)));
}

/**
 * Minor if beyond {@link MINOR_PIN_MILES}, a near pin is in view
 * ({@link hasNearPinInView}), and not active. Hovered or focused pins stay
 * full.
 */
export function isMinorPin(miles: number, active: boolean, nearInView: boolean): boolean {
  return nearInView && !active && miles > MINOR_PIN_MILES;
}

/**
 * `zIndexOffset`: raised pins sit above so discs aren't clipped (#94); minor
 * dots below (#109).
 */
export function pinZIndex(raised: boolean, minor: boolean): number {
  if (raised) return 1000;
  return minor ? -1000 : 0;
}

// The dot and its hit box: 10px is too small a target; WCAG 2.2 requires 24px.
const MINOR_DOT_SIZE = 10;
const MINOR_HIT_SIZE = 24;

const PIN_SIZE = 30;
// Highlighted pins grow to show the hovered card's match; `zIndexOffset` lifts
// them.
const PIN_SIZE_HIGHLIGHTED = 40;

// A glyph pin's markup (homePin adds its badge). Counts and numbers use the
// app's 600-weight text, trimmed to digit height to center, not a pixel high.
const COUNT_STYLE =
  "font-weight:600;line-height:1;color:#fff;font-family:'Inter Variable',system-ui,-apple-system,sans-serif;text-box:trim-both cap alphabetic;";

function glyphPinHtml(color: string, glyph: PinGlyph, opts: PinOptions = {}): string {
  const { highlighted = false } = opts;
  const size = highlighted ? PIN_SIZE_HIGHLIGHTED : PIN_SIZE;
  // Whole pixels, so the glyph sits crisp with even margins.
  const iconFontSize = highlighted ? 22 : 18;
  const textFontSize = highlighted ? TYPE_SCALE.body : TYPE_SCALE.emphasis;
  const border = highlighted ? 3 : 2;
  const shadow = highlighted
    ? '0 4px 12px rgba(0,0,0,0.45),0 0 0 0.5px rgba(0,0,0,0.08)'
    : '0 1px 4px rgba(0,0,0,0.30),0 0 0 0.5px rgba(0,0,0,0.06)';

  const inner =
    'icon' in glyph
      ? `<span class="icon" data-icon="${glyph.icon}" aria-hidden="true" style="font-size:${iconFontSize}px;color:#fff;${glyphNudge(glyph.icon)}"><svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor"><path d="${PIN_ICONS[glyph.icon]}"/></svg></span>`
      : `<span style="font-size:${textFontSize}px;${COUNT_STYLE}">${glyph.text}</span>`;

  return `<div style="
    width:${size}px;height:${size}px;
    border-radius:9999px;
    background:${color};
    border:${border}px solid #fff;
    box-shadow:${shadow};
    display:flex;align-items:center;justify-content:center;
  ">${inner}</div>`;
}

// A disc marker with white border, shadow and white glyph, replacing the
// teardrop. Color still means status or trip day. Still an `L.divIcon`.
export function glyphPin(color: string, glyph: PinGlyph, opts: PinOptions = {}): L.DivIcon {
  const size = opts.highlighted ? PIN_SIZE_HIGHLIGHTED : PIN_SIZE;
  const html = glyphPinHtml(color, glyph, opts) + (opts.name ? label(opts.name) : '');
  return L.divIcon({
    html,
    // Custom class so Leaflet's default `.leaflet-div-icon` white box/border is
    // not applied (the circle is our entire visual).
    className: 'glyph-pin',
    iconSize: [size, size],
    // Center anchor — a circle has no point, unlike the old teardrop.
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -(size / 2) - 2],
  });
}

/**
 * A far activity's pin (#109): a status-color dot, white ring, big hit box, so
 * pins don't form a wall. See {@link isMinorPin}.
 */
export function minorPin(color: string, name = ''): L.DivIcon {
  const html = `<div style="
    width:${MINOR_HIT_SIZE}px;height:${MINOR_HIT_SIZE}px;
    display:flex;align-items:center;justify-content:center;
  "><div style="
    width:${MINOR_DOT_SIZE}px;height:${MINOR_DOT_SIZE}px;
    border-radius:9999px;
    background:${color};
    border:1.5px solid #fff;
    box-shadow:0 1px 2px rgba(0,0,0,0.30);
  "></div>${name ? label(name) : ''}</div>`;
  return L.divIcon({
    html,
    className: 'glyph-pin',
    iconSize: [MINOR_HIT_SIZE, MINOR_HIT_SIZE],
    iconAnchor: [MINOR_HIT_SIZE / 2, MINOR_HIT_SIZE / 2],
    popupAnchor: [0, -(MINOR_DOT_SIZE / 2) - 2],
  });
}

// Group circle (#291): navy, unlike status colors. Highlighted (holding the
// hovered card, #94): to-do blue ring, same size to avoid overlap. Far-only
// groups (#109): small muted discs.
const GROUP_COLOR = '#001e37';
const GROUP_RING_HIGHLIGHTED = '#0ea5e9';
const MINOR_GROUP_COLOR = '#64748b';
const MINOR_GROUP_SIZE = 24;
// Three subtext digits (21-23px) exceed a 24px disc's 20px inside, so grow.
const MINOR_GROUP_SIZE_WIDE = 28;

// Home's badge on the house's shoulder, within the marker reach.
const BADGE_SIZE = 16;
const BADGE_OUT = 3;

/**
 * The farthest any marker reaches from its point, in px. Twice it is at most
 * GROUP_RADIUS_PX, so none overlap (#291).
 */
export const MARKER_REACH_PX = Math.max(
  PIN_SIZE_HIGHLIGHTED / 2,
  GROUP_MAX_SIZE / 2,
  // The badge's far end-cap: its centre at the corner, plus its radius.
  Math.hypot(PIN_SIZE / 2 + BADGE_OUT - BADGE_SIZE / 2, PIN_SIZE / 2 + BADGE_OUT - BADGE_SIZE / 2) + BADGE_SIZE / 2,
  MINOR_HIT_SIZE / 2,
);

// Text a screen reader reads for a marker whose visible content is a count.
function label(text: string): string {
  return `<span class="sr-only">${text}</span>`;
}

/** A group of pins drawn as one circle with its count, sized by it, named by `name`. */
export function groupPin(count: number, name: string, opts: PinOptions & { minor?: boolean } = {}): L.DivIcon {
  const size = opts.minor ? (count > 99 ? MINOR_GROUP_SIZE_WIDE : MINOR_GROUP_SIZE) : groupSize(count);
  const ring = opts.highlighted ? `3px solid ${GROUP_RING_HIGHLIGHTED}` : '2px solid #fff';
  const fontSize = opts.minor || count > 99 ? TYPE_SCALE.subtext : TYPE_SCALE.emphasis;
  const html = `<div style="
    width:${size}px;height:${size}px;
    border-radius:9999px;
    background:${opts.minor ? MINOR_GROUP_COLOR : GROUP_COLOR};
    border:${ring};
    box-shadow:0 2px 6px rgba(0,0,0,0.35);
    display:flex;align-items:center;justify-content:center;
  "><span aria-hidden="true" style="font-size:${fontSize}px;${COUNT_STYLE}">${count}</span>${label(name)}</div>`;
  return L.divIcon({
    html,
    className: 'glyph-pin pin-group',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

/**
 * Home's pin holding nearby places (#291): a navy count badge named `name`;
 * plain if none. Highlighted (a hovered card, #94), the badge turns blue.
 */
export function homePin(color: string, nearby: number, name = '', opts: PinOptions = {}): L.DivIcon {
  const pin = glyphPin(color, { icon: 'home' }, { name: name || undefined });
  if (nearby === 0) return pin;
  const house = glyphPinHtml(color, { icon: 'home' });
  const badge = `<span aria-hidden="true" style="
    position:absolute;top:-${BADGE_OUT}px;right:-${BADGE_OUT}px;
    min-width:${BADGE_SIZE}px;height:${BADGE_SIZE}px;padding:0 2px;box-sizing:border-box;
    border-radius:9999px;background:${opts.highlighted ? GROUP_RING_HIGHLIGHTED : GROUP_COLOR};
    border:1.5px solid #fff;
    display:flex;align-items:center;justify-content:center;
    font-size:${TYPE_SCALE.subtext}px;${COUNT_STYLE}
  ">${nearby}</span>`;
  return L.divIcon({
    ...pin.options,
    html: `<div style="position:relative;">${house}${badge}${label(name)}</div>`,
    className: 'glyph-pin pin-group',
  });
}
