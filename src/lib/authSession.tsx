import { useEffect, useRef, type ReactNode } from 'react';
import { AuthCtx, type AuthState } from './authShim';
import { apolloClient } from './apolloClient';
import { authClient } from './authClient';
import { useOneTapPrompt } from './oneTap';

// The signed-in account via Better Auth's useSession, fetched beside first
// reads, not before: they carry the cookie anyway.
export function AuthProvider({ children }: { children: ReactNode }) {
  const { data, isPending } = authClient.useSession();
  const user = data?.user ?? null;

  // Reset the cache on account change after load. Sign-out stops A's trip data
  // bleeding to B; sign-in refetches signed-out reads (#9). The initial account
  // isn't a change.
  const prevUserId = useRef<string | null | undefined>(undefined);
  const userId = user?.id ?? null;
  useEffect(() => {
    if (isPending) return;
    if (prevUserId.current !== undefined && prevUserId.current !== userId) {
      void apolloClient.resetStore().catch(() => {});
    }
    prevUserId.current = userId;
  }, [isPending, userId]);

  useOneTapPrompt(!isPending && !user);

  const value: AuthState = {
    isLoaded: !isPending,
    email: user?.email.trim().toLowerCase() ?? null,
    name: user?.name.trim() || null,
  };
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
