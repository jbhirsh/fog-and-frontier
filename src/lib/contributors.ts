import { authorLabel } from './activityReviews';

// Who added an activity (#9): two names then "+1". Null with no one to credit,
// always so signed out (server omits it).
export function contributorsLabel(
  emails: readonly string[] | undefined,
  label: (email: string) => string = authorLabel,
): string | null {
  if (!emails || emails.length === 0) return null;
  const names = emails
    .slice(0, 2)
    .map((email) => label(email))
    .join(', ');
  return emails.length > 2 ? `${names} +${emails.length - 2}` : names;
}
