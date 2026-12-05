import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TYPE_SCALE } from '../lib/typeScale';

// One type scale (#397): text comes in five sizes, the `text-*` tokens in
// src/index.css, and in no others. Tailwind's own sizes are cleared there,
// so ESLint already refuses `text-sm`; what it can't see is a size spelled
// out, `text-[15px]` or `style={{ fontSize: 15 }}`, which this refuses on
// text. Icons are not text: an icon is a 1em SVG, so a font size is how it is
// sized, on an `<Icon>` or on the box that holds one (`size-5 overflow-hidden
// text-[20px]`).

const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'gql' ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** The source without its comments, the same length so offsets still match. */
const code = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (c) => c.replace(/[^\n]/g, ' '));

/**
 * The JSX tag a match sits inside, while that tag is still open: the last
 * `<Name` before it with no `>` closing it in between (an arrow's `=>` aside).
 * A match in a constant or an object after a tag is in no tag.
 */
function tagAt(text: string, at: number): string | undefined {
  const open = [...text.slice(0, at).matchAll(/<([A-Za-z][\w.]*)/g)].at(-1);
  if (!open) return undefined;
  const between = text.slice(open.index, at).replace(/=>/g, '');
  return between.includes('>') ? undefined : open[1];
}

/** The quoted class string a match sits in. */
function classAt(text: string, at: number): string {
  const open = Math.max(...['"', "'", '`'].map((q) => text.lastIndexOf(q, at)));
  const quote = text[open];
  return text.slice(open + 1, text.indexOf(quote, at));
}

/**
 * An icon box: a `size-N overflow-hidden` element whose class string sits in
 * its opening tag and that holds nothing but one `<Icon>`.
 */
function isIconBox(text: string, at: number): boolean {
  const classes = classAt(text, at);
  if (
    !/(?<![\w-])size-[\d.]+(?![\w-])/.test(classes) ||
    !/(?<![\w-])overflow-hidden(?![\w-])/.test(classes) ||
    tagAt(text, at) === undefined
  )
    return false;
  const end = text.slice(at).replace(/=>/g, '\0\0').indexOf('>');
  return /^\s*<Icon\b[^>]*\/>\s*<\//.test(text.slice(at + end + 1));
}

const files = sources(join(process.cwd(), 'src')).map((file) => ({
  file,
  text: code(readFileSync(file, 'utf8')),
}));

describe('the type scale', () => {
  it('has the same five sizes in the theme and in TYPE_SCALE', () => {
    const tokens = Object.fromEntries(
      [...css.matchAll(/--text-(h1|h2|body|emphasis|subtext):\s*(\d+)px;/g)].map((m) => [
        m[1],
        Number(m[2]),
      ]),
    );
    expect(tokens).toEqual(TYPE_SCALE);
  });

  it('clears Tailwind’s own sizes and adds none but the scale and icons', () => {
    expect(css).toContain('--text-*: initial;');
    const names = [...css.matchAll(/--text-([\w-]+?):/g)]
      .map((m) => m[1])
      .filter((name) => !name.includes('--'));
    expect(names.filter((name) => !(name in TYPE_SCALE) && !name.startsWith('icon-'))).toEqual([]);
  });

  it('spells out no text size as text-[Npx], except on an icon', () => {
    const found = files.flatMap(({ file, text }) =>
      [...text.matchAll(/(?<![\w-])(?:[a-z]+:)*text-\[[\d.]+(?:px|rem|em)\]/g)]
        .filter((m) => tagAt(text, m.index) !== 'Icon' && !isIconBox(text, m.index))
        .map((m) => `${file}: ${m[0]}`),
    );
    expect(found).toEqual([]);
  });

  it('sets no inline font size, except on an icon', () => {
    const found = files.flatMap(({ file, text }) =>
      [...text.matchAll(/\bfontSize\b/g)]
        .filter((m) => tagAt(text, m.index) !== 'Icon')
        .map((m) => `${file}:${text.slice(0, m.index).split('\n').length}`),
    );
    // the map's pins, which Leaflet takes as HTML strings, size theirs from
    // TYPE_SCALE (src/lib/mapPins.ts, checked below)
    expect(found.filter((at) => !at.includes('src/lib/mapPins.ts'))).toEqual([]);
  });

  it('sizes the map pins’ text from the scale alone', () => {
    const pins = files.find(({ file }) => file.endsWith('src/lib/mapPins.ts'))!.text;
    // no size written out in a pin's HTML, and the text's sizes are TYPE_SCALE
    // steps (a pin's icon has its own, iconFontSize)
    expect(pins).not.toMatch(/font-size:\d/);
    const text = pins.match(/const (?:textFontSize|fontSize) = [^;]+;/g) ?? [];
    expect(text).toHaveLength(2);
    for (const line of text) expect(line).toMatch(/\? TYPE_SCALE\.\w+ : TYPE_SCALE\.\w+;$/);
  });
});

describe('the icon exemptions', () => {
  const at = (text: string, needle: string) => text.indexOf(needle);

  it('exempts a size only inside an open <Icon> tag', () => {
    const icon = '<Icon name="x" className="text-[20px]" />';
    expect(tagAt(icon, at(icon, 'text-['))).toBe('Icon');
    const after =
      '<Icon name="x" />; const ROW = \'flex text-[15px]\'; const s = { fontSize: 15 };';
    expect(tagAt(after, at(after, 'text-['))).toBeUndefined();
    expect(tagAt(after, at(after, 'fontSize'))).toBeUndefined();
  });

  it('reads past an arrow inside the tag', () => {
    const arrow = '<Icon onClick={() => go()} style={{ fontSize: 20 }} />';
    expect(tagAt(arrow, at(arrow, 'fontSize'))).toBe('Icon');
  });

  it('takes a box for an icon box only when it holds one icon and nothing else', () => {
    const box =
      '<span className="size-5 overflow-hidden text-[20px]">\n  <Icon name="x" />\n</span>';
    expect(isIconBox(box, at(box, 'text-['))).toBe(true);
    const avatar = '<span className="size-8 overflow-hidden text-[13px]">JB</span>';
    expect(isIconBox(avatar, at(avatar, 'text-['))).toBe(false);
    const constant = "const BOX = 'size-5 overflow-hidden text-[20px]';";
    expect(isIconBox(constant, at(constant, 'text-['))).toBe(false);
  });
});
