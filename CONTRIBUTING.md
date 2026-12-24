# Contributing

## Setup

Node 24, as CI uses (`engines` in `package.json`).

```sh
git clone https://github.com/jbhirsh/fog-and-frontier.git
cd fog-and-frontier
npm ci                              # exactly what package-lock.json pins; points core.hooksPath at .githooks/
cp .env.local.example .env.local    # fill in what you need; never commit it
npm run dev                         # Vite on http://localhost:5173
```

The visual tests and the PR GIFs run in WebKit, Safari's engine. Install it once with
`npx playwright install --with-deps webkit`. On Linux, `--with-deps` adds its system libraries.

`npm run dev` needs no secrets. Outside a build Vercel makes, the app is signed out with no sign-in
offered (`src/lib/authShim.ts`), so owner controls are hidden. Vercel's builds are production, a
preview and `vercel dev`.

The client calls the API at `/api/graphql`, which plain Vite doesn't serve. For data, run
`vercel dev`, which serves the function, with `.env.local`. `vercel env pull .env.local` brings the
project's variables down. Set `DEV_DB_PATH` to a local SQLite snapshot (`npm run db:snapshot`) to
read a file instead of Turso.

`.env.local.example` lists every variable, with what each does and which environment holds it.
Sentry's are set in Vercel:

| Variable                     | Where                         | Purpose                                                                                                                       |
| ---------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `VITE_SENTRY_DSN`            | Vercel (all environments)     | Turns on browser Sentry; leave it out locally                                                                                 |
| `SENTRY_AUTH_TOKEN`          | Vercel (build, all)           | Lets `@sentry/vite-plugin` upload the hidden source maps (scope `project:releases`, from Sentry → Settings → Auth Tokens)     |
| `VITE_VERCEL_ENV`            | injected from `VERCEL_ENV`    | Sentry's environment tag. On a deployment it also turns on sign-in and the image CDN for covers (`vite.config.ts`'s `define`) |
| `VITE_VERCEL_GIT_COMMIT_SHA` | injected from the build's SHA | Sentry's release, so stack frames map to the source                                                                           |

## Commands

| Command                                                      | What it does                                                                                              |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `npm run dev` / `npm run preview`                            | the Vite dev server / the production build, served locally                                                |
| `npm run build`                                              | lint, `tsc -b`, then `vite build`                                                                         |
| `npm run typecheck` / `npm run typecov`                      | `tsc -b` over every project (`tsconfig.json` lists them) / type coverage at 100% over the app and the API |
| `npm run lint` / `npm run lint:fix`                          | ESLint and Stylelint / their fixes (check the CSS diff: below)                                            |
| `npm run format` / `npm run format:check`                    | Prettier over the whole repo                                                                              |
| `npm run depcruise`                                          | the import layering rules (`.dependency-cruiser.cjs`)                                                     |
| `npm run codegen`                                            | typed GraphQL operations into `src/gql/` from `api/_schema.ts`                                            |
| `npm test` / `npm run test:watch` / `npm run test:coverage`  | Vitest; only `test:coverage` applies the 80% per-file gate CI runs                                        |
| `npm run test:mutation`                                      | StrykerJS over the files coverage measures (`stryker.config.json`)                                        |
| `npm run test:visual`                                        | Playwright screenshots of a `--mode test` build in WebKit, into `tests/visual/shots/` (below)             |
| `npx knip` / `npm run jscpd`                                 | the weekly audit's unused-code and duplication checks, expected to report nothing                         |
| `npm run eval`                                               | the Gemini eval (paid; below)                                                                             |
| `npm run gif -- <scenario.ts>`                               | a scenario's GIFs into `pr-gif/`, to try it before a push records and attaches it (`pr-gif.yml`)          |
| `npm run db:snapshot` / `npm run db:seed-preview`            | production's Turso into `dev-db.sqlite` / the preview database seeded from production                     |
| `npm run cards -- draft` / `save` (`cards -- dogs draft`...) | card copy (#295) and dog rules (#296) for places saved without them, through a review file                |
| `npm run regions:gen`                                        | `shared/isoRegions.ts` from ISO 3166 (needs Debian's `iso-codes`)                                         |
| `npm run icons:gen -- <name>…`                               | `src/lib/iconPaths.ts`: adds icons, or with no names fetches them all again                               |
| `npm run links:check` / `npm run instagram:check`            | every outbound link in the live catalog (#68) / Instagram's pages as sharing reads them (#6). Both weekly |

The git hooks:

- on commit: Prettier on the staged files, ESLint, Stylelint, the layering rules and `tsc -b`;
- on push: the tests under the coverage gate, plus the build.

Both do nothing when `$CI` is set.

**Don't run `lint:fix` on the CSS blind.** `src/index.css` uses Tailwind 4's `@theme`, `@utility`
and `@layer`. So Stylelint has only `stylelint-config-recommended`'s structural rules. An earlier
`--fix` over that file shipped broken CSS to production (#1). Read the CSS diff, and let the visual
tests check the built CSS.

## Tests

- **Unit tests** sit beside their source (`*.test.ts(x)`, property tests in `*.property.test.ts`),
  run by Vitest in jsdom with React Testing Library.
- **Coverage** measures `src/`, `api/`, `shared/`, `scripts/` and `eval/` at 80% per file. Entry
  points, generated code and test support are left out, each listed with its reason in
  `.github/ci.json`'s `unmeasured.files`.
- **Mutation testing** (`mutation.yml`) mutates the lines a PR changed in the files coverage
  measures. A monthly sweep (`mutation-sweep.yml`) covers everything.
- **Visual review** (jbhirsh/ci#64, `visual-review.yml`):
  - In CI the `visual` job takes every screenshot afresh and uploads them. They are written, never
    compared, into the git-ignored `tests/visual/shots/`. So a changed screen never fails that job,
    though a broken page still does.
  - Visual review compares a PR's screenshots with main's of the commit it's built on. It puts a
    before/after table in the PR's description, and sets the `Visual changes` status. CLAUDE.md says
    what accepts a change.
  - `Visual changes` is a required check. A changed screen fails it until the owner accepts the
    change. It also fails when the screenshots are missing.
  - The `visual` job skips, and so passes, on a PR whose every changed file is one no browser loads.
    Those are the API, scripts, unit tests and documents. jbhirsh/ci's `ui-scope/scope.ts` lists
    them, for every app. Visual review then reads the PR as "No screens taken".
  - Nothing is committed: no baselines, and nothing to update by hand.
  - The PR template is jbhirsh/ci's shared one. It has no "No visible UI change" box, since visual
    review decides whether a screen changed.
- **A plan's mockups** come from the same screenshots. Run **Visual regression** (`visual.yml`) by
  hand on main (CLAUDE.md has the command), with:
  - `mockup_patch`, the throwaway change. It may touch only the paths `visual-review.mockupPaths` in
    `.github/ci.json` allows, never a lockfile;
  - `mockup_issue`, the plan's issue. Visual review posts its table there.

### The Gemini eval

The Gemini calls are the one part of the app whose output a type-checker can't vouch for. A
well-formed response can still be wrong. `eval/` is a golden-set harness (#122). It grades what the
model returns across four surfaces:

- **`generateActivity`**: a title turned into a structured activity record.
- **`alltrailsLookup`**: a trail's rating, distance and elevation.
- **`discover`**: Explore's event search over a date window.
- **`tripSuggestions`**: catalog activities ranked for a new trip's request (#78), over a fixed
  catalog. The picks must include a clear fit, and nothing that breaks a hard constraint like "dogs"
  or "indoors".

Most grading is mechanical:

- schema and enum legality;
- expected categories, regions, park types and durations;
- coordinates within tolerance of a cited source;
- the right failure codes on adversarial input.

A narrow, search-grounded LLM judge grades only what a check can't. That is whether a generated
description or a discovered event is plausible.

**Settings.** The resolvers call `gemini-3.8-flash` with Google Search and URL context. So they look
facts up and read the links they're given. A JSON schema shapes every reply. Trip suggestions only
choose from the catalog, so they search nothing. The judge also runs on `gemini-3.8-flash` with
Google Search.

#122 asked for temperature-0 calls. The harness instead runs the production resolvers at their
production settings, so it measures what ships. Gemini 3.8 Flash ignores temperature, and search
results are live. Individual cases rotate run to run (typically about one flips) while the score
stays in band. So compare runs by score, not by which case failed.

**Running it:**

```sh
vercel env pull .env.local                             # provides GEMINI_API_KEY
npm run eval                                           # every case, judged
npm run eval -- --hikes --no-judge                     # the 7 hikes, graded on their AllTrails link
npm run eval -- --parks --no-judge                     # the 8 drafts graded on their park (or none)
npm run eval -- --feature generateActivity --no-judge  # every draft, unjudged
```

`--no-judge` drops the judge calls, about 40% of a full run's cost. Use it for a change that can't
affect the descriptions they grade. Run with them when the prompt or model changes.

Each run ends with its usage:

- drafts, and the Google and AllTrails searches they ran;
- judge calls and tokens;
- where a draft's time went;
- roughly what its searches cost past Google's free ones.

A full run has 26 cases, 22 of them paid Gemini calls, plus up to 19 judge calls. Once a mechanical
check has failed a case, its judge calls are skipped. A Google search costs about $14 per 1,000 past
the month's first 5,000. An AllTrails search costs about $4 per 1,000. So a full run costs about $2,
`--no-judge` about $1 and `--hikes --no-judge` well under that. It isn't part of `npm test`, as it
costs money and uses the network.

Cases run four at a time (`EVAL_CONCURRENCY` or `--concurrency`; `1` runs them in turn). Each event
line a case logs prints after its case's id, and is graded with that case alone.

**Thresholds.** A run passes at 90% (`EVAL_THRESHOLD` or `--threshold`, as a fraction such as
`0.85`). Infrastructure errors are transport failures, a judge that dies after its retry, and
per-case timeouts. They leave the denominator, so flaky infrastructure can't fail the gate. But if
they take too much of the set, the run is inconclusive. It fails below an 80% graded floor.

**CI.** `eval.yml` runs only by hand (Run workflow, on the branch to grade). Pick one:

- `hikes` or `parks`: the cheapest, unjudged;
- `drafts`: every draft, unjudged;
- `full`.

It once ran on pushes to ready PRs touching the AI code. That hit the project's monthly spend cap
more than once on one PR. Grade a PR once its AI changes are settled, and only as much as the change
can affect. A change that can't reach Gemini's answers needs no run.

It has no schedule, and skips green without `GEMINI_API_KEY`. It searches AllTrails only with
`AGENT_SEARCH_API_KEY` set too.

The golden set's review history, the judge's calibration and past scores are in the headers of
`eval/run-eval.ts` and `eval/judge.ts`.

## Required checks

`main` takes a PR only once these pass:

| Check (workflow)                                                                                                  | What it runs                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `test` (`ci.yml`)                                                                                                 | commit messages, autofix triggers, pins, writing, lint, Prettier, layering, type-check, type coverage and codegen drift. Then unit tests with coverage, unmeasured source files, build, bundle budget and `npm audit --omit=dev` (critical)      |
| `Claude Review` (`claude-review.yml`)                                                                             | jbhirsh/ci's AI review. This repo's guide is `.github/claude-review.md`                                                                                                                                                                          |
| `Mutation Tests (Stryker)` (`mutation.yml`)                                                                       | mutation testing of the lines a PR changed                                                                                                                                                                                                       |
| `visual` (`visual.yml`)                                                                                           | the pages' screenshots, taken for visual review. It fails on a page that breaks, never on a changed screen                                                                                                                                       |
| `smoke` (`smoke.yml`)                                                                                             | canary checks against the PR's Vercel preview, catching Vercel's no-build cached stubs. They want real data from `/api/graphql`, an anonymous trips query refused, and the HTML linking built CSS. They run again against production after merge |
| `Description Check` (`pr-description.yml`, the row `PR / Description Check`)                                      | jbhirsh/ci's description check: the PR's description is in the shared shape. The check's failure message says what to fix                                                                                                                        |
| `Visual changes` (`pr-screens.yml`'s `PR / Screens Check` and `visual-review.yml`)                                | the commit status visual review sets (a status, not a check run)                                                                                                                                                                                 |
| `Gitleaks` and `Semgrep` (`code-security.yml`, the rows `Code Security / Gitleaks` and `Code Security / Semgrep`) | secrets and static analysis                                                                                                                                                                                                                      |
| `Vercel`                                                                                                          | the preview deploy                                                                                                                                                                                                                               |

The ruleset also asks for:

- a linear history;
- resolved review threads;
- CodeQL with no high alerts;
- 80% coverage on GitHub's code coverage rule (the `test` job uploads its report).

## Deployment

The site runs on Vercel (`vercel.json`). That file sets:

- the SPA from `dist/`, with every non-API route falling back to `index.html`;
- `/api/auth/*` rewritten to the one function;
- the image CDN's sizes and allowed photo hosts.

`main` deploys to production. Every PR gets a preview, reading the preview Turso database. Seed that
from production with `npm run db:seed-preview` after rotating its credentials or adding activities
the smoke gate needs. Production builds upload hidden source maps to Sentry and delete them from
`dist/` before Vercel publishes.

**Previews skip pushes that can't change the site.** Vercel's free plan allows 100 deployments a
day, production's included. There is nothing to set up.

- `vercel.json`'s `ignoreCommand` (`scripts/vercel-ignore.ts`) skips a preview when only tests, CI
  files, docs or evals changed since the branch's last deployment. On a first push, that is since
  its PR's base, or main. It builds whenever it can't tell.
- A skipped push has no preview. `smoke-skipped.yml` reports the required `smoke` as passed on it,
  reading Vercel's "Canceled by Ignored Build Step" status. That workflow runs from `main`, so a
  change to it takes effect once merged.
- A change to a smoke workflow is never skipped.

## Dependency updates

Dependabot opens one grouped PR per ecosystem each Monday at 06:00 UTC, majors included. It opens a
security group as soon as an alert fires. The header of `.github/dependabot.yml` says why.

- **npm PRs merge themselves.** There is nothing to do unless one stays open.
  - `claude-autofix.yml` turns on auto-merge once the first check completes and `Visual changes`
    finds no changed screen.
  - A bump that moves a screen is left for you. Read its table and merge it yourself, since
    auto-merge never accepts a bot's screen change.
  - A bump built on a main commit with no shots waits for a rebase.
  - GitHub merges once every required check is green and every thread resolved. A red check is
    handed to autofix on the PR's branch.
- **GitHub Actions PRs are merged by hand**, since the Actions token can't merge a change to
  `.github/workflows/`. Skim a major's release notes, check CI, merge.

When a grouped npm PR is stuck, read the failing check: usually one package's major.

- If that major waits on another package's peer range, give it a `blocked-<package>` group in
  `dependabot.yml`. Name there what it waits on. It gets a PR of its own, red until that package
  catches up, and merges itself once green.
- If it needs code changes, upgrade it in its own PR.
- The one blocked group today is `blocked-typescript`, until typescript-eslint and type-coverage
  take TypeScript 7. Its red PR isn't stuck.

## One-time setup

- **Actions secrets:**
  - `GEMINI_API_KEY` and `AGENT_SEARCH_API_KEY`, for the eval;
  - `VERCEL_AUTOMATION_BYPASS_SECRET`, which lets the smoke gate through Vercel Authentication on
    previews;
  - `VERCEL_TOKEN` (optional), with which the smoke gate inspects a failed deployment;
  - `BOT_PR_TOKEN` (below).
- **`BOT_PR_TOKEN`** is a fine-grained token for this repository. It has Contents, Pull requests and
  Issues read and write and Actions read, and no Workflows permission. It is for:
  - Claude autofix, which pushes its fixes and runs `gh` with it, so its pushes start the PR's
    workflows. Actions read is for the failed runs' logs;
  - the README screenshot bot, which opens its PR from `bot/readme-screenshots` with it. A PR the
    default Actions token opens starts no workflows. Its required checks would never report, and it
    would never merge. Without `BOT_PR_TOKEN`, this bot uses the default token. That works at all
    only with Settings → Actions → General: "Allow GitHub Actions to create and approve pull
    requests";
  - visual review, which uploads its tables' pictures with it. They go on a PR or, for a mockup, on
    its issue (hence Issues write). GitHub takes attachments only from a person's token;
  - PR GIFs attach (`pr-gif-attach.yml`), and PR GIFs by hand (`pr-gif-manual.yml`), to attach GIFs,
    for the same reason.

- **Claude Review and autofix** run on the Agent SDK. They sign in to the API by workload identity
  federation. The workflows pass the IDs of a rule in the Anthropic Console (Workload identity). The
  IDs aren't secret. Claude Review uses the API only as a backup, after the subscription token (next
  bullet).
- **`CLAUDE_CODE_OAUTH_TOKEN`** is the owner's Claude subscription token, from `claude setup-token`.
  Keep it as an Actions secret and as a Dependabot secret. Dependabot's PRs see only Dependabot
  secrets. Each Claude Review pass signs in with it first. A pass stopped at its limit, or whose
  token is refused, runs once more on the API. Without it, every pass runs on the API alone
  (jbhirsh/ci#57).
- **Link fixes** (#421): the weekly link audit (`links.yml`) writes each replacement Claude proves
  straight to production, with no PR. It uses a Turso token that can only read and update the
  activities table. Make it in the organization Vercel made, for a year:

  ```sh
  turso org switch <the vercel-icfg organization>
  turso db tokens create fog-and-frontier-prod -p a:data_read,data_update -e 365d
  ```

  Then open Settings → Environments → `Production`, the one Vercel's deployments use:
  1. Check its Deployment branches are "Selected branches and tags" with the one rule `main`.
     "Protected branches" would admit any protected branch, and leaving it with no restriction would
     admit every branch.
  2. Add the token as its secret `TURSO_LINK_FIXES_TOKEN`.

  When the token expires, the apply job fails saying so. Make a new one the same way.

- **Pages:** Settings → Pages: Deploy from a branch, `job-reports`, `/ (root)`, for each job's
  report. `job-reports.yml` publishes them when CI finishes, so a PR's checks list shows no row for
  it.
- **Sentry:** install the GitHub integration on this repository (Sentry → Settings → Integrations →
  GitHub) and add a code mapping. Frames then link to the source, and Sentry comments on PRs
  touching code with open issues. The mapping is the project, branch `main`, source root `./` and
  stack-trace root, usually `~/`.
- **Alerts:** Vercel → Project → Observability → Alerts on `/api/*` 5xx spikes. In Sentry, the Issue
  Owners alerts with its weekly digest.
- **The shared Claude rules:** sessions read them from jbhirsh/ci. On your own computer, link them
  once as its `CONTRIBUTING.md` says ("The shared Claude rules").
- **Blame:** `git config blame.ignoreRevsFile .git-blame-ignore-revs`, so local blame skips the
  one-time reformat (GitHub's blame already does).
