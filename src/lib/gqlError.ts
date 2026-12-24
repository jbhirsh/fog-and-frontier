import { CombinedGraphQLErrors } from '@apollo/client/errors';

// Central GraphQL error mapping, replacing `jsonOrThrow` (#91). Resolver errors
// are `CombinedGraphQLErrors` (HTTP 200, `errors[]`); network failures are plain
// Errors.
//
// Extensions:
// - `extensions.code`: UNAUTHENTICATED / FORBIDDEN / NOT_FOUND / CONFLICT /
// BAD_USER_INPUT / BAD_GATEWAY / INTERNAL
// - `extensions.appCode`: REST discriminator: trip_past / voting_locked /
// not_adder / not_voting / not_planning / duplicate / already_member /
// creator_cannot_leave

export type GqlErrorInfo = {
  /** Apollo error category from `extensions.code`, or null for network errors. */
  code: string | null;
  /** REST discriminator from `extensions.appCode`, or null when absent. */
  appCode: string | null;
  /** Human-readable message (first GraphQL error, else the Error message). */
  message: string;
};

export function gqlErrorInfo(error: unknown): GqlErrorInfo {
  if (CombinedGraphQLErrors.is(error)) {
    const first = error.errors[0];
    const ext: Record<string, unknown> = first?.extensions ?? {};
    const code = typeof ext.code === 'string' ? ext.code : null;
    const appCode = typeof ext.appCode === 'string' ? ext.appCode : null;
    return { code, appCode, message: first?.message ?? error.message };
  }
  return {
    code: null,
    appCode: null,
    message: error instanceof Error ? error.message : 'Request failed',
  };
}

/**
 * REST discriminator (`extensions.appCode`) for switch-on-code flows like
 * add-to-trip (trip_past vs duplicate). Null for network errors / no appCode.
 */
export function appCodeOf(error: unknown): string | null {
  return gqlErrorInfo(error).appCode;
}

/** Apollo category (`extensions.code`). Null for network/transport errors. */
export function errorCodeOf(error: unknown): string | null {
  return gqlErrorInfo(error).code;
}

// Trip read states as old REST (401, 404, else). `trip(id)` returns null for
// missing or non-member trips; callers map that to 'not-found'. This maps
// errors only.
export type TripLoadError = 'unauthorized' | 'not-found' | 'failed';

export function tripLoadErrorFrom(error: unknown): TripLoadError {
  const { code } = gqlErrorInfo(error);
  if (code === 'UNAUTHENTICATED') return 'unauthorized';
  if (code === 'NOT_FOUND') return 'not-found';
  return 'failed';
}
