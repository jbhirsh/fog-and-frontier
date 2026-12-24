import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useOwner } from '../lib/useOwner';

// Guards owner-only routes (#111). Renders nothing until auth loads, or a
// refreshing owner bounces to "/". Non-owners go home.
//
// UI hint only: requireOwnerCtx (api/_gqlContext.ts) still gates calls.
export function OwnerRoute({ children }: { children: ReactNode }) {
  const { isOwner, isLoaded } = useOwner();
  if (!isLoaded) return null;
  if (!isOwner) return <Navigate to="/" replace />;
  return children;
}
