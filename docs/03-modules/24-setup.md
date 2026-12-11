# Setup

Setup (`/setup`, in the admin bar) is where admins choose the data the
modules work with offline: map regions, library books and translation
languages, and where they see the Assistant's models. Only here is data
downloaded, updated or deleted. The module screens (Maps, Library,
Translate, Assistant) show it to every account, without anything that
changes it: core refuses those changes to everyone but admins.

Users don't see Setup. Where data is missing, their screens say that an
admin adds it in Setup; while a download runs, they see its progress.

## The overview

One card for each installed module that needs data, with what it has, a
badge and MANAGE:

| Badge | Meaning |
|---|---|
| `READY` | Data is there |
| `DOWNLOADING` | A download is running |
| `NEEDS ATTENTION` | A download failed or stopped, the Library's last sync had problems, a language has newer models, or the list of languages could not be read |
| `NOTHING DOWNLOADED YET` | Nothing there yet |

Each page has a SETUP button before its title (top left) that leads back here.

## Maps

`/setup/maps`: the map with every region on it, and a panel with:

- the one-time setup (fonts, styles and the region catalog), until it is
  done,
- the download that runs, with PAUSE and CANCEL,
- UNFINISHED DOWNLOADS, to resume or delete,
- the regions, with export and delete,
- ADD REGION: search a place, choose the detail level, check the size,
  download. The place you pick is outlined on the map.

Details: [Maps](02-maps.md#downloading-a-region).

## Library

`/setup/library`: the book catalog (the starter set, the curated books by
topic, a book by its Kiwix name), APPLY, CHECK FOR NEWER VERSIONS and the
sync's RETRY. Details: [Library](03-library.md#choosing-books).

## Translate

`/setup/translate`: every language of the catalog, with DOWNLOAD, UPDATE,
STOP and delete, and READ THE LIST AGAIN. Details:
[Translate](23-translate.md#languages).

## Assistant

`/setup/assistant`, shown when the Assistant is set up: the models in
Ollama with their size and kind, and suggested models. Read only: models
are added on the Pi with `ollama pull`. Details:
[Assistant](18-assistant.md#models).

## On the Pi

The scripts work as before, with the Pi's own admin access: for example
`./manage.sh knowledge sync`.
