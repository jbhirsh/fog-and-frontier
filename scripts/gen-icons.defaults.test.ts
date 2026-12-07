import { afterEach, describe, expect, it, vi } from 'vitest';

// main's own Io, over node:fs and the global fetch, and how the script runs.
const mocks = vi.hoisted(() => ({
  files: new Map<string, string>(),
  // What the module handed runAsScript as it loaded.
  script: [] as unknown[][],
}));
vi.mock('node:fs', async (actual) => ({
  ...(await actual<typeof import('node:fs')>()),
  existsSync: vi.fn((file: string) => mocks.files.has(file)),
  readFileSync: vi.fn((file: string) => mocks.files.get(file)),
  writeFileSync: vi.fn((file: string, text: string) => mocks.files.set(file, text)),
}));
vi.mock('./run-as-script.ts', async (actual) => ({
  ...(await actual<typeof import('./run-as-script.ts')>()),
  runAsScript: (...args: unknown[]) => mocks.script.push(args),
}));

const { main, pathsIn, renderIcons, svgUrl } = await import('./gen-icons.ts');

const OUT = 'src/lib/iconPaths.ts';
const svg = (d: string) => `<svg viewBox="0 -960 960 960"><path d="${d}"/></svg>`;

afterEach(() => {
  vi.unstubAllGlobals();
  mocks.files.clear();
  vi.restoreAllMocks();
});

describe('gen-icons as a script', () => {
  it('runs main when node is started on it', () => {
    expect(mocks.script).toEqual([[expect.stringMatching(/\/scripts\/gen-icons\.ts$/), main]]);
  });

  it('reads the file, fetches from Google and writes the file back, by default', async () => {
    mocks.files.set(
      OUT,
      renderIcons({ outline: new Map([['search', 'M1Z']]), fill: new Map(), pin: new Map() }),
    );
    const fetch = vi.fn(() => Promise.resolve(new Response(svg('M2Z'))));
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(['star']);
    expect(fetch).toHaveBeenCalledWith(svgUrl('star', 'outline'));
    expect(pathsIn(mocks.files.get(OUT) ?? '').outline).toEqual(
      new Map([
        ['search', 'M1Z'],
        ['star', 'M2Z'],
      ]),
    );
  });

  it('starts a file that isn’t there yet', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(svg('M2Z')))),
    );
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(['star'], undefined, 'new.ts');
    expect(pathsIn(mocks.files.get('new.ts') ?? '').outline).toEqual(new Map([['star', 'M2Z']]));
  });
});
