import { getCurrentlyReading } from 'app/reading/goodreads'

const rowClass = 'flex flex-col md:flex-row space-x-0 md:space-x-2 mb-4'

export async function Reading() {
  let books = await getCurrentlyReading()

  if (books.length === 0) {
    return null
  }

  return (
    <div>
      <h2 className="font-semibold text-xl mt-12 mb-6 tracking-tighter">
        What I&apos;m reading
      </h2>
      {books.map((book) => {
        let row = (
          <>
            <p className="text-neutral-900 dark:text-neutral-100 tracking-tight">
              {book.title}
            </p>
            <p className="text-neutral-600 dark:text-neutral-400">
              {book.author}
            </p>
          </>
        )

        return book.url ? (
          <a
            key={book.url}
            className={rowClass}
            href={book.url}
            target="_blank"
            rel="noopener noreferrer"
            title={book.fullTitle}
          >
            {row}
          </a>
        ) : (
          <div key={book.fullTitle} className={rowClass}>
            {row}
          </div>
        )
      })}
    </div>
  )
}
