import { useEffect } from 'react';
import { ONE_TAP_CLIENT_ID, authClient } from './authClient';

// Production's One Tap: an ID token for ONE_TAP_CLIENT_ID becomes a session at
// /api/auth/one-tap/callback. Script loads once idle. No callbackURL, so it
// tells useSession. The sign-in card draws its own Google button: Google's
// flashed into a personalized one.

const signedIn = { onSuccess: () => authClient.$store.notify('$sessionSignal') };

/**
 * Delay before loading Google's script, by when the first reads, catalog and
 * first photos are mostly in. The load event fires too early to say.
 */
const SETTLE_MS = 3000;

/** Runs `start` once the page has settled and the browser is idle. */
function whenSettled(start: () => void): () => void {
  let idle = 0;
  const timer = window.setTimeout(() => {
    if (typeof window.requestIdleCallback === 'function') {
      idle = window.requestIdleCallback(start, { timeout: 4000 });
    } else start();
  }, SETTLE_MS);
  return () => {
    window.clearTimeout(timer);
    if (idle) window.cancelIdleCallback(idle);
  };
}

/** Closes a One Tap prompt that's showing: the library has no way to. */
function cancelPrompt() {
  (window as { google?: { accounts?: { id?: { cancel?: () => void } } } }).google?.accounts?.id?.cancel?.();
}

let held = 0;

/**
 * Hides the One Tap prompt while sign-in is open; the returned function
 * releases.
 */
export function holdOneTapPrompt(): () => void {
  held += 1;
  cancelPrompt();
  return () => {
    held -= 1;
  };
}

/**
 * Offers signed-out visitors One Tap once settled, unless sign-in is open;
 * closes it on other sign-in (passkey).
 */
export function useOneTapPrompt(signedOut: boolean): void {
  useEffect(() => {
    if (!ONE_TAP_CLIENT_ID || !signedOut) return;
    const stop = whenSettled(() => {
      if (held) return;
      authClient.oneTap({ fetchOptions: signedIn }).catch(() => {});
    });
    return () => {
      stop();
      cancelPrompt();
    };
  }, [signedOut]);
}
