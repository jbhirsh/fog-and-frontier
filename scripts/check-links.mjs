#!/usr/bin/env node
/**
 * Link audit (#68). Checks every outbound link the catalog surfaces (AllTrails,
 * menu and reservation links, cover images) and prints a Markdown report.
 *
 * Usage:
 *   node scripts/check-links.mjs [baseUrl]   (default: production)
 *   LINKS_REPORT=report.md LINKS_DEAD=dead.json node scripts/check-links.mjs
 *
 * Reads the catalog through the public `activities` query, so it audits what
 * visitors actually see (rows added in the app included) and needs no
 * credentials. A link found dead is fetched once more at once (recheckDead),
 * so a blip doesn't count, as the Instagram canary re-reads a post. Exits 1
 * when any link is dead both times, 0 otherwise: links to review by hand (bot
 * blocks, server errors) don't fail it. LINKS_DEAD gets the dead links as
 * JSON, for Claude's pass (#421, .github/autofix/link-audit.md).
 */

import { writeFileSync } from 'node:fs';
import {
  ACTIVITIES_QUERY,
  HOST_STRIKES,
  collectLinks,
  embedHasPost,
  instagramEmbedUrl,
  judge,
  report,
} from './link-check.mjs';
import { runAsScript } from './run-as-script.ts';

const PRODUCTION = 'https://fog-and-frontier.vercel.app';
const TIMEOUT_MS = 15_000;
// Says who's asking, as Wikimedia's policy for automated clients requires
// (it rate-limits anonymous scripts hard), in the browser-compatible form
// other hosts accept.
const USER_AGENT =
  'Mozilla/5.0 (compatible; FogAndFrontierLinkCheck/1.0; +https://github.com/jbhirsh/fog-and-frontier)';

/**
 * The network, which the tests replace.
 * @typedef {{ fetch: typeof fetch }} Net
 */
/** @type {Net} */
const NET = {
  fetch: (...args) => fetch(...args),
};

/**
 * The catalog, through the public `activities` query.
 * @param {string} baseUrl
 * @param {Net} net
 */
export async function fetchCatalog(baseUrl, { fetch } = NET) {
  const res = await fetch(new URL('/api/graphql', baseUrl), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: ACTIVITIES_QUERY }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    // An HTML error page, say: reported below with the status.
  }
  if (!res.ok || !body?.data?.activities) {
    const detail = body?.errors?.[0]?.message ?? text.slice(0, 200);
    throw new Error(`catalog read failed: HTTP ${res.status}: ${detail}`);
  }
  return body.data.activities;
}

// The embed page answers this, as it does the share reader (api/_instagram.ts);
// a browser's user agent gets a page with no post data in it.
const INSTAGRAM_USER_AGENT = 'FogAndFrontier/1.0 (+https://fog-and-frontier.vercel.app)';

/**
 * A failed request's reason: a timeout, or the most specific reason undici
 * gives (on `cause`: ENOTFOUND, a redirect loop). The first that is a
 * non-empty string, as an empty or non-string one would print as a blank or
 * an object in the report.
 * @param {unknown} err
 */
export function failure(err) {
  if (err?.name === 'TimeoutError') return { error: 'timeout' };
  const given = [err?.cause?.code, err?.cause?.message, err?.code, err?.message];
  return { error: given.find((r) => typeof r === 'string' && r !== '') ?? 'fetch failed' };
}

// An Instagram post: its embed page, read for whether the post is still up.
async function probeInstagram(embedUrl, fetch) {
  try {
    const res = await fetch(embedUrl, {
      headers: { 'user-agent': INSTAGRAM_USER_AGENT },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const html = res.ok ? await res.text() : (await res.body?.cancel(), '');
    return {
      status: res.status,
      contentType: res.headers.get('content-type') ?? '',
      finalUrl: res.url,
      ...(res.ok ? { post: embedHasPost(html) } : {}),
    };
  } catch (err) {
    return failure(err);
  }
}

// GET, not HEAD: plenty of hosts answer HEAD wrongly. The body is dropped
// unread once the status and type are in. One try: a 429 isn't waited out
// (jbhirsh/ci#58), it's a link this run couldn't check (judge).
/**
 * One link's response: its status, type and final URL, or why it failed.
 * @param {string} url
 * @param {Net} net
 */
export async function probe(url, { fetch } = NET) {
  const embedUrl = instagramEmbedUrl(url);
  if (embedUrl) return probeInstagram(embedUrl, fetch);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: { 'user-agent': USER_AGENT, accept: '*/*' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await res.body?.cancel();
    return {
      status: res.status,
      contentType: res.headers.get('content-type') ?? '',
      finalUrl: res.url,
    };
  } catch (err) {
    return failure(err);
  }
}

// One request at a time per host, so a big host isn't hammered, with no
// pause between them (jbhirsh/ci#58); hosts run side by side. A host that
// keeps refusing (429s or timeouts in a row) isn't probed further: its
// remaining links go to review, so one host can't stall the run past its time
// limit.
/**
 * Every link judged, by activity and field.
 * @param {ReturnType<typeof collectLinks>} links
 * @param {Net} net
 */
export async function checkAll(links, net = NET) {
  const byHost = new Map();
  for (const link of links) {
    const host = URL.canParse(link.url) ? new URL(link.url).hostname : '';
    byHost.set(host, [...(byHost.get(host) ?? []), link]);
  }
  const results = [];
  await Promise.all(
    [...byHost.values()].map(async (queue) => {
      let strikes = 0;
      for (const link of queue) {
        if (strikes >= HOST_STRIKES) {
          results.push({ ...link, ...judge(link, { skipped: 'host kept refusing; not probed' }) });
          continue;
        }
        // A link that isn't a URL isn't fetched: judge calls it dead whatever came back.
        const outcome = URL.canParse(link.url) ? await probe(link.url, net) : {};
        strikes = outcome.status === 429 || outcome.error === 'timeout' ? strikes + 1 : 0;
        results.push({ ...link, ...judge(link, outcome) });
      }
    }),
  );
  const order = (r) => `${r.name}\u0000${r.field}`;
  return results.sort((a, b) => order(a).localeCompare(order(b)));
}

/**
 * The results with each dead link fetched once more: one that answers now
 * takes its new verdict, so only a link dead both times stays dead. At once,
 * with no pause (jbhirsh/ci#58), as the first fetch was.
 * @param {Awaited<ReturnType<typeof checkAll>>} results
 * @param {Net} net
 */
export async function recheckDead(results, net = NET) {
  // One at a time: the dead links are few, and several on one host at once
  // could be the rate-limiting that made them look dead.
  const out = [];
  for (const r of results) {
    out.push(
      r.verdict !== 'dead' || !URL.canParse(r.url)
        ? r
        : { ...r, ...judge(r, await probe(r.url, net)) },
    );
  }
  return out;
}

/**
 * Checks the catalog's links, prints the report and resolves to the exit
 * code: 1 when any link is dead.
 * @param {readonly string[]} argv `[baseUrl]`
 * @param {{ env?: NodeJS.ProcessEnv, net?: Net, write?: (markdown: string) => void }} [deps]
 */
export async function main(
  argv,
  { env = process.env, net = NET, write = (markdown) => process.stdout.write(markdown) } = {},
) {
  const baseUrl = argv[0] ?? env.LINKS_BASE_URL ?? PRODUCTION;
  const activities = await fetchCatalog(baseUrl, net);
  const results = await recheckDead(await checkAll(collectLinks(activities), net), net);
  const markdown = report(results);
  write(markdown);
  if (env.LINKS_REPORT) writeFileSync(env.LINKS_REPORT, markdown);
  const dead = results.filter((r) => r.verdict === 'dead');
  if (env.LINKS_DEAD) {
    const list = dead.map(({ id, name, field, url, reason }) => ({ id, name, field, url, reason }));
    writeFileSync(env.LINKS_DEAD, `${JSON.stringify(list, null, 2)}\n`);
  }
  return dead.length > 0 ? 1 : 0;
}

runAsScript(import.meta.url, main);
