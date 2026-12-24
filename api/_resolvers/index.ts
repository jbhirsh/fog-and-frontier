import { scalarResolvers } from './scalars.js';
import { activityFields, catalogMutation, catalogQuery } from './catalog.js';
import { drivingQuery } from './driving.js';
import { geminiMutation, geminiQuery } from './gemini.js';
import { tripsMutation, tripsQuery } from './trips.js';
import { tripActivitiesMutation } from './tripActivities.js';
import { votingMutation } from './voting.js';
import { membershipMutation, membershipQuery } from './membership.js';
import { reviewsMutation, reviewsQuery } from './reviews.js';
import { photosMutation, photosQuery } from './photos.js';
import { suggestionsMutation, suggestionsQuery } from './suggestions.js';
import { shareMutation } from './share.js';

// Single resolver map for api/_schema.ts, assembled from domain modules. Other
// types use default resolvers (camelCase mapping in api/_gqlMap.ts), except
// caller-dependent activity fields (contributors, #9).
export const resolvers = {
  ...scalarResolvers,
  Activity: activityFields,
  ActivitySnapshot: activityFields,
  Query: {
    ...catalogQuery,
    ...drivingQuery,
    ...reviewsQuery,
    ...photosQuery,
    ...suggestionsQuery,
    ...tripsQuery,
    ...membershipQuery,
    ...geminiQuery,
  },
  Mutation: {
    ...catalogMutation,
    ...reviewsMutation,
    ...photosMutation,
    ...suggestionsMutation,
    ...geminiMutation,
    ...shareMutation,
    ...tripsMutation,
    ...tripActivitiesMutation,
    ...votingMutation,
    ...membershipMutation,
  },
};
