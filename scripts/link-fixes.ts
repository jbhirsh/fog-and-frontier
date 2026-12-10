/**
 * Replacements for dead catalog links, written straight to production once
 * proved (#421; the owner chose no PR). The weekly link audit
 * (.github/workflows/links.yml) hands the links still dead after a re-check
 * to Claude, whose read-only pass leaves one data file, never committed,
 * `data/link-fixes.json`:
 *
 *   { "entries": [{ "id": "<activity>", "field": "menuUrl",
 *                   "old": "<the dead link>", "new": "<its replacement>",
 *                   "why": "<where the new one came from>" }] }
 *
 * Usage (`npm run links:fixes -- <command> <files…>`, which loads
 * scripts/ts-resolve.ts so the API's modules run under plain node):
 *   check <files>  In the apply job, before any token: each entry
 *                  follows the rules below, production's activity still holds
 *                  `old` (the public `activities` query, no secret), and `new`
 *                  answers as the audit's own probe judges a link. Exits 1 on
 *                  any problem. Writes nothing.
 *   apply <files>  After check passed, in the `Production` environment
 *                  (links.yml's apply job): reads each activity's
 *                  row, checks every entry against it first (the field still
 *                  holds `old`, the row after the change still parses as the
 *                  catalog reads it, `parseCatalogActivity`, and fits
 *                  MAX_ACTIVITY_JSON), and stops before writing anything if one
 *                  fails. Then one transaction changes each link only where
 *                  it still holds `old`, sets `t` as saveActivity does, and
 *                  the activities are read back through the public API. An
 *                  entry whose link changed since, or whose activity is gone,
 *                  is reported as skipped, so applying a file twice changes
 *                  nothing. Needs
 *                  TURSO_HOST and TURSO_LINK_FIXES_TOKEN (a token that can
 *                  only read and update table `a`).
 *
 * The rules for an entry, which `check` and `apply` both hold:
 *   - the field is one of FIX_FIELDS: never `allTrailsUrl` (AllTrails answers
 *     every script with 403, so a replacement can't be checked) or
 *     `sourceUrl` (where the activity came from, a record and not a link to
 *     keep alive);
 *   - `new` is an https link a save would keep (api/_links.ts), a dog rules
 *     link a page of the place's own (isDogRulesPage), and a cover image on a
 *     host in CDN_HOSTS (a new image host needs a code change, #421);
 *   - never the smoke check's activity (SENTINEL_ID), which every PR's
 *     smoke check reads;
 *   - at most MAX_ENTRIES a file, one per activity and field.
 * Each run's summary lists every change with its old value, so any one can be
 * put back by hand.
 */

import { appendFileSync, readFileSync } from 'node:fs';
import { parseCatalogActivity } from '../api/_gqlMap.ts';
import { isDogRulesPage, isSavableUrl } from '../api/_links.ts';
import { CDN_HOSTS } from '../src/lib/imageCdn.ts';
import { fetchCatalog, probe } from './check-links.mjs';
import { judge } from './link-check.mjs';
import { ScriptError, runAsScript } from './run-as-script.ts';

/** The link fields a fix may change. */
export const FIX_FIELDS = ['menuUrl', 'reservationUrl', 'dogRulesUrl', 'coverImage'] as const;

export type FixField = (typeof FIX_FIELDS)[number];

/** The most entries one file may hold. */
export const MAX_ENTRIES = 50;

/**
 * The longest activity JSON a save writes: api/_resolvers/catalog.ts's, which
 * a test holds this equal to (importing it would need the database client).
 */
export const MAX_ACTIVITY_JSON = 8000;

/** The smoke check's activity (scripts/smoke.mjs; a test holds them equal). */
export const SENTINEL_ID = 'the-horse-park-at-woodside';

const PRODUCTION = 'https://fog-and-frontier.vercel.app';

export type Entry = { id: string; field: FixField; old: string; new: string; why: string };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** What's wrong with a new link for this field, or null. */
export function linkProblem(field: FixField, url: string): string | null {
  if (!URL.canParse(url) || new URL(url).protocol !== 'https:') return 'is not an https link';
  if (!isSavableUrl(url, null)) return 'is not a link a save keeps';
  if (field === 'dogRulesUrl' && !isDogRulesPage(url))
    return "is a listing site, not the place's own page";
  if (field === 'coverImage' && !(CDN_HOSTS as readonly string[]).includes(new URL(url).hostname)) {
    return 'is not on an image host the app serves (CDN_HOSTS)';
  }
  return null;
}

/**
 * A fixes file's entries, or what's wrong with it. Never throws: the file is
 * Claude's, read as untrusted text.
 */
export function parseFixes(text: string): { entries: Entry[] } | { problems: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { problems: ['not JSON'] };
  }
  if (!isRecord(raw) || !Array.isArray(raw.entries)) return { problems: ['no `entries` list'] };
  const list: unknown[] = raw.entries;
  if (list.length === 0) return { problems: ['no entries'] };
  if (list.length > MAX_ENTRIES) return { problems: [`more than ${MAX_ENTRIES} entries`] };
  const problems: string[] = [];
  const entries: Entry[] = [];
  const seen = new Set<string>();
  list.forEach((item, i) => {
    const at = `entry ${i + 1}`;
    if (!isRecord(item)) return problems.push(`${at}: not an object`);
    const { id, field, old, why } = item;
    const next = item.new;
    if (!isText(id)) return problems.push(`${at}: no id`);
    if (!(FIX_FIELDS as readonly unknown[]).includes(field)) {
      return problems.push(`${at}: field must be one of ${FIX_FIELDS.join(', ')}`);
    }
    if (!isText(old) || !isText(next) || !isText(why)) {
      return problems.push(`${at}: old, new and why must be text`);
    }
    const f = field as FixField;
    if (id === SENTINEL_ID)
      return problems.push(`${at}: the smoke check's activity is never changed`);
    if (next === old) return problems.push(`${at}: new is the old link`);
    const bad = linkProblem(f, next);
    if (bad) return problems.push(`${at}: new ${bad}`);
    const key = `${id} ${f}`;
    if (seen.has(key)) return problems.push(`${at}: ${id}'s ${f} is in the file twice`);
    seen.add(key);
    entries.push({ id, field: f, old, new: next, why });
  });
  return problems.length > 0 ? { problems } : { entries };
}

/** Every file's entries, or every problem, each named by its file. */
export function readFiles(
  files: string[],
  read: (file: string) => string = (f) => readFileSync(f, 'utf8'),
): Entry[] {
  if (files.length === 0) throw new ScriptError('name the fixes files to read', 2);
  const problems: string[] = [];
  const entries: Entry[] = [];
  for (const file of files) {
    let text: string;
    try {
      text = read(file);
    } catch {
      problems.push(`${file}: can't be read`);
      continue;
    }
    const parsed = parseFixes(text);
    if ('problems' in parsed) problems.push(...parsed.problems.map((p) => `${file}: ${p}`));
    else entries.push(...parsed.entries);
  }
  const keys = entries.map((e) => `${e.id} ${e.field}`);
  const twice = keys.filter((k, i) => keys.indexOf(k) !== i);
  for (const key of new Set(twice)) problems.push(`${key.replace(' ', "'s ")} is in two files`);
  if (problems.length > 0) throw new ScriptError(problems.join('\n'), 1);
  return entries;
}

/**
 * Whether a stored link is `old`. Trimmed on both sides: the audit lists a
 * link trimmed (link-check.mjs), so a value stored with spaces around it
 * still matches, here and in apply's UPDATE.
 */
export const holds = (value: unknown, old: string) =>
  typeof value === 'string' && value.trim() === old.trim();

/**
 * One activity's row after the change, or why not: the field must still
 * hold `old`, and the row must still parse as the catalog reads it and fit.
 */
export function changeRow(
  j: string,
  entry: Entry,
): { ok: true; json: string } | { ok: false; why: string; skip?: boolean } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(j);
  } catch {
    return { ok: false, why: 'its row is not JSON' };
  }
  if (!isRecord(parsed)) return { ok: false, why: 'its row is not an object' };
  if (!holds(parsed[entry.field], entry.old)) {
    return { ok: false, why: `${entry.field} no longer holds the old link`, skip: true };
  }
  const changed = { ...parsed, [entry.field]: entry.new };
  const json = JSON.stringify(changed);
  if (json.length > MAX_ACTIVITY_JSON) return { ok: false, why: 'the row would be too long' };
  const result = parseCatalogActivity(changed, entry.id);
  if (!result.ok)
    return { ok: false, why: `the catalog would refuse it (${result.invalid.join(', ')})` };
  return { ok: true, json };
}

/** A Markdown table cell: one line, no pipe. */
const cell = (v: string) => v.replace(/\s+/g, ' ').replaceAll('|', '\\|');

/** The run's table: each entry, its old and new link, and what happened. */
export function table(rows: { entry: Entry; result: string }[]) {
  return [
    '| Activity | Field | Old | New | Result |',
    '|---|---|---|---|---|',
    ...rows.map(
      ({ entry: e, result }) =>
        `| \`${cell(e.id)}\` | ${e.field} | ${cell(e.old)} | ${cell(e.new)} | ${cell(result)} |`,
    ),
  ].join('\n');
}

type Net = { fetch: typeof fetch };

export type Deps = {
  env: Record<string, string | undefined>;
  net: Net;
  read?: (file: string) => string;
  write: (markdown: string) => void;
  now: () => number;
};

const NET: Net = { fetch: (...args) => fetch(...args) };

type Activity = Record<string, unknown> & { id?: unknown };

/** A field's value as the table shows it. */
const shown = (value: unknown) =>
  typeof value === 'string' ? value : value == null ? 'nothing' : JSON.stringify(value);

const byId = (activities: Activity[]) => new Map(activities.map((a) => [String(a.id), a]));

/** `check`: resolves to the exit code. */
export async function check(files: string[], deps: Deps) {
  const entries = readFiles(files, deps.read);
  const base = deps.env.LINKS_BASE_URL ?? PRODUCTION;
  const live = byId((await fetchCatalog(base, deps.net)) as Activity[]);
  const rows: { entry: Entry; result: string }[] = [];
  let failed = false;
  for (const entry of entries) {
    const activity = live.get(entry.id);
    let result: string;
    if (!activity) result = 'no such activity in the catalog';
    else if (!holds(activity[entry.field], entry.old)) {
      result = `${entry.field} holds ${shown(activity[entry.field])}, not the old link`;
    } else {
      const link = { url: entry.new, image: entry.field === 'coverImage' };
      const verdict = judge(link, await probe(entry.new, deps.net));
      result =
        verdict.verdict === 'ok'
          ? `ok: new answers ${verdict.reason}`
          : `new is ${verdict.verdict}: ${verdict.reason}`;
    }
    if (!result.startsWith('ok')) failed = true;
    rows.push({ entry, result });
  }
  deps.write(`# Link fixes: check\n\n${table(rows)}\n`);
  return failed ? 1 : 0;
}

type Value = { type: string; value?: string };
type Stmt = { sql: string; args?: Value[] };
type StmtResult = { rows?: Value[][]; affected_row_count?: number };
type PipelineResult = {
  type: string;
  response?: {
    result?: StmtResult & {
      step_results?: (StmtResult | null)[];
      step_errors?: ({ message?: string } | null)[];
    };
  };
  error?: { message?: string };
};

/** One request to Turso's pipeline, each request's result in order. */
async function pipeline(
  requests: Record<string, unknown>[],
  deps: Deps,
): Promise<NonNullable<PipelineResult['response']>['result'][]> {
  const host = deps.env.TURSO_HOST;
  const token = deps.env.TURSO_LINK_FIXES_TOKEN;
  if (!host || !token)
    throw new ScriptError('TURSO_HOST and TURSO_LINK_FIXES_TOKEN must be set', 2);
  const res = await deps.net.fetch(`https://${host}/v2/pipeline`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({
      requests: [...requests, { type: 'close' }],
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error(
      `Turso refused the token (HTTP ${res.status}): it may have expired. Make a new one with \`turso db tokens create fog-and-frontier-prod -p a:data_read,data_update -e 365d\` and store it as the Production environment's TURSO_LINK_FIXES_TOKEN.`,
    );
  }
  if (!res.ok)
    throw new Error(`Turso answered HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as { results?: PipelineResult[] };
  const results = (body.results ?? []).slice(0, requests.length);
  const failed = results.find((r) => r.type !== 'ok');
  if (results.length < requests.length || failed) {
    throw new Error(`Turso refused a statement: ${failed?.error?.message ?? 'no result'}`);
  }
  return results.map((r) => r.response?.result);
}

const text = (value: string): Value => ({ type: 'text', value });

/**
 * Statements as one transaction, in one batch: each runs only when the one
 * before it succeeded, COMMIT only when all did, ROLLBACK otherwise. Resolves
 * to each statement's count of rows changed; throws, with nothing changed,
 * when one failed.
 */
async function transaction(stmts: Stmt[], deps: Deps): Promise<number[]> {
  const ok = (step: number) => ({ type: 'ok', step });
  const commit = stmts.length + 1;
  const steps = [
    { stmt: { sql: 'BEGIN' } },
    ...stmts.map((stmt, i) => ({ stmt, condition: ok(i) })),
    { stmt: { sql: 'COMMIT' }, condition: ok(stmts.length) },
    { stmt: { sql: 'ROLLBACK' }, condition: { type: 'not', cond: ok(commit) } },
  ];
  const [batch] = await pipeline([{ type: 'batch', batch: { steps } }], deps);
  const error = (batch?.step_errors ?? []).find((e) => e);
  const results = batch?.step_results ?? [];
  if (error || !results[commit]) {
    throw new Error(
      `Turso refused the change, so no link changed: ${error?.message ?? 'no result'}`,
    );
  }
  return results.slice(1, commit).map((r) => r?.affected_row_count ?? 0);
}

/** `apply`: resolves to the exit code. */
export async function apply(files: string[], deps: Deps) {
  const entries = readFiles(files, deps.read);
  const ids = [...new Set(entries.map((e) => e.id))];
  const [read] = await pipeline(
    [
      {
        type: 'execute',
        stmt: {
          sql: `SELECT id, j FROM a WHERE id IN (${ids.map(() => '?').join(', ')})`,
          args: ids.map(text),
        },
      },
    ],
    deps,
  );
  const rowsById = new Map((read?.rows ?? []).map(([id, j]) => [id.value ?? '', j.value ?? '']));
  const planned: { entry: Entry; result: string }[] = [];
  for (const entry of entries) {
    const j = rowsById.get(entry.id);
    // An activity deleted since the PR: nothing left to fix.
    const change =
      j === undefined
        ? { ok: false as const, why: 'no such activity', skip: true }
        : changeRow(j, entry);
    const result = change.ok
      ? 'to change'
      : `${change.skip ? 'skipped' : 'refused'}: ${change.why}`;
    planned.push({ entry, result });
  }
  if (planned.some((p) => p.result.startsWith('refused'))) {
    deps.write(
      `# Link fixes: nothing applied\n\nAn entry was refused, so no link changed.\n\n${table(planned)}\n`,
    );
    return 1;
  }
  const writes = planned.filter((p) => p.result === 'to change');
  if (writes.length > 0) {
    const t = String(deps.now());
    const done = await transaction(
      writes.map(({ entry: e }) => ({
        sql: `UPDATE a SET j = json_set(j, '$.${e.field}', ?), t = ? WHERE id = ? AND trim(json_extract(j, '$.${e.field}'), ' ' || char(9, 10, 13)) = ?`,
        args: [text(e.new), { type: 'integer', value: t }, text(e.id), text(e.old.trim())],
      })),
      deps,
    );
    writes.forEach((p, i) => {
      p.result = done[i] === 1 ? 'changed' : 'skipped: changed since it was read';
    });
  }
  // Read back as visitors see them: a row the catalog refused would vanish.
  const changed = writes.filter((p) => p.result === 'changed');
  // A read that fails still leaves the table, with every old value.
  if (changed.length > 0) {
    try {
      const live = byId(
        (await fetchCatalog(deps.env.LINKS_BASE_URL ?? PRODUCTION, deps.net)) as Activity[],
      );
      for (const p of changed) {
        const now = live.get(p.entry.id)?.[p.entry.field];
        if (now !== p.entry.new) p.result = `changed, but the catalog reads ${shown(now)}`;
      }
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      for (const p of changed) p.result = `changed, but the catalog read failed: ${why}`;
    }
  }
  deps.write(
    `# Link fixes: applied\n\nEach old link is here, to put back by hand if one is wrong.\n\n${table(planned)}\n`,
  );
  return planned.some((p) => p.result.startsWith('changed, but')) ? 1 : 0;
}

/** The command line: resolves to the exit code. */
export async function main(
  argv: string[],
  deps: Deps = {
    env: process.env,
    net: NET,
    write: (markdown) => {
      process.stdout.write(markdown);
      const summary = process.env.GITHUB_STEP_SUMMARY;
      if (summary) appendFileSync(summary, markdown);
    },
    now: () => Date.now(),
  },
) {
  const [command, ...files] = argv;
  if (command === 'check') return check(files, deps);
  if (command === 'apply') return apply(files, deps);
  throw new ScriptError('usage: link-fixes.ts check|apply <files…>', 2);
}

runAsScript(import.meta.url, main);
