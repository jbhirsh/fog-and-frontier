import { checkCardCopy, withStoredCardCopy } from '../_cardCopy.js';
import { db } from '../_db.js';
import { badInput, conflict } from '../_gqlError.js';
import { findDuplicates, freeId, type CatalogPlace } from '../_duplicates.js';
import { COST_TIERS, dateToIso, mapCatalogActivity, parseCatalogActivity } from '../_gqlMap.js';
import { isSavableUrl } from '../_links.js';
import { logServerError } from '../_log.js';
import { checkParent, parentIdOf, releaseSubItems } from '../_parents.js';
import { toRegion } from '../_regions.js';
import { requireOwnerCtx, type GqlContext } from '../_gqlContext.js';
import { forgetCatalog } from './driving.js';
import { deleteBlobs, deletePhotosOf, pathnamesFrom } from './photos.js';

// Catalog activities (`a` table) + completion overrides (`c` table). Reads are
// public; writes are owner-gated. Activities are stored as camelCase JSON, so
// reads parse and validate each row (parseCatalogActivity) and writes
// JSON.stringify the input.

// libsql types row values as InValue. Ids are string or number; else skip, never
// String() into "[object ArrayBuffer]". Narrowing to strings alone once dropped
// every production row (#1's first attempt).
function rowIdToString(id: unknown): string | null {
  if (typeof id === 'string') return id;
  if (typeof id === 'number') return id.toString();
  return null;
}

// An unservable stored row. Skipping stops it failing the whole catalog;
// logging its id tells the owner to fix it.
function skipCatalogRow(id: string, reason: string): void {
  logServerError(new Error(`skipped invalid catalog row: ${reason}`), {
    route: '/api/graphql',
    detail: `activities: row id ${id}`,
  });
}

// The parsed catalog, newest first; also what trip suggestions rank (#78).
export async function catalogActivities() {
  const rs = await db().execute('SELECT id, j FROM a ORDER BY t DESC');
  const out: Record<string, unknown>[] = [];
  for (const row of rs.rows) {
    const id = rowIdToString(row.id);
    if (!id) continue;
    const j = row.j;
    if (typeof j !== 'string') {
      skipCatalogRow(id, 'no JSON');
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(j);
    } catch {
      skipCatalogRow(id, 'malformed JSON');
      continue;
    }
    const result = parseCatalogActivity(parsed, id);
    if (!result.ok) {
      skipCatalogRow(id, `invalid ${result.invalid.join(', ')}`);
      continue;
    }
    out.push(result.activity);
  }
  return out;
}

async function completed() {
  const rs = await db().execute('SELECT id, v FROM c');
  const out: { id: string; completed: boolean }[] = [];
  for (const row of rs.rows) {
    const id = rowIdToString(row.id);
    if (!id) continue;
    out.push({ id, completed: Number(row.v) === 1 });
  }
  return out;
}

/** The most a stored activity's JSON may hold. */
export const MAX_ACTIVITY_JSON = 8000;

export type ActivityInput = Record<string, unknown> & {
  completedDate?: unknown;
  contributors?: string[] | null;
};

// Persisted catalog JSON from SaveActivityInput, splicing in `id`. The `completedDate`
// Date becomes 'YYYY-MM-DD'; absent stays absent (JSON.stringify drops undefined), as
// does uncredited `contributors`.
export function buildStoredActivity(
  id: string,
  activity: ActivityInput,
  contributors: string[] | undefined,
): Record<string, unknown> {
  return {
    id,
    ...activity,
    contributors,
    completedDate: dateToIso(activity.completedDate),
  };
}

// Enough for a few people who suggested the same place together.
const MAX_CONTRIBUTORS = 10;

// The list stored on a row. Anything unreadable (no row, malformed JSON, a
// non-object) counts as no list.
function storedContributors(j: unknown): string[] {
  try {
    const list = (JSON.parse(String(j)) as { contributors?: unknown }).contributors;
    return Array.isArray(list) ? list.filter((e: unknown): e is string => typeof e === 'string') : [];
  } catch {
    return [];
  }
}

// Who to credit (#9). Omitted credits the caller on new activities, keeps existing
// lists, and leaves pre-#9 ones uncredited for backfill. Given lists need at
// least one name; new names must be `users` accounts. Already-credited ones aren't rechecked.
async function resolveContributors(
  row: Record<string, unknown> | undefined,
  given: string[] | null | undefined,
  callerEmail: string,
): Promise<string[] | undefined> {
  const stored = storedContributors(row?.j);
  if (given == null) {
    if (!row) return [callerEmail];
    return stored.length > 0 ? stored : undefined;
  }
  const emails = [...new Set(given.map((e) => e.trim().toLowerCase()))].filter((e) => e !== '');
  if (emails.length === 0) throw badInput('contributors must name at least one person');
  if (emails.length > MAX_CONTRIBUTORS) {
    throw badInput(`at most ${MAX_CONTRIBUTORS} contributors`);
  }
  const added = emails.filter((e) => !stored.includes(e));
  if (added.length > 0) {
    const known = await db().execute({
      sql: `SELECT email FROM users WHERE email IN (${added.map(() => '?').join(', ')})`,
      args: added,
    });
    const found = new Set(known.rows.map((r) => r.email));
    const unknown = added.filter((e) => !found.has(e));
    if (unknown.length > 0) throw badInput(`not a known account: ${unknown.join(', ')}`);
  }
  return emails;
}

// The catalog as places to match a new activity against (#17).
export async function catalogPlaces(): Promise<CatalogPlace[]> {
  return (await catalogActivities()).map((a) => {
    const location = a.location as { city: string; coords: { lat: number; lng: number } };
    return {
      id: a.id as string,
      name: a.name as string,
      city: location.city,
      ...location.coords,
    };
  });
}

// Public, like the catalog it reads: it says only which saved activities
// look like the given name and pin.
async function checkDuplicate(_parent: unknown, args: { name: string; lat: number; lng: number }) {
  if (args.name.length > 200) throw badInput('name too long');
  return findDuplicates(args, await catalogPlaces());
}

async function rowById(id: string) {
  const rs = await db().execute({ sql: 'SELECT j FROM a WHERE id = ?', args: [id] });
  return rs.rows[0];
}

// What schema types can't check about an activity's input.
export function checkActivityInput(activity: ActivityInput): void {
  // Saved as the region it names (#274), so an id from before reads as now.
  const region = toRegion(activity.region);
  if (!region) throw badInput('region must be a California area or an ISO 3166 code');
  activity.region = region;
  const costTier = activity.costTier;
  if (costTier != null && !COST_TIERS.has(costTier as string)) {
    throw badInput('costTier must be free, $, $$ or $$$');
  }
  // Shown as links, so a web page or nothing.
  for (const field of ['sourceUrl', 'dogRulesUrl'] as const) {
    const url = activity[field];
    if (url != null && !isSavableUrl(url, null)) throw badInput(`${field} must be a web address`);
  }
  // Written to fit a phone's card (#295), never cut short there.
  checkCardCopy(activity);
}

/** Refuses a new activity with a high-confidence look-alike in the catalog (#17). */
export async function refuseDuplicate(activity: ActivityInput): Promise<void> {
  const location = activity.location as { coords: { lat: number; lng: number } };
  const same = findDuplicates({ name: activity.name as string, ...location.coords }, await catalogPlaces()).find(
    (m) => m.confidence === 'high',
  );
  if (same) throw conflict(`looks like a duplicate of ${same.name}`, 'duplicate');
}

/** `id`, or the first `id-2`, `id-3`, … no catalog row has. */
export function freeCatalogId(id: string): Promise<string> {
  return freeId(id, async (candidate) => (await rowById(candidate)) !== undefined);
}

async function saveActivity(
  _parent: unknown,
  {
    input,
  }: {
    input: {
      id: string;
      activity: ActivityInput;
      create?: boolean | null;
      allowDuplicate?: boolean | null;
    };
  },
  ctx: GqlContext,
) {
  const caller = requireOwnerCtx(ctx);
  if (!input.id) throw badInput('missing id');
  checkActivityInput(input.activity);
  // The park it's part of (#269); a new activity has no sub-items yet.
  await checkParent(input.create ? null : input.id, input.activity.parentId);
  if (input.create) {
    // A lookalike new activity (#17) waits for the owner's say; this backstops the
    // client's check. Then take a free id: saving over a taken slug would replace
    // another place.
    if (!input.allowDuplicate) await refuseDuplicate(input.activity);
    const contributors = await resolveContributors(undefined, input.activity.contributors, caller.email);
    // Free-id check and write aren't atomic, so concurrent creates can pick
    // one id. The insert never replaces: on conflict, take the next.
    for (let attempt = 0; attempt < MAX_CREATE_ATTEMPTS; attempt++) {
      const id = await freeCatalogId(input.id);
      const { stored, json } = storedJson(id, input.activity, contributors);
      const rs = await db().execute({
        sql: 'INSERT INTO a (id, j, t) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING',
        args: [id, json, Date.now()],
      });
      if (rs.rowsAffected === 1) {
        forgetCatalog(); // road miles (#66) pick up a new pin
        return { activity: mapCatalogActivity(stored, id) };
      }
    }
    throw conflict('another activity took this id; try saving again');
  }
  const id = input.id;
  const row = await rowById(id);
  const contributors = await resolveContributors(row, input.activity.contributors, caller.email);
  // As with contributors, omitted park or card copy (#295) keeps the stored
  // one; null clears.
  const activity = withStoredCardCopy(
    input.activity.parentId === undefined
      ? { ...input.activity, parentId: parentIdOf(row?.j) ?? undefined }
      : input.activity,
    row?.j,
  );
  const { stored, json } = storedJson(id, activity, contributors);
  await db().execute({
    sql: 'INSERT INTO a (id, j, t) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET j = excluded.j, t = excluded.t',
    args: [id, json, Date.now()],
  });
  forgetCatalog(); // road miles (#66) pick up a moved pin
  return { activity: mapCatalogActivity(stored, id) };
}

// How many next-free ids a create tries before giving up (each is a race lost).
export const MAX_CREATE_ATTEMPTS = 3;

function storedJson(id: string, activity: ActivityInput, contributors: string[] | undefined) {
  const stored = buildStoredActivity(id, activity, contributors);
  const json = JSON.stringify(stored);
  if (json.length > MAX_ACTIVITY_JSON) throw badInput('activity too large');
  return { stored, json };
}

async function deleteActivity(_parent: unknown, { input }: { input: { id: string } }, ctx: GqlContext) {
  requireOwnerCtx(ctx);
  const id = input.id;
  if (!id) throw badInput('missing id');
  // Reviews (#184) and photos (#19) have own tables: cascade, or a reused id inherits
  // them. One batch keeps rows consistent; a park's hikes and stops (#269) go standalone.
  // Blobs follow, failures logged: only unlisted blobs remain.
  const results = await db().batch(
    [
      { sql: 'DELETE FROM a WHERE id = ?', args: [id] },
      { sql: 'DELETE FROM activity_reviews WHERE activity_id = ?', args: [id] },
      deletePhotosOf(id),
      releaseSubItems(id),
    ],
    'write',
  );
  forgetCatalog();
  try {
    await deleteBlobs(pathnamesFrom(results[2]?.rows ?? []));
  } catch (err) {
    logServerError(err, {
      route: '/api/graphql',
      detail: `deleteActivity: photos of ${id} left in Blob`,
    });
  }
  return { deletedId: id };
}

async function setCompleted(
  _parent: unknown,
  { input }: { input: { id: string; value?: boolean | null } },
  ctx: GqlContext,
) {
  requireOwnerCtx(ctx);
  const id = input.id;
  if (!id) throw badInput('missing id');
  // value null/absent clears the override; true/false sets it.
  if (input.value == null) {
    await db().execute({ sql: 'DELETE FROM c WHERE id = ?', args: [id] });
    return { id, completed: null };
  }
  await db().execute({
    sql: 'INSERT INTO c (id, v) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET v = excluded.v',
    args: [id, input.value ? 1 : 0],
  });
  return { id, completed: input.value };
}

// Contributors are for signed-in eyes only (#9): the server drops them
// when signed out, not trusting the client.
function contributorsField(parent: { contributors?: string[] | null }, _args: unknown, ctx: GqlContext) {
  return ctx.caller ? (parent.contributors ?? null) : null;
}

export const activityFields = { contributors: contributorsField };

export const catalogQuery = { activities: catalogActivities, completed, checkDuplicate };
export const catalogMutation = { saveActivity, deleteActivity, setCompleted };
