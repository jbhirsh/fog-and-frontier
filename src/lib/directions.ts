/**
 * "Get directions" (#87): Apple Maps on Apple, else Google Maps. Only the
 * destination, so routing starts from the device. No label: Apple's `q` would
 * search the name instead, and Google's URL has none.
 */

export interface Coords {
  lat?: number | null;
  lng?: number | null;
}

/** The parts of `navigator` that say which platform the browser runs on. */
export interface PlatformHints {
  userAgent?: string;
  platform?: string;
  userAgentData?: { platform?: string };
}

// iPadOS 13+ Safari reports a desktop Mac user agent, which 'mac' covers.
// Matched case-insensitively against the user agent, `navigator.platform`
// ('iPhone', 'MacIntel') and the client-hints platform ('macOS').
const APPLE_TOKENS = ['iphone', 'ipad', 'ipod', 'mac'];

const APPLE_MAPS = 'https://maps.apple.com/';
const GOOGLE_MAPS_DIR = 'https://www.google.com/maps/dir/';

/** Whether the browser runs on an Apple platform (iOS, iPadOS or macOS). */
export function isApplePlatform(hints: PlatformHints = navigator): boolean {
  const text = [hints.userAgentData?.platform, hints.platform, hints.userAgent].join(' ').toLowerCase();
  return APPLE_TOKENS.some((token) => text.includes(token));
}

/**
 * Directions URL to `coords`, or null if missing, non-finite or out of range.
 */
export function directionsUrl(coords: Coords | null | undefined, apple: boolean): string | null {
  const lat = coords?.lat;
  const lng = coords?.lng;
  if (!isCoordinate(lat, 90) || !isCoordinate(lng, 180)) return null;
  const destination = `${lat},${lng}`;
  if (apple) {
    return `${APPLE_MAPS}?${new URLSearchParams({ daddr: destination })}`;
  }
  return `${GOOGLE_MAPS_DIR}?${new URLSearchParams({ api: '1', destination })}`;
}

function isCoordinate(value: number | null | undefined, limit: number): value is number {
  return Number.isFinite(value) && Math.abs(value as number) <= limit;
}
