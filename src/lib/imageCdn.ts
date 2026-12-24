// On Vercel deployments, covers go through /_vercel/image: resized AVIF/WebP, cached,
// sparing Wikimedia (which throttles). Only vercel.json's remotePatterns hosts,
// so no open proxy. Elsewhere, or if it fails (CdnImage), covers load directly.

/** The widths the CDN makes: vercel.json's images.sizes. */
export const CDN_WIDTHS = [96, 192, 384, 640, 960, 1280] as const;
/** The quality it's asked for: vercel.json's images.qualities. */
export const CDN_QUALITY = 75;
/**
 * The photo hosts in the catalog, as vercel.json's images.remotePatterns
 * lists them (src/lib/imageCdn.test.ts keeps the two the same).
 */
export const CDN_HOSTS = [
  'upload.wikimedia.org',
  'thumb.wikimedia.org',
  'images.unsplash.com',
  'live.staticflickr.com',
  'www.nps.gov',
  'imgc.ssmedia.com',
  'www.gocalaveras.com',
  'hiddenca.com',
] as const;

/**
 * Whether this build is a Vercel deployment, production or a preview, where
 * /_vercel/image exists. `vercel dev` sets VERCEL_ENV too ("development"),
 * but has no image CDN.
 */
export function onVercel(): boolean {
  const env = import.meta.env.VITE_VERCEL_ENV;
  return env === 'production' || env === 'preview';
}

/**
 * Whether `src` may be an <img>'s source: a web address (http or https) or
 * an inline image (`data:image/`). Anything else, such as a `javascript:`
 * URL typed into the cover field, is no photo at all.
 */
export function isWebUrl(src: string): boolean {
  return /^(?:https?:\/\/|data:image\/)/i.test(src);
}

/**
 * `src` as an <img> source, or undefined (isWebUrl). Encodes `"`, `<` and `>`
 * as browsers do, so CodeQL's js/xss-through-dom passes for form text.
 */
export function imageSrc(src: string): string | undefined {
  return isWebUrl(src) ? src.replace(/["<>]/g, (c) => encodeURIComponent(c)) : undefined;
}

/** Whether `src` is a photo the CDN serves: https, on a listed host. */
export function viaCdn(src: string): boolean {
  try {
    const url = new URL(src);
    return url.protocol === 'https:' && (CDN_HOSTS as readonly string[]).includes(url.hostname);
  } catch {
    return false;
  }
}

/** The CDN's URL for `src` at `width` pixels wide. */
export function cdnUrl(src: string, width: number): string {
  return `/_vercel/image?url=${encodeURIComponent(src)}&w=${width}&q=${CDN_QUALITY}`;
}

export interface ImageSources {
  src: string;
  srcSet?: string;
}

/** CDN sources at every width, chosen by `sizes`, or the photo's own URL. */
export function imageSources(src: string, enabled = onVercel()): ImageSources {
  if (!enabled || !viaCdn(src)) return { src };
  return {
    src: cdnUrl(src, 960),
    srcSet: CDN_WIDTHS.map((w) => `${cdnUrl(src, w)} ${w}w`).join(', '),
  };
}
