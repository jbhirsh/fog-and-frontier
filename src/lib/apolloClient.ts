import { ApolloClient, HttpLink, InMemoryCache } from '@apollo/client';

// The single GraphQL endpoint (#91). Asks for plain JSON: Vercel doesn't
// compress Apollo's default graphql-response+json (650 KB, not 157 KB). No
// Authorization header: a same-origin session cookie (api/_betterAuth.ts), so
// reads don't await the session.
const httpLink = new HttpLink({
  uri: '/api/graphql',
  credentials: 'same-origin',
  headers: { accept: 'application/json' },
});

// Normalized cache (migration decision #8). Trip, TripActivity, Activity key by
// `id`; User by `email`; ActivityReview by (activityId, authorEmail). Trip
// members, invites, votes and snapshots embed (keyFields:false), avoiding
// cross-trip (N1) and catalog-snapshot (N2) collisions. A factory for tests.
export function createApolloCache(): InMemoryCache {
  return new InMemoryCache({
    typePolicies: {
      Trip: { keyFields: ['id'] },
      TripActivity: { keyFields: ['id'] },
      Activity: { keyFields: ['id'] },
      User: { keyFields: ['email'] },
      // Owner reviews (#184) have no `id`; identity is the (activity, author)
      // pair, which is also the DB primary key.
      ActivityReview: { keyFields: ['activityId', 'authorEmail'] },
      TripMember: { keyFields: false },
      TripInvite: { keyFields: false },
      TripVote: { keyFields: false },
      ActivitySnapshot: { keyFields: false },
    },
  });
}

const apolloCache = createApolloCache();

export const apolloClient = new ApolloClient({
  link: httpLink,
  cache: apolloCache,
});
