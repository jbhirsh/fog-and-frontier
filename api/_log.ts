// Structured error logging for Vercel Observability (#20).
//
// Every 5xx from /api/* lands in logs as one-line JSON, filterable by
// route/method/status, with debugging context.
//
// Never includes req.body, Authorization header or env values. The Gemini key
// appears only in outgoing Gemini URLs, which we don't log.
//
// Files in api/ that start with `_` are not exposed as routes by Vercel.

type LogContext = {
  route?: string;
  method?: string;
  status?: number;
  detail?: string;
};

type ErrSummary = {
  name: string;
  message: string;
  stack?: string;
  cause?: { name: string; message: string };
};

function summarize(err: unknown): ErrSummary {
  if (err instanceof Error) {
    const out: ErrSummary = {
      name: err.name,
      message: err.message,
      stack: err.stack?.split('\n').slice(0, 8).join('\n'),
    };
    // Node fetch puts the diagnostic on err.cause (ENOTFOUND says only "fetch failed"),
    // so walk one level. No leak: cause.message for fetch failures is the hostname,
    // never a full URL.
    if ('cause' in err && err.cause instanceof Error) {
      out.cause = { name: err.cause.name, message: err.cause.message };
    }
    return out;
  }
  return { name: 'NonError', message: String(err) };
}

export function logServerError(err: unknown, ctx: LogContext = {}): void {
  const entry = {
    level: 'error',
    source: 'api',
    ts: new Date().toISOString(),
    ...ctx,
    err: summarize(err),
  };
  console.error(JSON.stringify(entry));
}

/**
 * A one-line JSON note of full or partial success, e.g. which post source answered
 * (#6), so quiet failures show. Fields are the caller's; never request bodies,
 * tokens or env values.
 */
export function logEvent(event: string, fields: Record<string, unknown> = {}): void {
  console.info(
    JSON.stringify({
      level: 'info',
      source: 'api',
      ts: new Date().toISOString(),
      event,
      ...fields,
    }),
  );
}
