# Translate

Translate (`/translate`) translates text between languages on the Pi, without
internet. It uses Bergamot, the translation engine Firefox uses for its own
translations, which runs on the Pi's processor. Nothing you translate leaves
the Pi.

Translate is a module: `./install.sh` asks whether to install it (it is on
by default). It takes no room until languages are downloaded.

## Translating

Choose the language of your text (**From**) and the language to translate
into (**To**), type or paste the text and press **Translate** (or
Ctrl+Enter). The swap button between the two languages turns the direction
around and takes the translation along as the new text.

- Up to 5000 characters at once. Each line is translated on its own, so
  lists and paragraphs keep their shape.
- Every language translates to and from English. Two other languages (German
  to French, say) are translated through English; the screen says so under
  the translation. That takes about twice as long and loses a little
  quality.
- The first translation after a pause takes a few seconds longer: the Pi
  loads the languages into memory. They are given back after
  `TRANSLATE_IDLE_MINUTES` (10) without a translation.
- **Copy** puts the translation on the clipboard; it needs the secure
  connection (see [Connect](19-connect.md)). Without it, select the text.

The translations are machine translations: good enough to understand a
text or to make yourself understood, not for anything where a word matters
(medicine doses, legal text). Check those with someone who speaks the
language.

## Languages

Admins download the languages in [Setup](24-setup.md) > Translate (admin
bar); the Pi needs internet once for that. Each language takes 40 to 140 MB, most about
70 MB (both directions, to and from English). The list comes from Mozilla:
the same models Firefox uses for its translations, 57 languages besides
English, among them Arabic, Chinese (simplified and traditional), Dutch,
French, German, Hindi, Italian, Japanese, Korean, Persian, Polish,
Portuguese, Russian, Spanish, Turkish, Ukrainian and Vietnamese. **Find a
language** narrows the list.

| Button | What it does |
|---|---|
| **Download** | Downloads both directions in the background; the language can be used as soon as it is done. Several downloads wait for each other. |
| **Stop** | Stops a download that is waiting or running. |
| Delete (bin) | Deletes the language's models, after a question. |
| **Update** | Mozilla has published better models for an installed language: downloads them and replaces the old ones (the language keeps working meanwhile). |
| **Read the list again** | Reads the catalog again now (it is read once a day by itself while the Pi is online). |

A language marked **One direction** can be translated only into English or
only from it (a download was stopped half way): download it again.

An outpost without internet can get its languages from another outpost
instead: pair the two in [Sync](15-sync.md) and turn on **Translate** in the
sharing settings (all languages, or the ones you choose), or carry them
over in a bundle on a USB drive.

Every account can translate; only admins download and delete languages
(the [activity log](14-users.md) notes who did). Until a language is
downloaded, Translate says that an admin adds the languages in Setup.

## Where the models are

In `TRANSLATE_DATA_DIR` (`./data/translate`): `models/<pair>/` per
direction (`de_en` is German to English), `catalog.json` (the last catalog
read). They are not part of a [backup](../04-operations/03-backup-and-restore.md):
download them again on a new device, or get them through [Sync](15-sync.md).

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `TRANSLATE_DATA_DIR` | `./data/translate` | The language models, 40 to 140 MB per language. |
| `TRANSLATE_CATALOG_URL` | empty | Where the list of languages comes from: a Remote Settings collection of Firefox's models (a mirror, say), or a Bergamot model registry (`https://bergamot.s3.amazonaws.com/models/index.json`, 10 older languages). Empty: Mozilla's own, `https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models/records`. |
| `TRANSLATE_IDLE_MINUTES` | `10` | The engine gives its memory (a few hundred MB) back after this many minutes without a translation. |

## When something goes wrong

| What you see | What to do |
|---|---|
| "The list of languages could not be read" | The Pi has no internet, or the catalog server doesn't answer. Connect the Pi and press **Read the list again**. Installed languages keep working. |
| A download **Failed** | The message says why (no internet, a wrong checksum). Press **Retry**. |
| "The translator is busy" | Many translations at once. Try again in a moment. |
| "The translation engine is missing" | The installation lacks the engine's files. Update Outpost (`./update.sh`) or build it again (`./install.sh --build`). |
