# CLAUDE.md

**Fog and Frontier**: a personal West Coast adventures app. It is React 19 + TypeScript + Vite on
Vercel with one GraphQL function, Turso (libSQL), Better Auth and Leaflet. The shared rules every
repo here follows come from jbhirsh/ci (`claude-rules/CLAUDE.md`). Setup, the commands, the required
checks and one-time settings are in `CONTRIBUTING.md`. Each module's header says what it does and
why: read it before changing the module.

## Commands that aren't obvious

- `npm test` skips the 80% per-file coverage gate CI runs; `npm run test:coverage` applies it.
- `npm run codegen` after changing `api/_schema.ts` or an operation, and commit `src/gql/`.
- Changing owner-gated presentation changes the screenshots visual review compares.
- A plan's mockups (CONTRIBUTING.md, Tests): commit the throwaway change on a branch, then
  `git fetch origin && git diff --binary "$(git merge-base origin/main HEAD)" | base64 -w0` and
  `gh workflow run visual.yml --ref main -f mockup_patch=<it> -f mockup_issue=<n>`. A dispatch takes
  about 60 KB of base64 at most. The patch's code runs on the runner: jbhirsh/ci's
  `visual-shots/mockup/action.yml` says what that trusts.
- `shared/isoRegions.ts` is generated (`npm run regions:gen`): never hand-edit it.
- `src/lib/iconPaths.ts` is generated too. An icon `<Icon>` doesn't have yet is a type error.
  `npm run icons:gen -- <name>` adds it (`scripts/gen-icons.ts` says how).
- The catalog lives only in Turso, with no static seed.

## Reading and editing the data

**Threads read and edit both databases directly; their shape changes only in code.** The generic
rules are in jbhirsh/ci's shared `claude-rules/CLAUDE.md`, "Data (Turso)". They cover the
`/v2/pipeline` request with no `Authorization` header, and the token's limits. They also say preview
first, ask before production, and never read `auth_*`. This app's own:

- The exact hosts (a wildcard doesn't match):
  - preview: `fog-and-frontier-preview-vercel-icfg-fwnp4f4ps1mnl8jpl96tb57b.aws-us-east-1.turso.io`;
  - production: `fog-and-frontier-prod-vercel-icfg-fwnp4f4ps1mnl8jpl96tb57b.aws-us-east-1.turso.io`.
- `npm run db:seed-preview` overwrites preview's activities (`a`) and completions (`c`) with
  production's. That undoes any preview edit to those rows. It deletes nothing.
- Never change the smoke sentinel (`SENTINEL_ACTIVITY_SLUG`, `scripts/smoke.mjs`). Smoke fails on
  every PR without it.
- A table, column or index changes only in `SCHEMA` (`api/_trips.ts`), which every instance applies
  at startup.
- An activity is one JSON object in `a.j`, at most `MAX_ACTIVITY_JSON` characters
  (`api/_resolvers/catalog.ts`).
  - Change its fields with `json_set` or `json_remove`, and set `t` to the time in milliseconds, as
    `saveActivity` does.
  - A direct edit skips `saveActivity`'s checks: its region (#274), its park (#269) and card copy
    (`shared/cardCopy.ts`).
  - A row `parseCatalogActivity` refuses vanishes from the catalog, only logged. So read the
    activity back through the API after an edit.
- Never delete by a direct edit. Delete on the site (`deleteActivity`) also removes an activity's
  reviews and photos. A trip's own rows go together too.

## Where names don't tell

- `api/graphql.ts` is the one Vercel function (Apollo Server on Express, #91), with its SDL in
  `api/_schema.ts` and resolvers in `api/_resolvers/`. The `api/_*.ts` files are its helpers, not
  functions (Vercel skips `_` files). It is not Next.js, and not the Edge runtime.
- `api/_gqlContext.ts` holds the server's auth gates; `api/_betterAuth.ts` sign-in, its preview
  proxy and what each deployment trusts.
- `shared/` is what the app and the API both read (regions, #274), since neither may import the
  other. Each side keeps its own logic (`api/_regions.ts`, `src/lib/regions.ts`).
- Every API response carries a `Server-Timing` header (`api/_serverTiming.ts`): read it in the
  browser's network panel when something is slow.

## Traps that cross files

- **Handlers are Node-style `(req, res)`**: a Web API style handler hangs in `vercel dev`.
- **Multi-write database paths are one batch**: a test asserts a single `db().batch(stmts, 'write')`
  (as for `transitionToPast`, `createTrip`, `patchTrip`).
- **A new cover-photo host goes in two places**: `vercel.json`'s `images.remotePatterns` and
  `CDN_HOSTS` (`src/lib/imageCdn.ts`). A test holds them equal. A photo on any other host skips the
  image CDN and loads from its own URL.
- **Owner emails are set twice**: `VITE_OWNER_EMAILS` (the UI hint) and `OWNER_EMAILS` (the server's
  gate). If they drift, owner UI shows but its calls fail.
- **Sign-in shows only in builds Vercel makes** (`SIGN_IN_ENABLED`: production, previews,
  `vercel dev`).
  - So the visual tests show the app without it. PR GIFs and README screenshots build as production
    does, and show the app signed out, with its Sign in button.
  - Owner and signed-in views are reached through the test-only `window.__TEST_FORCE_OWNER__`
    (`src/lib/useOwner.ts`) and `__TEST_FORCE_EMAIL__` (`src/lib/authShim.ts`). The `signIn` helper
    in `tests/visual/helpers.ts` sets both.
- **The auth tables are the app's.** Better Auth's (`auth_*`) are created with the app's (`SCHEMA`
  in `api/_trips.ts`), with its own startup check off. A test fails when what Better Auth writes
  outgrows them. Roles and names stay in the app's `users` table.
- **No `legacy-peer-deps`**: installs are plain `npm ci`. A peer conflict, or an advisory with no
  upstream fix, takes a version bump or a narrow `overrides` entry. An entry has its reason and when
  to delete it in `package.json`'s `//overrides`.
- **Tests are pure**: logic or React Testing Library, with no real network, database or browser. The
  browser is the visual tests' (`tests/visual/`).
- **PR pictures never go on the `screenshots` branch.** Visual review's table and PR GIFs write them
  into the PR's description, from uploads (the shared template's marker pairs).

## Visual review

**Merging accepts a screen change**: main's next run becomes the reference. A PR that merges itself
(auto-merge on) fails `Visual changes` when a screen changed. On the owner's own PR, turning
auto-merge on after the table appears accepts it. Turning it on before needs off and on again. A
bot's PR is never accepted that way: a person merges it.

## The auth model

**The server is the gate.** The guards are in `api/_gqlContext.ts`:

- `requireOwnerCtx` guards every owner-only write and paid call (Gemini, apart from the capped
  drafts below).
- `requireMemberCtx` and `requireCreatorCtx` guard trip-scoped actions.
- `requireUserCtx` admits any signed-in account. Use it only where a decision below says so, or
  where something else authorizes the action. For `claimInvite` that is its invite token.

`useOwner()` (`src/lib/useOwner.ts`) is a UI hint only. A new public external call, or a new
`requireUserCtx` use, needs its own decision recorded here.

- **Sign-in** (`api/_betterAuth.ts`, at `/api/auth/*` ahead of `express.json()`) is Google or Apple,
  then passkeys added from the account menu.
  - The account menu also connects the other providers to the signed-in account whatever their email
    (`allowDifferentEmails`). So an Apple ID behind Apple's relay joins an owner's or invitee's
    real-email account.
  - A provider not yet connected joins an account only on the same verified email. Until then a
    relay-hidden Apple account isn't an owner or an invitee.
  - The session is an HttpOnly cookie on the site's own origin. Each deployment is bound to its
    origin (a preview to its branch address).
  - Google One Tap is production's alone, on its own Google client.
- **Previews hold nothing that makes a session on the real site.** A preview builds any PR's code,
  Dependabot's included, and signs in through production's OAuth proxy. So production:
  - refuses the proxy's completion routes (`refusedRoute`, matching Better Auth's route, not the raw
    path);
  - takes no Google or Apple ID token at `/sign-in/social` (`disableIdTokenSignIn`);
  - keeps `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_SECRET` and Apple's key to itself;
  - trusts no preview origin.

  A preview trusts its own two addresses, never a `vercel.app` wildcard. A leaked proxy secret still
  gives away the provider profile of someone finishing a sign-in production started. That is the
  name, email, picture and the provider's tokens. It never gives away a session.

- **Names come from the provider**: Google's given name at each sign-in, or the first word of
  Apple's at the first. `/update-user` is refused, so no one renames themselves in attributions.
- **Public by decision: `drivingMiles`** (#66) calls OpenRouteService for every visitor. It is a
  free service, capped by a Turso-counted hourly budget (`ors_usage`). That is 20 uncached lookups,
  of which signed-out callers may use 12, from West Coast origins only. Over it the client shows the
  "≈" straight-line estimate.
- **Owner photos** (#19) are owner-only both ways, in a private Vercel Blob store. The bytes reach
  it without passing through the function. An upload takes a ten-minute client token per JPEG, and
  signed links expire within the hour. An activity has at most 20 photos, to stay inside the Hobby
  limits. Exceeding those pauses Blob for 30 days.
- **Contributors** (#9), who added each activity, go to signed-in accounts only. The field resolver
  in `api/_resolvers/catalog.ts` returns null to a signed-out caller. So the public catalog never
  says who added what. People show by first name (`users.display_name`), or by email without one or
  when it's shared. Reviews carry their author's name for everyone, since reviews are public.
- **Suggestions and capped drafts** (#73).
  - Any signed-in account may suggest an activity, at most 10 waiting at once. They are kept in
    `suggestions`, which the catalog read never touches, until an owner accepts or rejects one.
    Accepting credits the suggester.
  - A suggestion keeps only http(s) links (`keepSavableLinks`) and no park (`parentId`): only owners
    choose what a park holds.
  - A non-owner's Gemini draft (`generateActivity`) is capped in Turso (`api/_assistBudget.ts`). The
    caps are 5 per account and 30 in all per UTC day, owners uncounted. A draft over a cap is
    refused with `assist_limit` before Gemini is reached. Input is bounded too: 200 and 2,000
    characters, five links.
  - A draft Gemini never answered is given back (`releaseAssist`). One it answered stays counted,
    since it was billed.
  - A draft's AllTrails search (`api/_allTrailsSearch.ts`) keeps only a trail page one of its
    searches returned.
  - A draft isn't required. The client holds back a suggestion missing any field an owner would
    need. Owners can't edit one before accepting it.
  - Every other Gemini call stays owner-only.
- **Sharing from Instagram** (#6) is owner-only (`findSharedPlaces`), as reading a post is a paid
  Gemini call. The post's text is a stranger's, so Gemini gets Google Search but not URL reading.
  `api/_instagram.ts` says what it reads and its limits, and never throws.

## Role-gated UI: hide, never grey out

- **An owner-gated write is not rendered for non-owners** (#67). Gate the JSX on `isOwner`, never
  `disabled={!isOwner}` or a "Sign in to edit" tooltip. A greyed-out owner control is a bug. Default
  (non-owner) visual snapshots show owner controls absent.
- **Reads stay visible**; only the write inside one is hidden. `ActivityDetail`'s completion status
  is a badge for non-owners, and the toggle is owner-only.
- **Owner-only reads are recorded decisions:**
  - Explore (#111): its tab is hidden, and `OwnerRoute` waits for auth then sends non-owners to `/`.
  - The Your Photos gallery (#19), with the server read owner-gated too.
  - The review queue (#73). Only owners ask for `pendingSuggestions`, and the section shows only
    while something waits. Its count is a Review button in the toolbar and the mobile map's sheet
    (#259).
  - `/share` (#6). It sends a signed-in non-owner home and asks a signed-out visitor to sign in. An
    owner opening a share from the iPhone Shortcut may not be signed in yet in Safari.
- **Sign-in-gated actions hide the same way** (#112) from signed-out visitors:
  - "Select for trip" and "Add to trip" (a member power, #51). The per-card one shows only while
    building a trip.
  - Suggest activity (#73), where owners see Add activity.
  - The Contributors filter (#9), which isn't rendered for them. A shared `?contributors=` link is
    ignored rather than emptying their list.
- **Trip-creator controls** in `TripDetail` are gated on this trip's creator, a per-trip role. They
  are reopen or finalize voting, mark past, delete the trip and remove a member. They keep their
  presentation for the members who see them.
- Hiding a control never replaces the server's gate.
