<!--
The task Claude autofix's scheduled mode (jbhirsh/ci's scheduled-autofix
workflow) gets when the weekly link audit finds links dead twice in a row
(.github/workflows/links.yml, #421). The `allowed` glob in that workflow must
match what this says a fix may change; scripts/link-fixes.ts holds the rules.
-->

The link audit (`scripts/check-links.mjs`) reads every outbound link in the
live catalog, through the public `activities` query. It fetches each one. A
link found dead is fetched once more at once. Only a link dead both times is in
the report's `## Dead` table. Its row has the activity's id (in backticks), the
field and why.

The catalog lives only in Turso, not in this repo. So **a fix is a data file,
not a code change**, and there is no PR. The owner chose to have a proved link
written straight to production. Once your pass ends, another job, which you
never run in, applies your file to a fresh checkout. It runs the check below on
it. Only when every entry passes does it write them all to Turso.

- **Write one new file, `data/link-fixes.json`**, and nothing else. Any other
  file is refused, and the file is never committed:

  ```json
  {
    "entries": [
      {
        "id": "<the activity's id, from the report>",
        "field": "menuUrl",
        "old": "<the dead link, exactly as the report gives it>",
        "new": "<its replacement>",
        "why": "<where you found it: the search and the page that links it>"
      }
    ]
  }
  ```

  Format it with the repo's Prettier (`npx prettier --write <file>`).

- **At most 20 entries a pass**, the plainest first. The rest wait for next
  week. Only `menuUrl`, `reservationUrl`, `dogRulesUrl` and `coverImage` can
  change. An `allTrailsUrl` or `sourceUrl` that's dead goes in findings.
- **Where a replacement comes from:** search for the place. Take the page from
  the place's own site (its menu or reservations page), then its park's or
  city's page. Open it with WebFetch to see it's the right page.
  - Never use a link shortener, a search results page or a Google redirect.
  - Never use a listing or review site (Yelp, TripAdvisor, BringFido).
  - A cover image must stay on a host in `CDN_HOSTS` (`src/lib/imageCdn.ts`). A
    picture elsewhere is findings, since a new image host needs a code change.
- **Prove it** with the check the recheck job runs on your file:

  ```sh
  npm run links:fixes -- check data/link-fixes.json
  ```

  Each entry must show `ok`: production still holds the old link, and the new
  one answers. One entry that fails stops every one. So leave out any you can't
  prove, and put it in findings.

- **No successor** means the place closed, the menu moved behind an app, or
  every candidate fails the check. Put it in findings, one line per link with
  what you found. The run's summary shows them to the owner.
- Never change the smoke check's activity (`the-horse-park-at-woodside`).
