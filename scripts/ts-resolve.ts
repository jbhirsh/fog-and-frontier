// Runs app/API TypeScript under `node`: a resolve hook takes `.ts` when a
// relative `.js` specifier's file is missing. `--import`ed by `links:fixes`
// (package.json), so no package.

import { registerHooks } from 'node:module';
import type { ResolveHookContext, ResolveFnOutput } from 'node:module';

type Next = (specifier: string, context?: Partial<ResolveHookContext>) => ResolveFnOutput;

/** Node's resolution, or, for a relative `.js` that isn't there, the `.ts` beside it. */
export function resolveTs(specifier: string, context: ResolveHookContext, nextResolve: Next): ResolveFnOutput {
  try {
    return nextResolve(specifier, context);
  } catch (error) {
    const missing = (error as { code?: string }).code === 'ERR_MODULE_NOT_FOUND';
    if (!missing || !/^\.\.?\//.test(specifier) || !specifier.endsWith('.js')) throw error;
    return nextResolve(`${specifier.slice(0, -3)}.ts`, context);
  }
}

registerHooks({ resolve: resolveTs });
