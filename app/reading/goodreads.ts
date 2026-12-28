import { allowlist } from './allowlist'

export type Book = {
  title: string
  fullTitle: string
  author: string
  url?: string
}

const MAX_BOOKS = 5

const namedEntities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] === '#') {
      let hex = entity[1] === 'x' || entity[1] === 'X'
      let code = parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10)
      try {
        return String.fromCodePoint(code)
      } catch {
        return match
      }
    }
    return namedEntities[entity.toLowerCase()] ?? match
  })
}

// The widget script is `var widget_code = '<html>'`, a JS-escaped string.
function extractWidgetHtml(script: string): string | null {
  let match = script.match(/var\s+widget_code\s*=\s*'((?:[^'\\]|\\[\s\S])*)'/)
  if (!match) return null
  return match[1].replace(/\\([\s\S])/g, (_, char) =>
    char === 'n' ? '\n' : char === 't' ? '\t' : char === 'r' ? '' : char
  )
}

function text(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim()
}

// Text of the first link inside the element whose class starts with `prefix`.
function linkText(block: string, prefix: string): string {
  let start = block.search(new RegExp(`class="${prefix}\\d*"`))
  if (start === -1) return ''
  let match = block.slice(start).match(/<a\b[^>]*>([\s\S]*?)<\/a>/)
  return match ? text(match[1]) : ''
}

// The book id is the number before the first "." in the cover file name:
// .../books/1678558347l/123224262._SY75_.jpg is book 123224262.
function bookId(block: string): string | null {
  let start = block.search(/class="gr_custom_book_container_\d*"/)
  if (start === -1) return null
  let src = block.slice(start).match(/<img\b[^>]*\bsrc="([^"]*)"/)
  if (!src) return null
  let file = decodeEntities(src[1]).split(/[?#]/)[0].split('/').pop() ?? ''
  let id = file.split('.')[0]
  return /^\d+$/.test(id) ? id : null
}

function shortTitle(fullTitle: string): string {
  let short = fullTitle.split(': ')[0]
  short = short.replace(/\s*\([^()]*#[^()]*\)\s*$/, '').trim()
  return short || fullTitle
}

function normalise(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201F\u2033]/g, '"')
    .replace(/[^\p{L}\p{N}]/gu, '')
}

function parseBooks(html: string): Book[] {
  let approved = new Set(allowlist.map(normalise).filter(Boolean))
  let books: Book[] = []

  let blocks = html.split(/class="gr_custom_each_container_\d*"/).slice(1)
  for (let block of blocks) {
    let fullTitle = linkText(block, 'gr_custom_title_')
    if (!fullTitle) continue
    let title = shortTitle(fullTitle)

    // Allowlist check comes first: a book that is not approved goes no further.
    if (!approved.has(normalise(title)) && !approved.has(normalise(fullTitle))) {
      continue
    }

    let book: Book = {
      title,
      fullTitle,
      author: linkText(block, 'gr_custom_author_'),
    }
    let id = bookId(block)
    if (id) book.url = `https://www.goodreads.com/book/show/${id}`

    books.push(book)
    if (books.length === MAX_BOOKS) break
  }

  return books
}

export async function getCurrentlyReading(): Promise<Book[]> {
  try {
    let id = process.env.GOODREADS_USER_ID?.trim()
    if (!id || !/^\d+$/.test(id) || allowlist.length === 0) return []

    let response = await fetch(
      `https://www.goodreads.com/review/custom_widget/${id}?shelf=currently-reading&num_books=20&sort=date_added&order=d&widget_id=1`,
      { next: { revalidate: 3600 }, signal: AbortSignal.timeout(5000) }
    )
    if (!response.ok) return []

    let html = extractWidgetHtml(await response.text())
    if (!html) return []

    return parseBooks(html)
  } catch {
    // Goodreads being down or changed must never break the page or the build.
    return []
  }
}
