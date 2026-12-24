import { useState } from 'react';
import type { Category } from '../data/types';
import { CATEGORY_ICON } from '../lib/mapPins';
import { CdnImage } from './CdnImage';
import { isWebUrl } from '../lib/imageCdn';
import { Icon } from './Icon';

interface Props {
  /**
   * Cover URL. Empty, missing or not a web address (isWebUrl) renders the
   * category fallback straight away.
   */
  src: string | undefined;
  /** Alt text for the cover. Empty marks it decorative, fallback included. */
  alt: string;
  /** Picks the fallback glyph, the same icon the activity's map pin uses. */
  category: Category;
  /** Classes for the <img>; the fallback always fills its container. */
  className?: string;
  loading?: 'lazy' | 'eager';
  /** Fallback glyph size in px. */
  glyphSize?: number;
  /**
   * Displayed width, for the image CDN pick (src/lib/imageCdn.ts). Default:
   * viewport.
   */
  sizes?: string;
}

/**
 * An activity cover via CdnImage, falling back to the category glyph on failure
 * (#120), not a broken image. The parent owns the box, so nothing shifts.
 */
export function CoverImage({ src, alt, category, className, loading, glyphSize = 44, sizes = '100vw' }: Props) {
  // Track the failed URL, not a boolean, so a new `src` (swapped activity, user
  // photo) loads afresh.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (src && isWebUrl(src) && failedSrc !== src) {
    return (
      <CdnImage
        alt={alt}
        className={className}
        src={src}
        sizes={sizes}
        loading={loading}
        onFailed={() => setFailedSrc(src)}
      />
    );
  }

  return (
    <div
      className="flex size-full items-center justify-center bg-surface-variant text-on-surface-variant/40"
      // A meaningful fallback keeps its name; a decorative one stays hidden, as
      // the empty-alt <img> was.
      {...(alt ? { role: 'img', 'aria-label': alt } : {})}
    >
      <Icon name={CATEGORY_ICON[category]} style={{ fontSize: glyphSize }} />
    </div>
  );
}
