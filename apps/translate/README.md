# Translate

Text translation on the Pi, without internet: Bergamot (the engine of
Firefox's translations, compiled to WebAssembly) runs inside core. An admin
downloads languages (Firefox's own models, 57 languages); every account then
translates between any two of them (through English when there is no direct
model). User guide: [docs/03-modules/23-translate.md](../../docs/03-modules/23-translate.md).

A module served by core (`"service": "core"`, `"optional": true`): no
container, no port, no process of its own. This folder holds only the
manifest and this README.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `TRANSLATE_DATA_DIR` | `./data/translate` | The language models (40 to 140 MB per language), the catalog cache, partial downloads. |
| `TRANSLATE_CATALOG_URL` | empty | A Remote Settings collection (default: `https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models/records`) or a Bergamot model registry (`https://bergamot.s3.amazonaws.com/models/index.json`). |
| `TRANSLATE_IDLE_MINUTES` | `10` | The engine's worker stops after this long without a translation, giving its memory back. |

## Architecture

```
apps/core/src/domains/translate/
  api/translate.controller.ts       # /api/translate: languages, install/remove, catalog, translate
  application/translate.service.ts  # catalog cache, download queue, routing (direct or via English)
  infrastructure/catalog.ts         # the registry, every value checked and bounded
  infrastructure/model-store.ts     # models/<pair>/ on disk, downloads (size + SHA-256)
  infrastructure/bergamot.engine.ts # the worker thread: start on demand, queue, timeouts, idle stop
  infrastructure/bergamot.worker.ts # loads the package's .wasm + glue, links its fallback GEMM
```

- **Engine**: `@browsermt/bergamot-translator` (npm, MPL-2.0, JavaScript and
  WebAssembly only, so it is in core's image and in the process-mode
  bundle alike). Its own worker script expects a browser; ours loads the
  same glue with `vm.runInThisContext` in a `worker_threads` worker and reads
  the model files from disk. One translation at a time (16 waiting at most,
  then 503), 2 minutes at most (then the worker is stopped and the next call
  starts a new one), at most 4 directions in memory.
- **Models**: one direction per catalog entry (`de_en`, `en_de`, ...). A
  language is both directions to and from English. A download goes to
  `.partial/<pair>/` and is renamed into `models/<pair>/` whole, with
  `entry.json` (the registry entry) last; at every read the files must have
  the entry's sizes. Files are stored under fixed names, never the
  catalog's. A server may send them gzipped (the Bergamot registry's does);
  size and checksum are those of the plain files.
- **Catalog**: by default Firefox's Remote Settings collection
  `translations-models`: one record per file, with languages, a version, a
  release filter and an attachment (its address under the server's
  `capabilities.attachments.base_url`, read from the server's `/v1/`).
  Core takes, per direction, the newest version without a pre-release
  suffix whose files are all there, from records Firefox's desktop release
  uses (no `filter_expression`, or the one that only keeps Android's release
  out; Nightly, Beta and Android-only records are left out). The older
  Bergamot registry format (keys like `deen`) is read too. Read when older
  than a day (at most once an hour while that fails), cached in
  `catalog.json`. Only `https://` addresses (attachments under the
  attachments server only), sizes up to 300 MB a file, a SHA-256 per file
  and plain Marian options are accepted. A direction whose files changed in
  the catalog shows as an update.
- **Language codes**: ISO 639-1 with a script where the catalog has one
  (`zh-Hans`); a direction is `<from>_<to>` (`de_en`), also its folder name.
- **Engine and models**: the npm package is from 2022, Firefox's models are
  newer (versions 1 and 2); the package's .wasm loads both (checked with
  German, Japanese with separate vocabularies, and German to Japanese
  through English).
- Text is split into lines; blank lines are kept, each other line is one
  input of the batch.
- **Sync** (dataset `translate`, items: language codes): the sender lists
  its installed models as `SharedModel` (`catalog.ts`: per file its size and
  SHA-256, the version and options, no address) on `GET
  /api/sync/peer/models`, and serves each file at the signed link
  `peer/blob/translate/<pair>.<part>` (a bundle: `blobs/translate/`). The
  receiver checks every value with `parseShared` (the catalog's checks),
  takes only models it lacks or that are newer, and installs them with
  `TranslateService.receive`: the same queue and the same size and checksum
  checks as a download from Mozilla, fetched with `outpostFetch` (the peer's
  pinned certificate). `entry.json` of a received model keeps no link.

## API

| Route | Who | |
|---|---|---|
| `GET /api/translate/languages` | every account | the languages, their state and download progress |
| `POST /api/translate` | every account | `{ from, to, text }` -> `{ text, via, ms }` |
| `POST /api/translate/languages/:code` | admins | download a language (202) |
| `DELETE /api/translate/languages/:code` | admins | stop its download, delete its models |
| `POST /api/translate/catalog` | admins | read the catalog again now |

## Development

`npm run dev:core` with `MODULES=...,translate` in `.env`: the models go to
`./data/translate`. Tests: `npm test` in `apps/core`
(`domains/translate/**/*.spec.ts`).
