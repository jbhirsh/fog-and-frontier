import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { ResolveHookContext } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { resolveTs } from './ts-resolve.ts';

// What the module registered as it loaded.
const hooks = vi.hoisted(() => [] as unknown[]);
vi.mock('node:module', async (original) => ({
  ...(await original<typeof import('node:module')>()),
  registerHooks: (options: unknown) => hooks.push(options),
}));

const context = {
  conditions: [],
  importAttributes: {},
  parentURL: 'file:///a/b.ts',
} as ResolveHookContext;
const notFound = () => Object.assign(new Error('nope'), { code: 'ERR_MODULE_NOT_FOUND' });

describe('resolveTs', () => {
  it("takes Node's answer when there is one", () => {
    const next = vi.fn(() => ({ url: 'file:///a/c.js' }));
    expect(resolveTs('./c.js', context, next)).toEqual({ url: 'file:///a/c.js' });
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('takes the .ts beside a relative .js that is not there', () => {
    const next = vi.fn((specifier: string) => {
      if (specifier.endsWith('.js')) throw notFound();
      return { url: `file:///a/${specifier}` };
    });
    expect(resolveTs('./c.js', context, next)).toEqual({ url: 'file:///a/./c.ts' });
    expect(resolveTs('../d.js', context, next)).toEqual({ url: 'file:///a/../d.ts' });
  });

  it('registers itself as the resolve hook', () => {
    expect(hooks).toEqual([{ resolve: resolveTs }]);
  });

  it('passes on any other failure: a package, a path not relative, a non-.js file, another error', () => {
    // Only the first name fails: a .ts tried after it would be found.
    const failFirst = (error: () => Error) => {
      let calls = 0;
      return () => {
        if (calls++ === 0) throw error();
        return { url: 'file:///a/found.ts' };
      };
    };
    expect(() => resolveTs('pkg.js', context, failFirst(notFound))).toThrow('nope');
    expect(() => resolveTs('a/./c.js', context, failFirst(notFound))).toThrow('nope');
    expect(() => resolveTs('./c.mjs', context, failFirst(notFound))).toThrow('nope');
    expect(() =>
      resolveTs(
        './c.js',
        context,
        failFirst(() => new Error('other')),
      ),
    ).toThrow('other');
  });

  it('lets node itself run a module importing a .ts by its .js name', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ts-resolve-'));
    writeFileSync(join(dir, 'b.ts'), 'export const b: number = 2;\n');
    writeFileSync(join(dir, 'a.ts'), "import { b } from './b.js';\nconsole.log(b + 1);\n");
    const hook = resolve('scripts/ts-resolve.ts');
    const out = execFileSync(
      process.execPath,
      ['--experimental-strip-types', '--no-warnings', '--import', hook, join(dir, 'a.ts')],
      { encoding: 'utf8' },
    );
    expect(out.trim()).toBe('3');
  });
});
