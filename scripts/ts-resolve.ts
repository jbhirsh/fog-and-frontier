// Lets `node` run a script that imports the API's or the app's TypeScript
// modules as they're written for the bundlers, with `.js` in a relative
// specifier naming a `.ts` file: a resolve hook that, when such a `.js` file
// isn't there, takes the `.ts` beside it. Loaded with `--import` before the
// script (`links:fixes` in package.json), so it needs no package.

import { registerHooks } from 'node:module';
import type { ResolveHookContext, ResolveFnOutput } from 'node:module';

type Next = (specifier: string, context?: Partial<ResolveHookContext>) => ResolveFnOutput;

/** Node's resolution, or, for a relative `.js` that isn't there, the `.ts` beside it. */
export function resolveTs(
  specifier: string,
  context: ResolveHookContext,
  nextResolve: Next,
): ResolveFnOutput {
  try {
    return nextResolve(specifier, context);
  } catch (error) {
    const missing = (error as { code?: string }).code === 'ERR_MODULE_NOT_FOUND';
    if (!missing || !/^\.\.?\//.test(specifier) || !specifier.endsWith('.js')) throw error;
    return nextResolve(`${specifier.slice(0, -3)}.ts`, context);
  }
}

registerHooks({ resolve: resolveTs });
