// App-side regions (#274): labels and typed search over shared/regions.ts. The
// 3,600 ISO entries load lazily (loadRegionOptions), not at first load.

import type { ISO_REGIONS } from '../../shared/isoRegions';
import { CALIFORNIA_REGIONS, type Region } from '../../shared/regions';

/** A region as the picker offers it. */
export interface RegionOption {
  id: Region;
  /** "Kyoto, Japan", "Hong Kong", "North Bay". */
  label: string;
  /** Its label and id, folded for matching. */
  key: string;
}

// Letters that decomposing doesn't strip to plain Latin, as they're spelled out.
const SPELLED: Readonly<Record<string, string>> = {
  ð: 'd',
  đ: 'd',
  æ: 'ae',
  ø: 'o',
  œ: 'oe',
  ß: 'ss',
  þ: 'th',
};

/** Lower case, without accents: "Höfuðborgarsvæði" matches "hofudborgarsvaedi". */
function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[ðđæøœßþ]/g, (c) => SPELLED[c]);
}

function option(id: Region, label: string, also = ''): RegionOption {
  return { id, label, key: fold(`${label} ${also} ${id}`) };
}

/**
 * California's areas, also found by "California"; the state isn't its own
 * region.
 */
export function californiaOptions(): RegionOption[] {
  return CALIFORNIA_REGIONS.map(([id, name]) => option(id, name, 'California'));
}

/** California's areas, then every ISO region, each with its label. */
export function regionOptions(iso: typeof ISO_REGIONS): RegionOption[] {
  return [
    ...californiaOptions(),
    ...iso.map(([id, name, country]) => option(id, country ? `${name}, ${country}` : name)),
  ];
}

let loading: Promise<RegionOption[]> | undefined;

/**
 * All regions, loaded once on demand. Failures (a tab open across a deploy)
 * retry next time.
 */
export function loadRegionOptions(): Promise<RegionOption[]> {
  loading ??= import('../../shared/isoRegions').then(
    ({ ISO_REGIONS }) => regionOptions(ISO_REGIONS),
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

/** A California area's label, without loading the rest; undefined for any other. */
export function californiaLabel(id: string): string | undefined {
  return CALIFORNIA_REGIONS.find(([area]) => area === id)?.[1];
}

/** The words of folded text: its runs of letters and digits. */
function wordsOf(text: string): string[] {
  return text.match(/[\p{L}\p{N}]+/gu) ?? [];
}

/**
 * Best matches up to `limit`: each typed word starts a label or id word.
 * Label-prefix first, then list order (California, then countries). Empty gives
 * California.
 */
export function searchRegions(options: readonly RegionOption[], query: string, limit = 8): RegionOption[] {
  const words = wordsOf(fold(query));
  if (words.length === 0) return options.slice(0, Math.min(limit, CALIFORNIA_REGIONS.length));
  const prefix = words.join(' ');
  const matches = options.filter((o) => {
    const starts = wordsOf(o.key);
    return words.every((w) => starts.some((s) => s.startsWith(w)));
  });
  const first = matches.filter((o) => o.key.startsWith(prefix));
  const rest = matches.filter((o) => !o.key.startsWith(prefix));
  return [...first, ...rest].slice(0, limit);
}
