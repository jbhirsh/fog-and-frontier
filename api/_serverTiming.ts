// Files in api/ that start with `_` are not exposed as routes by Vercel.
//
// A GraphQL request's server time, sent as Server-Timing for the network panel.
// It covers schema setup (only a cold instance's first request waits), sign-in check (Turso
// session lookup) and the operation.

export type RequestTiming = {
  /** Waiting for the schema batch: nonzero only on a cold instance. */
  schemaMs: number;
  /** Resolving the caller from the session cookie. */
  authMs: number;
  /** Parsing, validating and resolving the operation. */
  execMs: number;
};

function entry(name: string, ms: number, desc: string): string {
  return `${name};dur=${ms.toFixed(1)};desc="${desc}"`;
}

export function serverTimingHeader(timing: RequestTiming): string {
  return [
    entry('schema', timing.schemaMs, 'Schema setup'),
    entry('auth', timing.authMs, 'Sign-in check'),
    entry('exec', timing.execMs, 'Operation'),
  ].join(', ');
}
