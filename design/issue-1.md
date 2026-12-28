# Design: "What I'm reading" section under the musings list (#1)

## Goal

Show the books Jayson is currently reading on the home page, directly under the list of musings, pulled automatically from his Goodreads "currently-reading" shelf. Nothing to maintain by hand: move a book on Goodreads and the site follows within the hour.

## What people see

A new section sits under the musings list on the home page. The `/musings` page also shows that list but stays as it is (Jayson's choice):

- Heading "What I'm reading" (an `h2`, one step smaller than the page's `h1`).
- One row per book: title in the main text colour, author in the muted colour. On desktop they sit on one line; on mobile the author drops under the title, the same way post rows stack date over title today.
- Each row links to the book's page on Goodreads and opens in a new tab.
- A closing "more on goodreads" link with the footer's arrow icon, going to the full shelf.
- Up to 5 books, most recently added first.
- Text only. No covers, ratings or progress: the site has no images in its lists today and the section should read as part of the same page.

Titles are shortened to the main title: Goodreads returns "Solve for Happy: Engineer Your Path to Joy", the row shows "Solve for Happy". The full title goes in the link's `title` attribute.

### Mocks

Drawn at real size with the site's font (Geist), spacing and colours. The books are the three on Jayson's shelf on 2026-12-28, fetched from the endpoint below.

| State | Mock |
| --- | --- |
| Home page, desktop, light | ![](mocks/issue-1-home-desktop-light.png) |
| Home page, desktop, dark | ![](mocks/issue-1-home-desktop-dark.png) |
| Home page, mobile, light | ![](mocks/issue-1-home-mobile-light.png) |
| Home page, mobile, dark | ![](mocks/issue-1-home-mobile-dark.png) |
| Goodreads unavailable or shelf empty: the section is left out and the page looks as it does today | ![](mocks/issue-1-home-desktop-unavailable.png) |

The repo has no design canvas or mock convention, so the mocks are image files under `design/mocks/`.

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
GET https://www.goodreads.com/review/custom_widget/54333481?shelf=currently-reading&num_books=5&sort=date_added&order=d&widget_id=1
```

Jayson's Goodreads user id is `54333481` (from https://www.goodreads.com/user/show/54333481). The profile is public: this request returned his three current books.

- `widget_id` must be present (any number). Without it Goodreads ignores `shelf` and `num_books` and returns its defaults.
- The response is JavaScript, not JSON: `var widget_code = '<html…>'` followed by a `document.write`. The HTML is a JS-escaped string (`\"`, `\/`, `\n`, `\'`).
- Each book is a `gr_custom_each_container_` block holding `gr_custom_title_` (a link with the title; the href is `https://www.goodreads.com/review/show/<review id>?utm_…`) and `gr_custom_author_` (a link with the author's name). Class names end with the `widget_id` (`gr_custom_title_1`), so match on the prefix.
- A wrong or private user id still returns 200, with the text "widget is not correct" and no book blocks.
- The response sends `cache-control: max-age=0, private`, so caching is ours to do.

## How it's built

No new dependency, no API route, no client-side JavaScript.

- `app/reading/goodreads.ts`: `getCurrentlyReading(): Promise<Book[]>` where `Book = { title, fullTitle, author, url }`.
  - `fetch` the URL above with `next: { revalidate: 3600 }` and a 5 second timeout (`AbortSignal.timeout`).
  - Pull the `widget_code` string out, unescape it, then read title, link and author from each block with regular expressions. Decode HTML entities (`&amp;`, `&#39;`, `&quot;`). Strip the `utm_*` query from links.
  - Short title: cut at the first `": "` and drop a trailing series note such as `" (Dune, #1)"`.
  - Any failure (network error, timeout, non-200, no `widget_code`, zero books) returns `[]`. It never throws, so a Goodreads outage cannot fail a build or break a page.
  - The user id (`54333481`) and shelf name are constants at the top of the file. The id is public (it is in the profile URL), so it is not a secret and needs no env var.
- `app/components/reading.tsx`: async server component `Reading`. Returns `null` when the list is empty; otherwise renders the heading, rows and "more on goodreads" link with the same Tailwind classes the post rows and footer links use.
- `app/components/posts.tsx` is left alone. `<Reading />` is placed after `<BlogPosts />` in `app/page.tsx` only. `app/musings/page.tsx` is not touched.

The home page is static today. The hourly `revalidate` on the fetch turns it into a page Vercel regenerates in the background at most once an hour: visitors always get a cached page, and Goodreads sees at most one request an hour.

## Edge cases

- **Goodreads down, slow or blocking us**: section hidden; the next hourly refresh tries again.
- **Empty shelf** (between books): section hidden rather than an empty heading.
- **Profile made private later, or wrong id**: same as down.
- **Goodreads changes the widget markup**: parsing finds no books, section hidden. Nothing else on the page depends on it.
- **Long titles, several authors**: rows wrap; the widget lists the first author only.
- **Odd characters in titles** (apostrophes, including the curly one in "Poor Charlie’s Almanack", ampersands, non-Latin text): covered by unescaping and entity decoding; React escapes on output, so widget HTML is never injected into the page.
- **Links** carry `rel="noopener noreferrer"` and `target="_blank"`, like the footer links.
- **Sitemap, RSS, OG image**: unchanged.

## Decisions and open questions

Answered by Jayson on the board:

1. Goodreads profile: https://www.goodreads.com/user/show/54333481.
2. Placement: home page only.

Still on its default (`.agent-kanban/questions.json`):

3. Rows: text only (default), or small cover thumbnails next to each title.

Left out on purpose: a "recently read" list, star ratings, reading progress, and a `/reading` page. The widget can serve the `read` shelf with ratings, so these are easy to add later if wanted.

## How the work splits

One issue. The whole change is one small fetch-and-parse file, one small component, and one line in the home page, about 100 lines in a repo with no tests or API layer to extend. The fetcher is not usable without the section and the section is not usable without the fetcher, so splitting them would give two PRs where neither works alone. It continues on this card (#1).
