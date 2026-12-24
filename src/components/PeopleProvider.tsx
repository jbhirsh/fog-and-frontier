import { useMemo, type ReactNode } from 'react';
import { useQuery } from '@apollo/client/react';
import { USERS_QUERY } from '../lib/gqlDocs';
import { PersonLabelCtx, namesByEmail, personLabel } from '../lib/people';
import { useOwner } from '../lib/useOwner';

/**
 * First names, from the users list any signed-in account reads. Signed-out
 * visitors see no emails, so nothing is fetched.
 */
export function PeopleProvider({ children }: { children: ReactNode }) {
  const { email } = useOwner();
  const { data } = useQuery(USERS_QUERY, { skip: !email });
  const users = data?.users;
  const label = useMemo(() => {
    const names = namesByEmail(users ?? []);
    return (who: string) => personLabel(who, names);
  }, [users]);
  return <PersonLabelCtx.Provider value={label}>{children}</PersonLabelCtx.Provider>;
}
