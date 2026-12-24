import { createContext, useContext } from 'react';

// The UI's signed-in user, filled by <AuthProvider> (authSession.tsx). Without
// it: signed out, owner UI hidden (#67), no sign-in.

/**
 * Whether this build can sign in: Vercel builds (production, preview,
 * `vercel dev`) serve /api/auth. Test, GIF and screenshot builds show no
 * sign-in.
 */
export const SIGN_IN_ENABLED = Boolean(import.meta.env.VITE_VERCEL_ENV);

export type AuthState = {
  isLoaded: boolean;
  email: string | null;
  /** The account's first name, as attributions show it. */
  name: string | null;
};

const NO_AUTH: AuthState = {
  isLoaded: true,
  email: null,
  name: null,
};

export const AuthCtx = createContext<AuthState>(NO_AUTH);

export function useAuthState(): AuthState {
  const state = useContext(AuthCtx);
  // Dev/test-only: Playwright signs in as window.__TEST_FORCE_EMAIL__ to
  // snapshot signed-in views (the trips pages, #59) without a session.
  // Like __TEST_FORCE_OWNER__ in useOwner, the mode check is evaluated at
  // build time, so production ignores the flag.
  if (import.meta.env.DEV || import.meta.env.MODE === 'test') {
    const forced = (window as { __TEST_FORCE_EMAIL__?: unknown }).__TEST_FORCE_EMAIL__;
    if (typeof forced === 'string' && forced) {
      return { ...state, isLoaded: true, email: forced };
    }
  }
  return state;
}
