<!--
The task Claude autofix's scheduled mode (jbhirsh/ci's scheduled-autofix
workflow) gets when the weekly link audit finds links dead twice in a row
(.github/workflows/links.yml, #421). The `allowed` glob in that workflow must
match what this says a fix may change; scripts/link-fixes.ts holds the rules.
-->

The link audit (`scripts/check-links.mjs`) reads every outbound link in the
live catalog through the public `activities` query and fetches each one; a
link found dead is fetched once more at once, and only a link dead both times
is in the report's `## Dead` table, with its activity's id (in backticks),
the field and why. The catalog lives only in Turso, not in this repo, so **a
fix is a data file, not a code change**, and there is no PR: the owner chose
to have a proved link written straight to production. Once your pass ends, a
job you never run in applies your file to a fresh checkout, runs the check
below on it, and only when every entry passes writes them all to Turso.

- **Write one new file, `data/link-fixes.json`**, and nothing else (any other
  file is refused, and the file is never committed):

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

- **At most 20 entries a pass**, the plainest first; the rest wait for next
  week. Only `menuUrl`, `reservationUrl`, `dogRulesUrl` and `coverImage` can
  change; an `allTrailsUrl` or `sourceUrl` that's dead goes in findings.
- **Where a replacement comes from:** search for the place, and take the
  page from the place's own site (its menu or reservations page), then its
  park's or city's page. Open it with WebFetch to see it's the right page.
  Never a link shortener, a search results page, a listing or review site
  (Yelp, TripAdvisor, BringFido) or a Google redirect. A cover image must
  stay on a host in `CDN_HOSTS` (`src/lib/imageCdn.ts`): a picture elsewhere
  is findings, since a new image host needs a code change.
- **Prove it** with the check the recheck job runs on your file:

  ```sh
  npm run links:fixes -- check data/link-fixes.json
  ```

  Each entry must show `ok`: production still holds the old link, and the new
  one answers. One entry that fails stops every one, so leave out any you
  can't prove and put it in findings.

- **No successor** (the place closed, the menu moved behind an app, every
  candidate fails the check): findings, one line per link with what you
  found. The run's summary shows them to the owner.
- Never change the smoke check's activity (`the-horse-park-at-woodside`).
