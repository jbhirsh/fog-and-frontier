#!/usr/bin/env node
/**
 * Production smoke gate: does a deployed build serve what it should?
 *   node scripts/smoke.mjs <baseUrl>
 *   SMOKE_BASE_URL=https://... node scripts/smoke.mjs
 *
 * Exit: 0 pass; 1 regression; 2 no-build stub
 * (no CSS link, API 404: "Builds: [0ms]"
 * preview); 3 usage.
 *
 * Read-only canaries on /api/graphql (#91): catalog floor, and anonymous trips
 * (#58, scripts/smoke-trips.mjs). No prod mutations.
 */

import { judgeTripsCanary, TRIPS_QUERY } from './smoke-trips.mjs';
import { runAsScript } from './run-as-script.ts';

const SENTINEL_ACTIVITY_SLUG = 'the-horse-park-at-woodside';
const TIMEOUT_MS = 15_000;

const EXIT_OK = 0;
const EXIT_REGRESSION = 1;
const EXIT_NOT_BUILT = 2;
const EXIT_USAGE = 3;

/**
 * Runs the checks against a deployment and resolves to the exit code above.
 * The environment and fetch come in as dependencies, for the tests.
 * @param {readonly string[]} argv `[baseUrl]`
 * @param {{ env?: NodeJS.ProcessEnv, fetch?: typeof fetch }} [deps]
 * @returns {Promise<number>}
 */
export async function main(argv, { env = process.env, fetch = globalThis.fetch } = {}) {
  // Regression floor for the activities catalog (incident #24 follow-up). If a
  // deploy would publish fewer activities than the floor, fail closed. Override
  // via MIN_ACTIVITIES env when seeding new content legitimately raises the floor.
  const MIN_ACTIVITIES = Number(env.MIN_ACTIVITIES ?? 64);

  // Preview may read a Turso replica with other rows (divergence seen in CI). So
  // sentinel-by-slug means something only against production's DB. Default strict,
  // for local prod runs.
  const STRICT = (env.SMOKE_ENV ?? 'Production') === 'Production';

  const baseUrl = argv[0] ?? env.SMOKE_BASE_URL;
  if (!baseUrl) {
    console.error('usage: node scripts/smoke.mjs <baseUrl>');
    return EXIT_USAGE;
  }

  // Vercel preview URLs have deployment protection. Bypass via the
  // "Protection Bypass for Automation" secret. Sent both as a header and
  // as a query param so CDN edge auth doesn't strip it.
  const bypass = env.VERCEL_AUTOMATION_BYPASS_SECRET;
  const bypassHeaders = bypass ? { 'x-vercel-protection-bypass': bypass } : {};
  function withBypass(url) {
    if (!bypass) return url;
    const u = new URL(url);
    u.searchParams.set('x-vercel-protection-bypass', bypass);
    u.searchParams.set('x-vercel-set-bypass-cookie', 'true');
    return u.toString();
  }

  const results = [];
  let hadFailure = false;

  // Build-presence signals. We use these to decide between "regression" and
  // "a no-build stub" when something fails. A no-build cached preview returns
  // HTML without a hashed /assets/*.css link and 404s the GraphQL route.
  const signals = {
    cssLinkPresent: false,
    graphqlStatus: null,
  };

  function record(name, ok, detail) {
    results.push({ name, ok, detail });
    hadFailure = hadFailure || !ok;
    const marker = ok ? 'PASS' : 'FAIL';
    console.log(`[${marker}] ${name}${detail ? ` — ${detail}` : ''}`);
  }

  async function fetchWithTimeout(url, opts = {}) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      return await fetch(withBypass(url), {
        ...opts,
        headers: { ...bypassHeaders, ...(opts.headers ?? {}) },
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(t);
    }
  }

  // Read-only GraphQL canary: one POST that pulls both catalog reads at once.
  async function checkGraphql() {
    const url = new URL('/api/graphql', baseUrl).toString();
    let res;
    try {
      res = await fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: '{ activities { id } completed { id } }' }),
      });
    } catch (err) {
      record('POST /api/graphql', false, `request failed: ${err.message ?? err}`);
      return;
    }
    signals.graphqlStatus = res.status;
    if (res.status !== 200) {
      record('POST /api/graphql', false, `expected 200, got ${res.status}`);
      return;
    }
    const ctype = res.headers.get('content-type') ?? '';
    if (!ctype.includes('application/json')) {
      record('POST /api/graphql', false, `expected JSON, got ${ctype}`);
      return;
    }

    let payload;
    try {
      payload = await res.json();
    } catch (err) {
      record('POST /api/graphql', false, `body was not JSON: ${err.message ?? err}`);
      return;
    }

    if (payload?.errors?.length) {
      record(
        'POST /api/graphql',
        false,
        `GraphQL errors: ${payload.errors
          .map((e) => e.message)
          .join('; ')
          .slice(0, 300)}`,
      );
      return;
    }

    const activities = payload?.data?.activities;
    const completed = payload?.data?.completed;
    if (!Array.isArray(activities)) {
      record('POST /api/graphql', false, 'data.activities is not an array');
      return;
    }
    if (!Array.isArray(completed)) {
      record('POST /api/graphql', false, 'data.completed is not an array');
      return;
    }
    record('GraphQL completed read', true, `${completed.length} entries`);

    if (STRICT) {
      if (activities.length === 0) {
        record('GraphQL activities read', false, 'zero activities (DB empty or rows dropped)');
        return;
      }
      if (activities.length < MIN_ACTIVITIES) {
        record(
          'GraphQL activities read',
          false,
          `regression: ${activities.length} activities < MIN_ACTIVITIES floor (${MIN_ACTIVITIES})`,
        );
        return;
      }
      if (!activities.some((a) => a?.id === SENTINEL_ACTIVITY_SLUG)) {
        record(
          'GraphQL activities read',
          false,
          `sentinel "${SENTINEL_ACTIVITY_SLUG}" missing (got ${activities.length} activities; first: ${activities[0]?.id})`,
        );
        return;
      }
      record('GraphQL activities read', true, `${activities.length} activities (≥${MIN_ACTIVITIES}), sentinel present`);
      return;
    }
    record('GraphQL activities read', true, `${activities.length} activities (shape-only check on non-Production)`);
  }

  // Anonymous trips canary (#58): refusing proves the query validates and
  // resolver and auth gate run.
  async function checkTrips() {
    const url = new URL('/api/graphql', baseUrl).toString();
    let res;
    try {
      res = await fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: TRIPS_QUERY }),
      });
    } catch (err) {
      record('GraphQL trips (anonymous)', false, `request failed: ${err.message ?? err}`);
      return;
    }
    const contentType = res.headers.get('content-type') ?? '';
    let payload = null;
    try {
      payload = await res.json();
    } catch (err) {
      // JSON content type with unparseable body is its own failure; other types
      // are reported by judgeTripsCanary.
      if (res.status === 200 && contentType.includes('application/json')) {
        record('GraphQL trips (anonymous)', false, `body was not JSON: ${err.message ?? err}`);
        return;
      }
    }
    const { ok, detail } = judgeTripsCanary({ status: res.status, contentType, payload });
    record('GraphQL trips (anonymous)', ok, detail);
  }

  async function checkHtmlAndCss() {
    const url = new URL('/', baseUrl).toString();
    let html;
    try {
      const res = await fetchWithTimeout(url);
      if (res.status !== 200) {
        record('GET /', false, `expected 200, got ${res.status}`);
        return;
      }
      html = await res.text();
    } catch (err) {
      record('GET /', false, `request failed: ${err.message ?? err}`);
      return;
    }

    if (!html.includes('<title>')) {
      record('GET /', false, 'HTML missing <title> — index.html may not be served');
      return;
    }
    record('GET /', true, `${html.length} bytes`);

    const cssMatch = html.match(/href="(\/assets\/[^"]+\.css)"/);
    if (!cssMatch) {
      record('Locate built CSS asset', false, 'no /assets/*.css link in HTML');
      return;
    }
    signals.cssLinkPresent = true;
    const cssPath = cssMatch[1];
    record('Locate built CSS asset', true, cssPath);

    const cssUrl = new URL(cssPath, baseUrl).toString();
    try {
      const res = await fetchWithTimeout(cssUrl);
      if (res.status !== 200) {
        record('GET CSS asset', false, `expected 200, got ${res.status}`);
        return;
      }
      const body = await res.text();
      if (body.length < 1000) {
        record('GET CSS asset', false, `CSS suspiciously small (${body.length} bytes)`);
        return;
      }
      if (!body.includes('tailwindcss')) {
        record('GET CSS asset', false, 'CSS missing Tailwind banner — build may have dropped styles');
        return;
      }
      record('GET CSS asset', true, `${body.length} bytes, Tailwind banner present`);
    } catch (err) {
      record('GET CSS asset', false, `request failed: ${err.message ?? err}`);
    }
  }

  console.log(`Smoke gate against ${baseUrl} (SMOKE_ENV=${env.SMOKE_ENV ?? 'Production (default)'}, strict=${STRICT})`);
  await checkGraphql();
  await checkTrips();
  await checkHtmlAndCss();

  const passed = results.filter((r) => r.ok).length;
  const total = results.length;
  console.log(`\n${passed}/${total} checks passed`);

  if (!hadFailure) {
    return EXIT_OK;
  }

  // Regression or no-build stub? Vercel's stub: HTML served, no hashed CSS link,
  // GraphQL 404. Then report a stub.
  const graphql404 = signals.graphqlStatus === 404;
  const looksUnbuilt = !signals.cssLinkPresent && graphql404;

  if (looksUnbuilt) {
    console.log(
      '\n[SMOKE_UNBUILT] preview looks like a Vercel no-build cached stub ' +
        '(no /assets/*.css link in HTML AND /api/graphql 404). ' +
        'Not a regression in the code: the deploy itself needs redoing.',
    );
    return EXIT_NOT_BUILT;
  }

  console.log(
    '\n[SMOKE_REGRESSION] preview appears to be a real build but at least one check failed. ' +
      `Signals: cssLinkPresent=${signals.cssLinkPresent}, ` +
      `graphqlStatus=${signals.graphqlStatus}.`,
  );
  return EXIT_REGRESSION;
}

runAsScript(import.meta.url, main);
