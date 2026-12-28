# Design: "What I'm reading" section under the musings list (#1)

## Goal

Show books Jayson is currently reading on the home page, directly under the list of musings, pulled from his Goodreads "currently-reading" shelf. Only books he has approved are ever shown: some of what he reads is personal, so the site works from an allowlist and shows nothing it has not been told it may show.

## What people see

A new section sits under the musings list on the home page. The `/musings` page also shows that list but stays as it is (Jayson's choice):

- Heading "What I'm reading" (an `h2`, one step smaller than the page's `h1`).
- One row per book: title in the main text colour, author in the muted colour. On desktop they sit on one line; on mobile the author drops under the title, the same way post rows stack date over title today.
- A book appears only if it is both on the Goodreads currently-reading shelf and on the allowlist. Anything else on the shelf is invisible to the site.
- Each row links to the book's own page on Goodreads (`/book/show/<book id>`) and opens in a new tab. Nothing on the site links to Jayson's Goodreads profile, shelves or reviews, because those pages show the whole shelf.
- Up to 5 books, most recently added first.
- Text only. No covers, ratings or progress.

Titles are shortened to the main title: Goodreads returns "Poor Charlie’s Almanack: The Essential Wit and Wisdom of Charles T. Munger", the row shows "Poor Charlie’s Almanack". The full title goes in the link's `title` attribute.

### Mocks

Drawn at real size with the site's font (Geist), spacing and colours. The three books are the ones on the shelf on 2026-12-28 and are the proposed starting allowlist (see open questions).

| State | Mock |
| --- | --- |
| Home page, desktop, light | ![](mocks/issue-1-home-desktop-light.png) |
| Home page, desktop, dark | ![](mocks/issue-1-home-desktop-dark.png) |
| Home page, mobile, light | ![](mocks/issue-1-home-mobile-light.png) |
| Home page, mobile, dark | ![](mocks/issue-1-home-mobile-dark.png) |
| Nothing to show (no allowlisted book on the shelf, Goodreads unavailable, or the user id not set): the section is left out and the page looks as it does today | ![](mocks/issue-1-home-desktop-unavailable.png) |

The repo has no design canvas or mock convention, so the mocks are image files under `design/mocks/`.

## The allowlist

A list of approved titles in the repo, `app/reading/allowlist.ts`:

```ts
// Only these books can appear under "What I'm reading".
export const allowlist = [
  'The Well of Ascension',
  "Poor Charlie's Almanack",
  'The Art of Doing Science and Engineering',
]
```

- **To share a book**: add its title and merge. It shows once it is also on the currently-reading shelf. Titles can be added ahead of time (a book not started yet) and left in after finishing; a title that is not on the shelf does nothing.
- **To stop sharing a book**: remove the line, or take the book off the shelf.
- **Matching**: an entry matches a shelf book when it equals the book's main title or its full title, ignoring case, punctuation, spacing and straight versus curly apostrophes. No partial or fuzzy matching, so an entry can never pull in a different book.
- **Fail closed**: a new book added on Goodreads stays hidden until its title is added. A typo in the list hides that book; it cannot reveal another. An empty list hides the section.

### Why a list in the repo and not a Goodreads shelf

Tagging books with a dedicated Goodreads shelf would avoid a commit per book, and it was tested. It is not safe: when the widget endpoint is asked for a shelf that does not exist (renamed, deleted, misspelt), it answers 200 with the **currently-reading shelf instead**, with no error. A mistake with the shelf name would publish every book being read. The repo list cannot fail that way. The trade is one small commit per new book.

## Where the data comes from

Checked against Goodreads on 2026-12-28:

| Source | Result |
| --- | --- |
| Official API (`/review/list/<id>.xml`) | 401. Goodreads stopped issuing API keys in 2020. |
| Shelf RSS (`/review/list_rss/<id>?shelf=...`), the usual unofficial route | 404 for every user id tried. It is gone. |
| Shelf HTML page (`/review/list/<id>`) | 202 with an empty body and `x-amzn-waf-action: challenge`. Needs a real browser; not usable from a server. |
| **Shelf widget script (`/review/custom_widget/<id>`)** | **200 with no key, cookie or special user agent. This is the one to use.** |

The widget script is what Goodreads hands out for embedding a shelf on a blog, so reading it is the use it was made for.

Request:

```
GET https://www.goodreads.com/review/custom_widget/<GOODREADS_USER_ID>?shelf=currently-reading&num_books=20&sort=date_added&order=d&widget_id=1
```

- `widget_id` must be present (any number). Without it Goodreads ignores `shelf` and `num_books` and returns its defaults.
- 20 books are requested so the allowlist is applied to the whole shelf; the 5-row cap is applied after filtering.
- The response is JavaScript, not JSON: `var widget_code = '<html…>'` followed by a `document.write`. The HTML is a JS-escaped string (`\"`, `\/`, `\n`, `\'`).
- Each book is a `gr_custom_each_container_1` block holding `gr_custom_book_container_1` (cover image), `gr_custom_title_1` (a link with the title) and `gr_custom_author_1` (a link with the author's name). Class names end with the `widget_id`, so match on the prefix.
- The book id is in the cover image URL: `…/books/1678558347l/123224262._SY75_.jpg` is book `123224262`. The title link itself points at Jayson's review page and must not be used.
- A wrong or private user id still returns 200, with the text "widget is not correct" and no book blocks.
- The response sends `cache-control: max-age=0, private`, so caching is ours to do.

The Goodreads profile has to stay public for this to work. That is a Goodreads setting, not something the site controls: anyone who finds the profile on Goodreads can see every shelf. The site does not link to it or name it.

## How it's built

No new dependency, no API route, no client-side JavaScript.

- `app/reading/allowlist.ts`: the list above.
- `app/reading/goodreads.ts`: `getCurrentlyReading(): Promise<Book[]>` where `Book = { title, fullTitle, author, url? }`.
  - Reads the user id from the `GOODREADS_USER_ID` environment variable (server only, no `NEXT_PUBLIC_` prefix). The repo is public, so the id is kept out of the code. If it is not set, return `[]` without fetching.
  - `fetch` the URL above with `next: { revalidate: 3600 }` and a 5 second timeout (`AbortSignal.timeout`).
  - Pull the `widget_code` string out, unescape it, then read title, author and cover URL from each block with regular expressions. Decode HTML entities (`&amp;`, `&#39;`, `&quot;`).
  - Short title: cut at the first `": "` and drop a trailing series note such as `" (Mistborn, #2)"`.
  - **Filter by the allowlist before anything else is done with the data**, then keep the first 5. Books that do not match are dropped inside this function and never reach a component, a log line or the page.
  - `url` is `https://www.goodreads.com/book/show/<book id>` when the id can be read from the cover URL; otherwise it is left out and the row is plain text.
  - Any failure (network error, timeout, non-200, no `widget_code`, zero books) returns `[]`. It never throws, so a Goodreads outage cannot fail a build or break a page.
- `app/components/reading.tsx`: async server component `Reading`. Returns `null` when the list is empty; otherwise renders the heading and rows with the same Tailwind classes the post rows use.
- `app/components/posts.tsx` is left alone. `<Reading />` is placed after `<BlogPosts />` in `app/page.tsx` only. `app/musings/page.tsx` is not touched.

The home page is static today. The hourly `revalidate` on the fetch turns it into a page Vercel regenerates in the background at most once an hour: visitors always get a cached page, and Goodreads sees at most one request an hour. A change to the allowlist takes effect on the deploy that merges it.

## Edge cases

- **A personal book is on the shelf**: not on the allowlist, so it is dropped on the server. It is not in the page HTML, the RSC payload, the sitemap or the RSS feed.
- **New book started, title not added yet**: hidden until added. This is the intended default.
- **Goodreads changes an edition's title or subtitle**: matching on the main title usually still holds; if not, the book disappears until the entry is updated. It never causes a different book to show.
- **Two books with the same title**: both would match one entry. Accepted; the entry was approved for that title.
- **Goodreads down, slow or blocking us**: section hidden; the next hourly refresh tries again.
- **`GOODREADS_USER_ID` missing** (local dev, preview without the variable): section hidden, build passes.
- **Profile made private later, or wrong id**: same as down.
- **Goodreads changes the widget markup**: parsing finds no books, section hidden.
- **No cover on a book**: no book id, so the row is plain text rather than a link.
- **Odd characters in titles** (the curly apostrophe in "Poor Charlie’s Almanack", ampersands, non-Latin text): covered by unescaping, entity decoding and the matching rules; React escapes on output, so widget HTML is never injected into the page.
- **Links** carry `rel="noopener noreferrer"` and `target="_blank"`, like the footer links.

## Decisions and open questions

Answered by Jayson on the board:

1. Goodreads profile: supplied. It is kept in an environment variable rather than in this public repo.
2. Placement: home page only.
3. Books must be allowlisted (this revision).

Open, with the defaults this design uses (`.agent-kanban/questions.json`):

- q3 Rows: text only (default), or small cover thumbnails.
- q4 Where the allowlist lives: a list of titles in the repo (default), or a Goodreads shelf (not recommended, for the reason above).
- q5 Starting allowlist: the three books in the mocks (default), or a different list.
- q6 An earlier commit on this PR's branch and the PR description's edit history contain the Goodreads profile link. Default: leave them. The alternative is to rewrite the branch so the link is gone from its commits.

Left out on purpose: a "recently read" list, star ratings, reading progress, a `/reading` page, and any link to the Goodreads profile.

## Setup only Jayson can do

Add `GOODREADS_USER_ID` (the number in the Goodreads profile URL) to the Vercel project's environment variables for Production and Preview. Listed in `.agent-kanban/steps/1.json`. Until it is set the section stays hidden.

## How the work splits

One issue. The change is one fetch-parse-filter file, a short allowlist file, one small component and one line in the home page, about 120 lines in a repo with no tests or API layer to extend. The allowlist is not a later slice: the section must not ship without it, so it belongs in the same PR as the fetcher and the component. It continues on this card (#1).
