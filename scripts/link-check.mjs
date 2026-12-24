/**
 * Link audit (#68), pure half: surfaced links, verdicts, report;
 * check-links.mjs fetches.
 *
 *   ok      — works (images must serve images).
 *   dead    — 404/410, unresolved host, image serving a page. Fix or remove.
 *   review  — check in a browser: bot blocks (other 4xx, 202; AllTrails 403),
 *             429, server errors, timeouts, home redirects, refusing hosts.
 *
 * Instagram posts (#6) are judged by their embed page: none means removed or private.
 */

/** The activity fields that link out, and whether each must be an image. */
export const LINK_FIELDS = [
  { field: 'allTrailsUrl', image: false },
  { field: 'menuUrl', image: false },
  { field: 'reservationUrl', image: false },
  { field: 'coverImage', image: true },
  { field: 'sourceUrl', image: false },
  { field: 'dogRulesUrl', image: false },
];

/** Hosts that refuse scripts outright: their 403 says nothing about the page. */
export const BOT_BLOCKING_HOSTS = ['alltrails.com'];

/** The fields the checker asks the API for. */
export const ACTIVITIES_QUERY = `{ activities { id name ${LINK_FIELDS.map((f) => f.field).join(' ')} } }`;

/** Every outbound link in the catalog, one entry per (activity, field). */
export function collectLinks(activities) {
  const links = [];
  for (const activity of activities) {
    for (const { field, image } of LINK_FIELDS) {
      const url = activity[field];
      if (typeof url === 'string' && url.trim()) {
        links.push({ id: activity.id, name: activity.name, field, url: url.trim(), image });
      }
    }
  }
  return links;
}

function hostOf(url) {
  return URL.canParse(url) ? new URL(url).hostname : null;
}

function blocksBots(host) {
  return BOT_BLOCKING_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

const INSTAGRAM_POST =
  /^https?:\/\/(?:www\.|m\.)?instagram\.com\/(?:[\w.]+\/)?(?:p|reels?|tv)\/([\w-]{5,64})(?:[/?#]|$)/i;

/** The embed page of an Instagram post link, or null for any other link. */
export function instagramEmbedUrl(url) {
  const match = INSTAGRAM_POST.exec(url);
  return match ? `https://www.instagram.com/p/${match[1]}/embed/captioned/` : null;
}

/**
 * Whether an embed page holds its post; null without embed data (Instagram
 * changed it), saying nothing about the post.
 */
export function embedHasPost(html) {
  // A post that's gone has no context at all.
  if (html.includes('"contextJSON":null')) return false;
  if (!html.includes('"contextJSON":"')) return null;
  return /shortcode_media\\":\{/.test(html);
}

/** 2xx answers that are the resource itself, as opposed to a 202 challenge page. */
const REAL_SUCCESS = [200, 203, 206];

/**
 * Judges a link from its fetch: `{ status, contentType, finalUrl }`, `{ error }`
 * (Node code or 'timeout'), or `{ skipped }` when its host kept refusing.
 */
export function judge(link, outcome) {
  const host = hostOf(link.url);
  if (!host || !['http:', 'https:'].includes(new URL(link.url).protocol)) {
    return { verdict: 'dead', reason: 'not a web address' };
  }
  if (outcome.skipped) return { verdict: 'review', reason: outcome.skipped };
  if (outcome.error) {
    if (outcome.error === 'ENOTFOUND') return { verdict: 'dead', reason: "host doesn't resolve" };
    return { verdict: 'review', reason: outcome.error === 'timeout' ? 'timed out' : outcome.error };
  }
  const { status, contentType = '', finalUrl } = outcome;
  // Only these say the page is gone. Other 4xx are as often a firewall's
  // answer to a script as a real error.
  if (status === 404 || status === 410) return { verdict: 'dead', reason: `HTTP ${status}` };
  // Not waited out and tried again (jbhirsh/ci#58): this run couldn't check it.
  if (status === 429) return { verdict: 'review', reason: 'HTTP 429 (rate limited: not checked this run)' };
  if ((status >= 400 && status < 500) || status === 999) {
    return {
      verdict: 'review',
      reason: blocksBots(host) ? `HTTP ${status} (blocks scripts)` : `HTTP ${status}`,
    };
  }
  if (status >= 500) return { verdict: 'review', reason: `HTTP ${status}` };
  if (status >= 200 && status < 300 && !REAL_SUCCESS.includes(status)) {
    return { verdict: 'review', reason: `HTTP ${status} (a challenge page?)` };
  }
  if (!REAL_SUCCESS.includes(status)) return { verdict: 'dead', reason: `HTTP ${status}` };
  // An Instagram post, read through its embed page.
  if (outcome.post === false) return { verdict: 'dead', reason: 'post taken down or private' };
  if (outcome.post === null) return { verdict: 'review', reason: "Instagram's embed page has changed" };
  if (link.image && !contentType.toLowerCase().startsWith('image/')) {
    return {
      verdict: 'dead',
      reason: `not an image (HTTP ${status}, ${contentType || 'no content type'})`,
    };
  }
  // A retired page often redirects to the site's home page, which answers 200.
  // No final URL, or an empty one, has no host.
  if (hostOf(finalUrl) && new URL(finalUrl).pathname === '/' && new URL(link.url).pathname !== '/') {
    return { verdict: 'review', reason: 'redirects to the home page' };
  }
  return { verdict: 'ok', reason: `HTTP ${status}` };
}

/** After this many refusals in a row (429s or timeouts), a host isn't probed further. */
export const HOST_STRIKES = 3;

/** A Markdown report of the results, dead first, then review, then a count. */
export function report(results) {
  const by = (v) => results.filter((r) => r.verdict === v);
  const dead = by('dead');
  const review = by('review');
  const ok = by('ok');
  const lines = [
    `# Link audit`,
    '',
    `${results.length} ${results.length === 1 ? 'link' : 'links'}: ${dead.length} dead, ${review.length} to review, ${ok.length} ok.`,
  ];
  const table = (title, rows) => {
    if (rows.length === 0) return;
    lines.push('', `## ${title}`, '', '| Activity | Field | Why | Link |', '|---|---|---|---|');
    // A | in a name or link would end its table cell early.
    const cell = (v) => String(v).replaceAll('|', '\\|');
    for (const r of rows) {
      lines.push(`| ${cell(r.name)} (\`${r.id}\`) | ${r.field} | ${cell(r.reason)} | ${cell(r.url)} |`);
    }
  };
  table('Dead', dead);
  table('Review by hand', review);
  return `${lines.join('\n')}\n`;
}
