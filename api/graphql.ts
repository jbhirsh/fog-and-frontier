import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import cors from 'cors';
import { GraphQLError } from 'graphql';
import { ApolloServer } from '@apollo/server';
import { expressMiddleware } from '@as-integrations/express5';
import { typeDefs } from './_schema.js';
import { resolvers } from './_resolvers/index.js';
import { buildContext, type GqlContext } from './_gqlContext.js';
import { ensureAllSchemas } from './_trips.js';
import { logServerError } from './_log.js';
import { USER_FACING_CODES } from './_gqlError.js';
import { serverTimingHeader } from './_serverTiming.js';
import { toNodeHandler } from 'better-auth/node';
import { auth } from './_betterAuth.js';

// The ONLY deployed Vercel function (#91), clearing Hobby's 12-function cap. It exports
// the bare express app. `@vercel/node` then sees `app.listen` and skips its body parser,
// so `express.json()` reads the raw stream (source-confirmed, @vercel/node 5.7.x).

// Expected client errors, not logged. Others (INTERNAL_SERVER_ERROR, unknown) are
// 5xx, logged via logServerError (#20). BAD_GATEWAY is here: Gemini resolvers log
// their own 502s.
const NON_LOGGED_CODES = new Set<string>([
  ...USER_FACING_CODES,
  'GRAPHQL_PARSE_FAILED',
  'GRAPHQL_VALIDATION_FAILED',
  'BAD_REQUEST',
  'PERSISTED_QUERY_NOT_FOUND',
  'PERSISTED_QUERY_NOT_SUPPORTED',
  'OPERATION_RESOLUTION_FAILURE',
]);

const server = new ApolloServer<GqlContext>({
  typeDefs,
  resolvers,
  // Observability (#20): resolver errors return 200 + errors[], bypassing express
  // middleware, so log here. The original error keeps the stack.
  formatError(formatted, error) {
    const code = formatted.extensions?.code;
    const isLogged = typeof code !== 'string' || !NON_LOGGED_CODES.has(code);
    if (isLogged) {
      const original = error instanceof GraphQLError && error.originalError ? error.originalError : error;
      logServerError(original, {
        route: '/api/graphql',
        method: 'POST',
        status: 500,
        detail: formatted.message,
      });
    }
    return formatted;
  },
  plugins: [
    {
      // Profiling: what the request spent where, in a Server-Timing header
      // the browser's network panel shows. The context (schema, sign-in) is
      // built before this starts, and times itself.
      requestDidStart() {
        const start = performance.now();
        return Promise.resolve({
          willSendResponse({ response, contextValue }) {
            const execMs = performance.now() - start;
            const { schemaMs = 0, authMs = 0 } = contextValue.timing ?? {};
            response.http.headers.set('server-timing', serverTimingHeader({ schemaMs, authMs, execMs }));
            return Promise.resolve();
          },
        });
      },
    },
  ],
});

// Cache server.start() as one module-scope promise (serverless-safe): the cold
// start awaits it once, warm invocations reuse it.
const started = server.start();

// Schema init for all table groups (trips…, `a`, `c`), once per instance, or fresh
// Preview DBs would 500. Failures are dropped from cache to retry, so one blip
// can't fail every request.
let schemaReady: Promise<void> | null = null;
function ready(): Promise<void> {
  schemaReady ??= ensureAllSchemas().catch((err: unknown) => {
    schemaReady = null;
    throw err;
  });
  return schemaReady;
}

// expressMiddleware() calls server.assertStarted() at creation, so it must be
// built AFTER start() resolves. We create it lazily on first request rather
// than top-level-awaiting (which @vercel/node's bundling doesn't guarantee).
let middleware: RequestHandler | null = null;
async function graphqlMiddleware(): Promise<RequestHandler> {
  await started;
  if (!middleware) {
    middleware = expressMiddleware(server, {
      context: async ({ req }) => {
        const start = performance.now();
        await ready();
        const schemaDone = performance.now();
        const ctx = await buildContext(req);
        return {
          ...ctx,
          timing: { schemaMs: schemaDone - start, authMs: performance.now() - schemaDone },
        };
      },
    });
  }
  return middleware;
}

// body-parser's errors (express.json()) say whether they're the client's: a
// 4xx `status` with `expose` set, its message safe to send back.
function clientError(err: unknown): { status: number; message: string } | null {
  if (!(err instanceof Error)) return null;
  const { status, expose } = err as Error & { status?: unknown; expose?: unknown };
  if (expose !== true || typeof status !== 'number' || status < 400 || status > 499) return null;
  return { status, message: err.message };
}

const app = express();
app.use(cors());

// Sign-in (_betterAuth.ts) at /api/auth/*, which vercel.json rewrites to this
// function. Ahead of express.json(): Better Auth reads the request body
// itself. What it refuses, it refuses itself, by route (refusedRoute in
// _betterAuth.ts), not here by path, which it reads differently.
app.all('/api/auth/{*path}', (req: Request, res: Response, next: NextFunction) => {
  ready()
    .then(() => toNodeHandler(auth())(req, res))
    .catch(next);
});

app.use(express.json());
app.use('/api/graphql', (req: Request, res: Response, next: NextFunction) => {
  graphqlMiddleware()
    .then((mw) => mw(req, res, next))
    .catch(next);
});

// Express error middleware, here so the export stays the bare app Vercel needs.
// Catches non-Apollo throws. express.json() client errors (bad JSON, too large)
// answer with their own 4xx and message, unlogged.
app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  const client = clientError(err);
  if (client && !res.headersSent) {
    res.status(client.status).json({ errors: [{ message: client.message }] });
    return;
  }
  logServerError(err, { route: '/api/graphql', method: req.method, status: 500 });
  // Response already started: no clean body, so Express's default
  // handler closes the connection.
  if (res.headersSent) {
    next(err);
    return;
  }
  res.status(500).json({ errors: [{ message: 'internal server error' }] });
});

export default app;
