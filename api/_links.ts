import { isListingSite } from '../shared/dogRules.js';

// Which links an activity may keep. Real http(s) pages, never Google grounding
// redirects, and for AllTrails only trail pages on alltrails.com. Held for
// Gemini drafts and for suggestions (#73), the first non-owner links.

/** Where each link field must point; null means any web page. */
export const LINK_HOSTS: Record<string, RegExp | null> = {
  allTrailsUrl: /^(www\.)?alltrails\.com$/,
  reservationUrl: null,
  menuUrl: null,
  sourceUrl: null,
  dogRulesUrl: null,
};

export function isSavableUrl(value: unknown, host: RegExp | null): boolean {
  if (typeof value !== 'string') return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  if (url.hostname === 'vertexaisearch.cloud.google.com') return false;
  if (host === null) return true;
  return host.test(url.hostname) && url.pathname.startsWith('/trail/');
}

/**
 * A suggestion with only savable links (#73). Bad link fields are null, bad cover
 * images dropped (category glyph shows), bad gallery images left out.
 */
export function keepSavableLinks<T extends Record<string, unknown>>(activity: T): T {
  const out: Record<string, unknown> = { ...activity };
  for (const [field, host] of Object.entries(LINK_HOSTS)) {
    if (out[field] != null && !isSavableUrl(out[field], host)) out[field] = null;
  }
  if (!isSavableUrl(out.coverImage, null)) {
    out.coverImage = '';
    out.coverCredit = null;
  }
  if (Array.isArray(out.galleryImages)) {
    out.galleryImages = out.galleryImages.filter((u: unknown) => isSavableUrl(u, null));
  }
  return out as T;
}

/**
 * Whether a drafted dog rules link (#296) can be kept. It must be savable, and on the
 * place's or park's own site, not a listing or review site.
 */
export function isDogRulesPage(value: unknown): boolean {
  return typeof value === 'string' && isSavableUrl(value, null) && !isListingSite(new URL(value).hostname);
}
