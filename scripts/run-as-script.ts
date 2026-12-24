// Runs main only when node started on that script. A number result is the exit code;
// failures print their message with `exitCode` or 1. Sets exitCode, not exit(),
// so piped stdout flushes.

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** A failure that exits with its own code, such as 2 for a usage error. */
export class ScriptError extends Error {
  readonly exitCode: number;
  constructor(message: string, exitCode: number) {
    super(message);
    this.exitCode = exitCode;
  }
}

export function runAsScript(url: string, main: (argv: string[]) => Promise<unknown>): void {
  const entry = process.argv[1];
  if (!entry || url !== pathToFileURL(resolve(entry)).href) return;
  main(process.argv.slice(2)).then(
    (code) => {
      if (typeof code === 'number') process.exitCode = code;
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = error instanceof ScriptError ? error.exitCode : 1;
    },
  );
}
