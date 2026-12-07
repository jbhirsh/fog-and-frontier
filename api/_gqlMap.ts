import type {
  Trip,
  TripActivity,
  TripInvite,
  TripListItem,
  TripMember,
  TripVote,
} from './_trips.js';
import { toRegion } from './_regions.js';

// Files in api/ that start with `_` are not exposed as routes by Vercel.
//
// Boundary mappers: DB snake_case domain objects → GraphQL camelCase shapes
// (schema decision #1). DateTimeISO timestamps are passed as raw epoch-ms
// numbers — the DateTimeISO scalar serializes a number straight to ISO. Date
// fields (startDate/endDate) are passed as the DB 'YYYY-MM-DD' strings (the
// Date scalar passes a valid date-string through). LocalTime (startTime) is a
// string passthrough.

// --- snapshot null-coercion ------------------------------------------------
// The trip's frozen ActivitySnapshot is all-nullable and must never 500 the
// `trip` query (schema decision #2 / B2). We sanitize each field: a value that
// doesn't fit the shape becomes null rather than letting graphql throw at
// serialization (which an out-of-range enum or malformed nested object would).

const CATEGORIES = new Set([
  'hiking',
  'cycling',
  'water',
  'food',
  'culture',
  'scenic',
  'climbing',
  'camping',
  'other',
]);
const DIFFICULTIES = new Set(['easy', 'moderate', 'advanced']);
const PARK_TYPES = new Set(['national', 'state', 'regional', 'county', 'city', 'private', 'none']);
// What an activity costs (#85); `costTier` is a String the client narrows.
export const COST_TIERS: ReadonlySet<string> = new Set(['free', '$', '$$', '$$$']);

function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}
function num(v: unknown): number | null {
  // Number.isFinite is false for anything but a finite number (it never coerces).
  return Number.isFinite(v) ? (v as number) : null;
}
function bool(v: unknown): boolean | null {
  return typeof v === 'boolean' ? v : null;
}
function isoDate(v: unknown): string | null {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}
function enumVal(v: unknown, set: ReadonlySet<string>): string | null {
  // The set holds only strings, so it holds nothing of any other type.
  return set.has(v as string) ? (v as string) : null;
}
function strArray(v: unknown): string[] | null {
  return Array.isArray(v) ? v.filter((x: unknown): x is string => typeof x === 'string') : null;
}

type LocationShape = { city: string; coords: { lat: number; lng: number } };

// Location/Coords are non-null *within* the object (city: String!, lat/lng:
// Float!), so an invalid location collapses the whole nested object to null —
// graphql then sees a valid Location or null, never a half-built one.
function location(v: unknown): LocationShape | null {
  // Only null and undefined need guarding: any other non-object (a string, a
  // number) has no `city` or `coords`, so it falls through to null below.
  if (v == null) return null;
  const obj = v as Record<string, unknown>;
  const city = str(obj.city);
  if (city === null) return null;
  const coordsRaw = obj.coords;
  if (coordsRaw == null) return null;
  const coords = coordsRaw as Record<string, unknown>;
  const lat = num(coords.lat);
  const lng = num(coords.lng);
  if (lat === null || lng === null) return null;
  return { city, coords: { lat, lng } };
}

export type SnapshotShape = {
  id: string | null;
  name: string | null;
  shortDescription: string | null;
  longDescription: string | null;
  category: string | null;
  region: string | null;
  parkType: string | null;
  location: LocationShape | null;
  duration: string | null;
  durationDetail: string | null;
  difficulty: string | null;
  dogFriendly: boolean | null;
  coverImage: string | null;
  coverCredit: string | null;
  galleryImages: string[] | null;
  allTrailsUrl: string | null;
  allTrailsRating: number | null;
  hikeDistanceMiles: number | null;
  hikeElevationFeet: number | null;
  cuisine: string | null;
  priceRange: string | null;
  costTier: string | null;
  hours: string | null;
  reservationUrl: string | null;
  menuUrl: string | null;
  dietary: string[] | null;
  sourceUrl: string | null;
  dogRulesUrl: string | null;
  cardLine: string | null;
  cardName: string | null;
  completed: boolean | null;
  completedDate: string | null;
  notes: string | null;
  contributors: string[] | null;
};

function coerceSnapshot(raw: unknown): SnapshotShape | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  return {
    id: str(r.id),
    name: str(r.name),
    shortDescription: str(r.shortDescription),
    longDescription: str(r.longDescription),
    category: enumVal(r.category, CATEGORIES),
    // An id saved before #274 ("oregon") reads as the region it is now.
    region: toRegion(r.region) ?? str(r.region),
    parkType: enumVal(r.parkType, PARK_TYPES),
    location: location(r.location),
    duration: str(r.duration),
    durationDetail: str(r.durationDetail),
    difficulty: enumVal(r.difficulty, DIFFICULTIES),
    dogFriendly: bool(r.dogFriendly),
    coverImage: str(r.coverImage),
    coverCredit: str(r.coverCredit),
    galleryImages: strArray(r.galleryImages),
    allTrailsUrl: str(r.allTrailsUrl),
    allTrailsRating: num(r.allTrailsRating),
    hikeDistanceMiles: num(r.hikeDistanceMiles),
    hikeElevationFeet: num(r.hikeElevationFeet),
    cuisine: str(r.cuisine),
    priceRange: str(r.priceRange),
    costTier: enumVal(r.costTier, COST_TIERS),
    hours: str(r.hours),
    reservationUrl: str(r.reservationUrl),
    menuUrl: str(r.menuUrl),
    dietary: strArray(r.dietary),
    sourceUrl: str(r.sourceUrl),
    dogRulesUrl: str(r.dogRulesUrl),
    cardLine: str(r.cardLine),
    cardName: str(r.cardName),
    completed: bool(r.completed),
    completedDate: isoDate(r.completedDate),
    notes: str(r.notes),
    contributors: strArray(r.contributors),
  };
}

// --- input-side date conversion --------------------------------------------
// The graphql `Date` scalar's parseValue turns a 'YYYY-MM-DD' input into a JS
// Date object (UTC midnight), so a resolver receiving a Date-typed input field
// must convert it back to the 'YYYY-MM-DD' string we persist. `undefined`
// (field absent) and `null` (explicit clear) are passed through unchanged so
// the absent-vs-null semantics in patchTrip survive the round trip.
export function dateToIso(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'string') return v;
  return null; // null (an explicit clear) and anything else
}

// --- catalog activity ------------------------------------------------------
// Catalog rows are stored as camelCase JSON (the client Activity model).
// saveActivity echoes its schema-validated input through here, so we pass the
// object through and let graphql pick the schema fields, only ensuring `id`
// (from the row column) and normalizing parkType/completedDate. Rows read back
// from the table go through parseCatalogActivity below instead.
export function mapCatalogActivity(
  parsed: Record<string, unknown>,
  id: string,
): Record<string, unknown> {
  return {
    ...parsed,
    id: typeof parsed.id === 'string' ? parsed.id : id,
    // parkType is an enum; coerce an out-of-range value to null so the public
    // `activities` query can't be 500'd by a stray park designation.
    parkType: enumVal(parsed.parkType, PARK_TYPES),
    completedDate: isoDate(parsed.completedDate),
    parentId: parentIdFor(parsed.parentId, id),
  };
}

// The park an activity is part of (#269): another activity's id, never its own.
function parentIdFor(parentId: unknown, id: string): string | null {
  return typeof parentId === 'string' && parentId && parentId !== id ? parentId : null;
}

// Fields `Activity` declares non-null (api/_schema.ts) besides `id`, which the
// row column always supplies.
const REQUIRED_CATALOG_FIELDS = [
  'name',
  'shortDescription',
  'category',
  'region',
  'location',
  'duration',
  'coverImage',
] as const;

export type CatalogParseResult =
  { ok: true; activity: Record<string, unknown> } | { ok: false; invalid: string[] };

// Read-side guard for a stored catalog row. Rows can be written outside
// saveActivity's input checks (the scripts/ backfills write `a` directly), and
// `activities` is `[Activity!]!`: one row graphql can't serialize fails the
// whole public query. So every field is coerced to the shape the schema
// declares (via the same helpers as coerceSnapshot): a bad optional field
// becomes null, and a row missing or mangling a required one is rejected,
// naming the offending fields so the caller can skip and log it.
export function parseCatalogActivity(raw: unknown, rowId: string): CatalogParseResult {
  if (Array.isArray(raw)) return { ok: false, invalid: ['(not an object)'] };
  const coerced = coerceSnapshot(raw);
  if (!coerced) return { ok: false, invalid: ['(not an object)'] };
  const invalid = REQUIRED_CATALOG_FIELDS.filter((f) => coerced[f] === null);
  if (invalid.length > 0) return { ok: false, invalid };
  const id = coerced.id ?? rowId;
  return {
    ok: true,
    activity: {
      ...coerced,
      id,
      parentId: parentIdFor((raw as { parentId?: unknown }).parentId, id),
    },
  };
}

// --- trip family -----------------------------------------------------------

export function mapTripActivity(a: TripActivity) {
  return {
    id: a.id,
    tripId: a.trip_id,
    activityId: a.activity_id,
    addedByEmail: a.added_by_email,
    addedAt: a.added_at,
    dayIndex: a.day_index,
    startTime: a.start_time,
    displayOrder: a.display_order,
    snapshot: coerceSnapshot(a.snapshot),
  };
}

function mapTripMember(m: TripMember) {
  return {
    email: m.email,
    displayName: m.display_name,
    addedByEmail: m.added_by_email,
    addedAt: m.added_at,
    isCreator: m.is_creator,
  };
}

export function mapTripInvite(i: TripInvite) {
  return {
    inviteToken: i.invite_token,
    invitedEmail: i.invited_email,
    invitedByEmail: i.invited_by_email,
    invitedAt: i.invited_at,
  };
}

export function mapTripVote(v: TripVote) {
  return {
    tripActivityId: v.trip_activity_id,
    memberEmail: v.member_email,
    value: v.value,
  };
}

export function mapTrip(t: Trip) {
  return {
    id: t.id,
    creatorEmail: t.creator_email,
    title: t.title,
    description: t.description,
    startDate: t.start_date,
    endDate: t.end_date,
    coverImageUrl: t.cover_image_url,
    status: t.status,
    createdAt: t.created_at,
    markedPastAt: t.marked_past_at,
    activities: t.activities.map(mapTripActivity),
    members: t.members.map(mapTripMember),
    invites: t.invites.map(mapTripInvite),
    votes: t.votes.map(mapTripVote),
  };
}

export function mapTripListItem(t: TripListItem) {
  return {
    id: t.id,
    creatorEmail: t.creator_email,
    title: t.title,
    description: t.description,
    startDate: t.start_date,
    endDate: t.end_date,
    coverImageUrl: t.cover_image_url,
    status: t.status,
    createdAt: t.created_at,
    markedPastAt: t.marked_past_at,
    scheduledCount: t.scheduled_count,
    unscheduledCount: t.unscheduled_count,
  };
}
