// Dog rules (#296): a link to the place's or its park's page on where dogs
// may go, leashed how. No rule shows as text. Shared by API (checks drafted
// links) and backfill, which can't import each other.

/**
 * Listing and review sites, whose pages aren't the place's own rules.
 * Matches host or subdomain.
 */
const LISTING_SITES = [
  'alltrails.com',
  'bringfido.com',
  'facebook.com',
  'google.com',
  'instagram.com',
  'reddit.com',
  'tripadvisor.com',
  'wikipedia.org',
  'yelp.com',
];

/** Whether `hostname` is one of {@link LISTING_SITES}, or under one. */
export function isListingSite(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return LISTING_SITES.some((site) => host === site || host.endsWith(`.${site}`));
}
