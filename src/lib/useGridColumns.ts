import { useEffect, useState } from 'react';

/** How many columns a computed `grid-template-columns` lays out; at least one. */
export function columnsOf(template: string): number {
  const tracks = template.trim();
  return tracks ? tracks.split(/\s+/).length : 1;
}

/**
 * A grid's current column count, via a ref, re-read on resize. 1 until
 * measurable.
 */
export function useGridColumns<T extends HTMLElement>(): [(el: T | null) => void, number] {
  const [el, setEl] = useState<T | null>(null);
  const [columns, setColumns] = useState(1);
  useEffect(() => {
    if (!el) return;
    const read = () => setColumns(columnsOf(getComputedStyle(el).gridTemplateColumns));
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [setEl, columns];
}

/**
 * Where a section from card `index` goes: after its row, or the last card
 * shown.
 */
export function rowEnd(index: number, columns: number, shown: number): number {
  return Math.min(shown - 1, (Math.floor(index / columns) + 1) * columns - 1);
}
