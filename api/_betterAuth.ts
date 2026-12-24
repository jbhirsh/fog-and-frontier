import { createPrivateKey, sign } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { oAuthProxy } from 'better-auth/plugins/oauth-proxy';
import { oneTap } from 'better-auth/plugins/one-tap';
import { passkey } from '@better-auth/passkey';
import { db } from './_db.js';
import { libsqlDialect } from './_kyselyLibsql.js';
import { syncUserRow } from './_auth.js';
import { logServerError } from './_log.js';

// Files in api/ that start with `_` are not exposed as routes by Vercel.
//
// Sign-in (Better Auth): Google, Apple (with VITE_APPLE_CLIENT_ID), then passkeys.
// The HttpOnly session cookie is on this deployment's origin, so first reads wait on
// no sign-in service. auth_* tables are in Turso (SCHEMA, _trips.ts); owners and
// attribution names stay in `users`. Previews sign in through production's OAuth proxy.
// They build any PR's code (Dependabot's too), so hold nothing that makes real-site sessions.

/** The production site, where Google and Apple send every sign-in back to. */
export const PRODUCTION_ORIGIN = 'https://fog-and-frontier.vercel.app';

type Env = Record<string, string | undefined>;

const withoutSlash = (url: string) => url.replace(/\/+$/, '');

/**
 * This deployment's origin, binding cookies and passkeys. A preview uses its
 * branch address (Vercel's "Preview" link), stable across pushes, so passkeys keep working.
 */
export function authOrigin(env: Env = process.env): string {
  if (env.BETTER_AUTH_URL) return withoutSlash(env.BETTER_AUTH_URL);
  if (env.VERCEL_ENV === 'production') return PRODUCTION_ORIGIN;
  if (env.VERCEL_ENV === 'preview' && env.VERCEL_BRANCH_URL) return `https://${env.VERCEL_BRANCH_URL}`;
  return 'http://localhost:3000';
}

/** Whether this deployment is the real site. */
export function isProduction(env: Env = process.env): boolean {
  return env.VERCEL_ENV === 'production';
}

/**
 * Origins sign-in requests and redirects may use: this deployment's, a preview's
 * per-deployment address, and locally Vite's. No wildcard: a vercel.app pattern
 * could match a stranger's project.
 */
export function trustedOrigins(env: Env = process.env): string[] {
  const own = authOrigin(env);
  // Apple answers with a form post from its own origin.
  if (isProduction(env)) return env.VITE_APPLE_CLIENT_ID ? [own, APPLE_ORIGIN] : [own];
  if (env.VERCEL_ENV === 'preview') {
    return [...new Set([own, ...(env.VERCEL_URL ? [`https://${env.VERCEL_URL}`] : [])])];
  }
  return [...new Set([own, 'http://localhost:3000', 'http://localhost:5173'])];
}

/**
 * Routes this deployment refuses, by hook `ctx.path` pattern (parsed, however spelled).
 * Name changes: attributions show Google's given name. On production, proxy completion:
 * it turns encrypted profiles into sessions, and only previews need it.
 */
export function refusedRoute(path: string | undefined, env: Env = process.env): boolean {
  if (path === '/update-user') return true;
  return isProduction(env) && (path === '/callback/:id/oauth-proxy' || path === '/oauth-proxy-callback');
}

function required(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`${name} not set`);
  return value;
}

const APPLE_ORIGIN = 'https://appleid.apple.com';

/** Apple's most a client secret may last: six months. */
const APPLE_SECRET_SECONDS = 180 * 24 * 60 * 60;

const base64url = (value: string | Buffer) => Buffer.from(value).toString('base64url');

/**
 * Apple's client secret: a JWT signed with the team's key, APPLE_PRIVATE_KEY.
 * That is the .p8 text, line breaks kept or written as \n. Made at instance start,
 * so never renewed by hand.
 */
export function appleClientSecret(env: Env = process.env, now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const header = base64url(JSON.stringify({ alg: 'ES256', kid: required(env, 'APPLE_KEY_ID'), typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({
      iss: required(env, 'APPLE_TEAM_ID'),
      iat,
      exp: iat + APPLE_SECRET_SECONDS,
      aud: APPLE_ORIGIN,
      sub: required(env, 'VITE_APPLE_CLIENT_ID'),
    }),
  );
  const key = createPrivateKey(required(env, 'APPLE_PRIVATE_KEY').replace(/\\n/g, '\n'));
  const signature = sign('sha256', Buffer.from(`${header}.${claims}`), {
    key,
    dsaEncoding: 'ieee-p1363',
  });
  return `${header}.${claims}.${base64url(signature)}`;
}

/**
 * A name as attributions show it: trimmed, at most 50 characters.
 * Counted by code point, so emoji aren't cut in half.
 */
export function clipName(name: string | undefined): string {
  return Array.from((name ?? '').trim())
    .slice(0, 50)
    .join('')
    .trimEnd();
}

/** The first of a full name's words (Apple gives the whole name). */
export function firstWord(name: string | undefined): string {
  // Trimmed first, so the first word ends at the first space.
  return clipName((name ?? '').trim().split(/\s/)[0]);
}

/**
 * Apple's provider, once its Services ID is set. A production with a missing or
 * unreadable key leaves Apple off, logged, rather than failing every sign-in.
 */
function appleProvider(env: Env) {
  const clientId = env.VITE_APPLE_CLIENT_ID;
  if (!clientId) return {};
  let clientSecret = 'exchanged-by-production';
  if (isProduction(env)) {
    try {
      clientSecret = appleClientSecret(env);
    } catch (err) {
      logServerError(err, { route: '/api/auth', detail: 'Apple sign-in off: its key won’t read' });
      return {};
    }
  }
  return {
    apple: {
      clientId,
      clientSecret,
      // As Google's: sign-in is the redirect only.
      disableIdTokenSignIn: true,
      // Apple gives a name only at first sign-in, so it stays (no overrideUserInfoOnSignIn);
      // attributions show its first word. A first sign-in on a preview leaves production
      // unnamed until Google sign-in, or revoking the app in Apple ID settings.
      mapProfileToUser: (profile: { name?: string }) => ({ name: firstWord(profile.name) }),
    },
  };
}

/** Better Auth's options for this deployment. */
export function authOptions(env: Env = process.env) {
  const origin = authOrigin(env);
  return {
    appName: 'Fog and Frontier',
    baseURL: origin,
    secret: required(env, 'BETTER_AUTH_SECRET'),
    trustedOrigins: trustedOrigins(env),
    // Ahead of every plugin's hooks. Reads `env` as each request comes, so
    // a test can switch it.
    hooks: {
      before: createAuthMiddleware((ctx) => {
        if (refusedRoute(ctx.path, env)) throw new APIError('NOT_FOUND');
        return Promise.resolve();
      }),
    },
    database: { dialect: libsqlDialect(db), type: 'sqlite' as const, transaction: false },
    // The app creates the tables (SCHEMA in _trips.ts), checked by _betterAuth.test.ts.
    // So a cold instance's first sign-in skips a dozen inspection queries.
    advanced: { database: { validateSchema: false } },
    user: { modelName: 'auth_user' },
    session: { modelName: 'auth_session' },
    account: {
      modelName: 'auth_account',
      // Menu linking (linkSocial) allows unlike emails, e.g. Apple's relay. The account
      // keeps its email and owner/invitee standing; only signed-in accounts link.
      // Unlinked providers still join only on the same verified email.
      accountLinking: { allowDifferentEmails: true },
    },
    verification: { modelName: 'auth_verification' },
    socialProviders: {
      ...appleProvider(env),
      google: {
        clientId: required(env, 'GOOGLE_CLIENT_ID'),
        // A preview never exchanges a code (production does, for it), but
        // the provider won't start a sign-in without some secret.
        clientSecret: isProduction(env)
          ? required(env, 'GOOGLE_CLIENT_SECRET')
          : (env.GOOGLE_CLIENT_SECRET ?? 'exchanged-by-production'),
        prompt: 'select_account' as const,
        // Sign-in is the redirect only. Previews get an ID token with each
        // profile, and production would otherwise accept it for an hour.
        disableIdTokenSignIn: true,
        // Each sign-in takes the account's name from Google again.
        overrideUserInfoOnSignIn: true,
        // The account's name is its first name: what attributions show
        // ("Tarun", not "Tarun Patel"), as Clerk's firstName was.
        mapProfileToUser: (profile: { given_name?: string; name?: string }) => ({
          name: clipName(profile.given_name || profile.name),
        }),
      },
    },
    plugins: [
      passkey({
        rpID: new URL(origin).hostname,
        rpName: 'Fog and Frontier',
        origin,
        schema: { passkey: { modelName: 'auth_passkey' } },
      }),
      // The proxy secret's holder still gets profiles (name, email, picture, tokens) of
      // production-started sign-ins. Production sends them to any named address.
      oAuthProxy({
        productionURL: PRODUCTION_ORIGIN,
        secret: required(env, 'OAUTH_PROXY_SECRET'),
      }),
      // One Tap signs in by ID token: production only, with its own client
      // (VITE_GOOGLE_ONE_TAP_CLIENT_ID), whose tokens no preview ever sees.
      ...(isProduction(env) && env.VITE_GOOGLE_ONE_TAP_CLIENT_ID
        ? [oneTap({ clientId: env.VITE_GOOGLE_ONE_TAP_CLIENT_ID })]
        : []),
    ],
    databaseHooks: {
      session: {
        create: {
          // Each sign-in updates the `users` row: owner's role and name, editor's
          // name (never a new row). Failure is logged, not fatal; next sign-in retries.
          after: async (session: { userId: string }) => {
            try {
              const rs = await db().execute({
                sql: 'SELECT email, name FROM auth_user WHERE id = ?',
                args: [session.userId],
              });
              const row = rs.rows[0];
              if (!row || typeof row.email !== 'string') return;
              await syncUserRow(row.email, typeof row.name === 'string' ? row.name : null);
            } catch (err) {
              logServerError(err, { route: '/api/auth', detail: 'users row sync failed' });
            }
          },
        },
      },
    },
  };
}

const makeAuth = () => betterAuth(authOptions());
type Auth = ReturnType<typeof makeAuth>;
let instance: Auth | null = null;

/** This deployment's Better Auth, made on first use (its env read then). */
export function auth(): Auth {
  instance ??= makeAuth();
  return instance;
}
