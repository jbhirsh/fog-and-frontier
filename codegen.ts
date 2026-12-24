import type { CodegenConfig } from '@graphql-codegen/cli';

// Typed GraphQL operations for Apollo Client 4 (#91). Schema: frozen SDL in
// api/_schema.ts (read-only; the Server lane owns it). Operations are colocated in
// src via `graphql()`, generated into src/gql/.
//
// Scalars map to `string`: DateTimeISO is ISO-8601, Date 'YYYY-MM-DD', LocalTime
// 'HH:MM'; none are JS Dates.
const config: CodegenConfig = {
  schema: './api/_schema.ts',
  documents: ['src/**/*.{ts,tsx}', '!src/gql/**'],
  ignoreNoDocuments: true,
  generates: {
    './src/gql/': {
      preset: 'client',
      presetConfig: {
        // Plain expanded types (no useFragment ceremony). We still define
        // fragments for cache consistency; we just don't mask them.
        fragmentMasking: false,
      },
      config: {
        useTypeImports: true,
        enumsAsTypes: true,
        scalars: {
          DateTimeISO: 'string',
          Date: 'string',
          LocalTime: 'string',
        },
      },
    },
  },
};

export default config;
