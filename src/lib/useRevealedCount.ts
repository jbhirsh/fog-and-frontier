import { useCallback, useEffect, useRef, useState } from 'react';

// Incremental rendering (#102): a page of cards, more as the end shows, growing
// to a required card (clicked pin). Filtering covers the whole list; only DOM
// cards are limited.

/**
 * Items to render: at least a page, growing. Kept across list changes, so
 * scrolled readers never see it shrink.
 */
export function useRevealedCount(total: number, pageSize: number) {
  const [revealed, setRevealed] = useState(pageSize);

  const showMore = useCallback(() => {
    setRevealed((r) => Math.max(r, pageSize) + pageSize);
  }, [pageSize]);

  // Never less than a page: a larger page (Split to List) fills its grid.
  const count = Math.min(total, Math.max(revealed, pageSize));

  /**
   * Make sure the item at `index` is rendered, rounding up to whole pages.
   * Returns how many will be, for laying out what's about to show.
   */
  const revealTo = useCallback(
    (index: number) => {
      const through = Math.ceil((index + 1) / pageSize) * pageSize;
      setRevealed((r) => Math.max(r, through));
      return Math.min(total, Math.max(count, through));
    },
    [count, pageSize, total],
  );
  return { count, remaining: total - count, showMore, revealTo };
}

/**
 * Calls `onVisible` when the ref'd element nears the viewport (`margin`, or
 * clipping ancestor). Re-checks on replacement or `watchKey` change, so pages
 * keep coming. No-op without IntersectionObserver ("Show more" covers).
 */
export function useWhenVisible<T extends Element>(onVisible: () => void, watchKey: string, margin = 600) {
  const [el, setEl] = useState<T | null>(null);
  const callback = useRef(onVisible);
  useEffect(() => {
    callback.current = onVisible;
  }, [onVisible]);
  useEffect(() => {
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) callback.current();
      },
      { rootMargin: `0px 0px ${margin}px 0px` },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [el, margin, watchKey]);
  return setEl;
}
