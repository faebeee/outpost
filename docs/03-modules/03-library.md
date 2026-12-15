# Library

The Library keeps offline books on the Pi: medical and first-aid guides,
food and water, repair manuals, survival guides and reference works such as
Wikipedia. They are Kiwix books (ZIM files). Once downloaded, you can read
and search them with no internet. Open it with Library in the module nav
(`/library`).

Nothing is downloaded when you install Outpost. An admin chooses the
books, in [Setup](24-setup.md) > Library; everyone reads them here.

## The library screen

The screen shows:

- **Full-text search**: a search field with a `LOCAL` badge, a SEARCH IN
  list and the SEARCH button (see [Searching](#searching)).
- **Books**: every installed book with its language, number of articles,
  date and size. `TITLES ONLY` means the book has no full-text index, so
  search finds it by title only. Tap a book to read it.
- For admins, CHOOSE BOOKS IN SETUP, which opens Setup > Library. While
  books download, everyone sees the progress here.

The context line shows the number of books, their total size and the date
of the newest one.

## Choosing books

Books are chosen by admins, in Setup > Library (admin bar; the old address
`/library/catalog` leads there). Other accounts can't add or delete books
(core refuses it). At the top, the **starter set** banner ticks WikiMed,
Military medicine, NHS Medicines A-Z and CD3WD (first aid, medicines and
water, about 2.4 GB) in one go (TICK ALL); it goes away once the Pi keeps
all four. Below it, ALL lists the curated books by topic (medical and
first aid; food, water and growing; shelter, repair and off-grid; general
survival; radio and electronics; general reference; learning and science;
literature) and ON THIS BOX only the books the Pi keeps or that you have
just ticked. Wikipedia, WikiMed, iFixit, Wiktionary, Wikivoyage and Project
Gutenberg are also offered in German, French and Italian. Each row has a
short description, the language and an approximate size. The book that is
downloading shows its progress in its row. A badge says where a book
stands:

| Badge | Meaning |
|---|---|
| `INSTALLED` | On the Pi and readable |
| `DOWNLOADING` | Downloading now |
| `QUEUED` | Selected, waits for its turn |
| `NOT DOWNLOADED` | Selected, but not on the Pi yet (for example no internet during the last sync) |
| `WILL DOWNLOAD` | You have just ticked it; downloads once you apply |
| `WILL BE DELETED` | Installed, and you have unticked it |

1. Tick the books you want. Untick an installed book to delete it.
   Each topic's heading counts the ticked books and their size.
2. As soon as you change something, a bar at the bottom shows how many
   books will be downloaded and about how much, how many deleted, and how
   much of the free space on the library disk the downloads take. A
   `Probably not enough space` banner warns you when they do not fit.
   Books that do not fit are skipped.
3. Press APPLY. If your change deletes books, the button reads
   HOLD TO DELETE `<N>` AND APPLY: hold it for 3 seconds to confirm.
   RESET undoes your changes before you apply.

To add a book that is not in the list, press ANOTHER BOOK BY ITS KIWIX
NAME at the bottom, type its name and press ADD. The name is the file name
from `download.kiwix.org/zim/` without the date and `.zim`, for example
`wikipedia_de_all_nopic`. Its size is known once the download starts.

## Downloads (sync)

Downloads need internet and run in the background on the Pi. You can keep
using the Library, or close the browser. While books download, a card
shows `SYNCING`, which book (`BOOK 2 OF 5`), the file name and the
progress. Each book appears in the list as
soon as it is complete.

On some disks (for example exFAT drives) the progress bar is missing, but
the download still runs.

When the sync is done, the Books section shows `UP TO DATE`. If it shows
`SYNC PROBLEMS` or `SYNC INTERRUPTED`, a banner explains what happened.
Press RETRY when you have internet again. After a restart of the Pi,
unfinished downloads resume by themselves (unless `KNOWLEDGE_AUTO_SYNC` is
set to `false`).

## Reading

Tap a book to open it in the reader. The pages are Kiwix's own book pages,
with their links and pictures. Use the back button in the header to return
to the Library, or the open-in-new-tab button to read in a separate tab.

Book pages open without their scripts. A book is made by someone else and
opens with your login, so a script in it could act as you. Text, pictures
and links work as usual; a few interactive books (simulations, quizzes)
need their scripts. To allow them, set `KNOWLEDGE_BOOK_SCRIPTS=true` in
`.env` and run `./start.sh`, if you trust every book you install.

## Searching

Type words in FULL-TEXT SEARCH, choose where to search in SEARCH IN and
press SEARCH. You can search all books of one language, or one book.
Books in different languages are searched one language at a time. Results
come in pages. Tap a result to open the article.

Search only covers books with a full-text index; books marked
`TITLES ONLY` are left out of a language-wide search. If none has one, the
Library says there is nothing to search. When kiwix can't search some
books together (for example a book in several languages), the Library
searches them one after the other and lists the results book by book,
medical books first.

## Updates and pruning

In Setup > Library, press CHECK FOR NEWER VERSIONS to download newer versions
of your installed books. The Library switches to the newest version as soon
as it is complete. The old file stays on disk until you prune it.

Pruning (deleting old versions and books that are no longer selected) is
done on the Pi:

```bash
./manage.sh knowledge list     # installed books, served or missing
./manage.sh knowledge sync     # download missing selected books now
./manage.sh knowledge update   # download newer versions
./manage.sh knowledge prune    # delete old versions, asks first
```

These commands go through Outpost's core, so Outpost and the Library
module need to be running. Downloads run in the background: follow them on
the Library screen or on the Logs screen (core, lines marked `library`).
See [Everyday commands](../04-operations/01-everyday-commands.md).

## Storage needs

Books range from a few MB to very large: some curated collections are over
200 GB. The catalog shows the size of each book and the free space before
you apply. Books live in `KNOWLEDGE_CONTENT_DIR`. For more than a few books,
put it on an SSD: see [Storage](../02-installation/02-storage.md).
