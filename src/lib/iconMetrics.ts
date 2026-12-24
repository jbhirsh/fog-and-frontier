import type { IconName, PinIconName } from './iconPaths';

// Each icon's empty space on its narrower side, in em, from iconGeometry's sideBearing (checked by
// iconMetrics.test.ts). Sides differ by at most a twentieth. Pills pull edge icons out by this (`glyphBleed`) to look
// even.
export const ICON_SIDE_BEARING: Readonly<Partial<Record<IconName, number>>> = {
  add: 0.208,
  check_box: 0.125,
  close: 0.216,
  expand_less: 0.25,
  expand_more: 0.25,
  lightbulb: 0.188,
  location_on: 0.167,
  map: 0.125,
  payments: 0.042,
  person: 0.167,
  schedule: 0.083,
  // The category glyphs (CATEGORY_ICON).
  directions_walk: 0.216,
  explore: 0.083,
  forest: 0,
  landscape: 0.042,
  museum: 0.083,
  pedal_bike: 0,
  restaurant: 0.167,
  terrain: 0.042,
  water: 0.083,
};

/** A negative margin pulling `icon` out by its side bearing (0 if it isn't listed). */
export function glyphBleed(icon: IconName): string {
  const em = ICON_SIDE_BEARING[icon] ?? 0;
  return em ? `-${em}em` : '0';
}

// Pin glyphs' optical offset in em (#291), from iconGeometry's opticalOffset:
// weighted toward the center of mass, as the eye sees. Offsets within 0.005
// (explore) are omitted.
export const ICON_OPTICAL_OFFSET: Readonly<Partial<Record<PinIconName, { x: number; y: number }>>> = {
  check: { x: -0.001, y: 0.017 },
  directions_walk: { x: -0.012, y: 0.008 },
  forest: { x: -0.007, y: 0.019 },
  home: { x: 0, y: 0.026 },
  landscape: { x: 0.011, y: 0.066 },
  museum: { x: 0, y: 0.04 },
  pedal_bike: { x: 0.005, y: 0.058 },
  restaurant: { x: 0.003, y: -0.064 },
  terrain: { x: 0.011, y: 0.066 },
  water: { x: 0, y: 0.023 },
};

/** A transform that moves `icon` to where it looks centred ('' if it's there already). */
export function glyphNudge(icon: PinIconName): string {
  const off = ICON_OPTICAL_OFFSET[icon];
  return off ? `transform:translate(${-off.x}em,${-off.y}em);` : '';
}
