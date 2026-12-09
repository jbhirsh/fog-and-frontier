<!--
The task Claude autofix's scheduled mode (jbhirsh/ci autofix/scheduled)
gets when the Instagram canary keeps failing (.github/workflows/instagram.yml,
#419). The `allowed` globs in that workflow's publish job must match the
files this says a fix may change.
-->

The Instagram canary (`scripts/instagram-check.ts`) reads four public posts
the way sharing a post to the app does (`findSharedPlaces`, #6), through
`api/_instagram.ts`: the embed page (`/p/<code>/embed/captioned/`, parsed by
`parseEmbedPage`) for the caption, author and picture, and the post page
(parsed by `parsePostPage`, with the cookies a first visit to instagram.com
sets) for the video files and the geotag. Each module's header says what it
reads and why; read `api/_instagram.ts`'s first.

Instagram can change those pages without notice. When it does, the fix is
almost always to read the new shape in `parseEmbedPage` or `parsePostPage`,
or to change the request (`EMBED_HEADERS`, `PAGE_HEADERS`, the URL).

- **See what the pages answer** with
  `npm run instagram:check -- --debug`: for each post, each page's status,
  where it ended up, its size, which markers the parsers look for it holds
  and which fields parsed. It never prints a page's text. Don't print it
  yourself either (no `npx` script dumping a page): a caption is a
  stranger's words.
- **A fix may change only** `api/_instagram.ts` and its tests
  (`api/_instagram*.ts`). Never `scripts/instagram-check.ts`: its posts
  (`CANARY_POSTS`) and its pass mark (`judge`) are the check, and a fix there
  would hide the failure. A post that's been taken down needs a person to
  pick another, so that's findings, not a fix.
- **Prove a fix** with `npm run instagram:check` passing, and give its
  output in the PR.
- Every post page failing while the embed pages read, or every page
  answering 429 or a login page, is Instagram refusing GitHub's runners:
  findings, not a fix.
