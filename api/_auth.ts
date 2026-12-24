import { db } from './_db.js';

// Files in api/ that start with `_` are not exposed as routes by Vercel.
//
// Who a signed-in caller is to the app. Better Auth (_betterAuth.ts) says who
// signed in. This says what they may do (owner or editor). It keeps their
// `users` row in step, which the invite picker and attributions read.

const ownerEmails = new Set(
  (process.env.OWNER_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
);

// Also read OWNER_EMAILS lazily, so outside callers (e.g. the trips backfill)
// running after late env injection see the owners. `ownerEmails` above
// suffices for the hot path.
export function getOwnerEmails(): Set<string> {
  return new Set(
    (process.env.OWNER_EMAILS ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

// Editor accounts (#51). Owners come from OWNER_EMAILS; editors are created on
// first sign-in once they hold trip membership. Role is always derived from the
// owner allow-list at auth time — the `users.role` column is a cache of that.
export type UserRole = 'owner' | 'editor';

export type CurrentUser = {
  email: string;
  role: UserRole;
  /** The account's first name, for the `users` row a claimed invite creates. */
  firstName?: string | null;
};

/** The part of a Better Auth session this reads. */
export type SessionLike = {
  user: { email: string; name?: string | null; emailVerified: boolean };
} | null;

// The account's first name (Google's given name, set at sign-in), or null.
// Shows people as "Tarun" rather than their email.
function firstNameOf(name: string | null | undefined): string | null {
  const first = typeof name === 'string' ? name.trim() : '';
  return first ? first.slice(0, 50) : null;
}

/**
 * The session's caller, or null if signed out. Unverified emails aren't trusted.
 * With no owners configured nobody is signed in: misconfigured deployments stay read-only.
 * api/_gqlContext.ts builds on this; `requireOwnerCtx` gates site-wide writes and paid endpoints.
 */
export function callerFromSession(session: SessionLike): CurrentUser | null {
  if (!session || ownerEmails.size === 0) return null;
  if (!session.user.emailVerified) return null;
  const email = session.user.email.trim().toLowerCase();
  if (!email) return null;
  return {
    email,
    role: ownerEmails.has(email) ? 'owner' : 'editor',
    firstName: firstNameOf(session.user.name),
  };
}

/**
 * Updates an account's `users` row at sign-in. Callers MUST have run `ensureAllSchemas()`.
 * Only owners get rows here, so random Google sign-ins can't pollute invite
 * autocomplete (#51 c4). Non-owner rows come from invite claims or accepted suggestions.
 */
export async function syncUserRow(rawEmail: string, name: string | null): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  const firstName = firstNameOf(name);
  if (ownerEmails.has(email)) {
    await db().execute({
      sql: `INSERT INTO users (email, display_name, created_at, role)
            VALUES (?, ?, ?, 'owner')
            ON CONFLICT(email) DO UPDATE SET
              role = 'owner',
              display_name = COALESCE(excluded.display_name, users.display_name)`,
      args: [email, firstName, Date.now()],
    });
  } else if (firstName) {
    await db().execute({
      sql: 'UPDATE users SET display_name = ? WHERE email = ?',
      args: [firstName, email],
    });
  }
}
