# Updating

New versions of Outpost are **releases** of the Git repository you
cloned: tags like `v0.2.0`. `update.sh` installs the newest one: it moves
the checkout to that release, downloads the new images and recreates every
container. Your data and `.env` are kept. The Pi needs internet access for
the update. (A Pi set up with the former Outpost OS image: see
[below](#a-pi-set-up-with-the-former-outpost-os-image).)

`update.sh` installs releases only, never the newest commit on `main`. A
checkout that is already newer than the newest release (installed from
`main` before) stays as it is until a newer release comes out.

## The update banner

Once a day, while the Pi is online, Outpost asks GitHub whether a newer
release exists. When there is one, admins see a banner on Home:

```
ⓘ  Outpost 0.2.0 is available
   Installed: 0.1.0. Released 2026-12-03.
   [Install now]  [What's new]  [Later]
```

- **Install now** installs it from the browser; see
  [From the web app](#from-the-web-app). Where that isn't set up (a Mac
  with containers, or `CORE_UPDATE_INSTALL=false`) the banner says to run `./update.sh` on
  the Pi instead.

- **What's new** shows the release notes (the version's part of the
  [Changelog](../07-changelog.md)).
- **Later** hides the banner on this browser until the next release.
- A release that needs you to do something shows a caution banner instead;
  read what's new before updating.
- The **Version** card on the [System](../03-modules/05-system.md) screen
  shows the installed version, the newest release and when Outpost last
  asked, and has **Check now** and **Install**.
- `./start.sh` and `./manage.sh status` print
  `Update available: Outpost 0.2.0` too.

Users (not admins) don't see the banner: they can't update.

The request goes to GitHub only and carries nothing about your Pi. Turn it
off with `CORE_UPDATE_CHECK=false` in `.env` and `./start.sh`; see
[Settings](../05-reference/01-settings.md). Offline, the last answer stays.

## From the web app

Admins can install a new release without a terminal: **Install now** in
the banner on Home, **Install** on the Version card of the System screen,
or `i` in the TUI (Admin > System). It asks first, then the Pi runs the
same `./update.sh --yes` you would run yourself, as the account Outpost
runs as, with everything described below: the release's signature check,
the new images (or the build without containers) and the restart.

- Outpost restarts on the way and is away for a few minutes. The page
  shows the progress and the end of the update's output, reconnects by
  itself and offers **Reload** for the new version.
- If it fails, the error and the output stay on the Version card; on the
  Pi `./update.sh` shows the same steps. A failure before the release is
  applied changes nothing.
- Who installed which version is in the activity log (Users).
- Nothing in it runs as root, and a step that would need `sudo` is
  skipped (there is no terminal to ask). On a Pi set up with the
  [former Outpost OS image](#a-pi-set-up-with-the-former-outpost-os-image),
  run `sudo outpost update` on the Pi once afterwards to update its system
  helpers too (it finds Outpost up to date and only does that).

`./install.sh` sets it up: two systemd user units, `outpost-update.path`
(it watches `update-run/request` in core's data folder) and
`outpost-update.service`. Without containers
(`OUTPOST_RUNTIME=processes`) it works without systemd too, on a Mac
for example: core runs as your account there and starts the update
itself, in the background, so it goes on while core restarts. With
containers it needs systemd, so not on a Mac.
`CORE_UPDATE_INSTALL=false` in `.env` and `./install.sh` turn it off;
updates are then only possible with `./update.sh`. `./uninstall.sh`
removes the units.

## Commands

```sh
./update.sh             # show what is new, ask, then update
./update.sh --check     # only show whether a new release is available
```

| Option | Effect |
|---|---|
| `--check` | Only shows whether a new release is available, and what it changes. Changes nothing. |
| `--yes` | Does not ask before updating. |
| `--clean` | Builds every image on this machine, from scratch, instead of downloading it. Slow on a Pi (10 to 30 minutes); use it when an image behaves strangely. |
| `--rebuild` | Reinstalls even when Outpost is already up to date. |
| `--help` | Prints the usage. |

## What it does

1. **Checks the checkout.** The project folder must be a Git clone, on a
   branch that has an upstream (for example `origin/main`), without local
   changes to tracked files. Otherwise it stops and tells you what to do
   (`git stash`, `git checkout main`, `git branch -u origin/main`).
2. **Fetches** the new commits and release tags without applying them yet,
   and picks the newest release (pre-releases like `v0.3.0-rc.1` are
   skipped). Without any release it says so and stops.
3. **Shows what is coming**: the installed and the available version
   (for example `0.2.0 (a1b2c3d, 2026-12-01)`), up to 15 of the new
   commits and which modules they touch. What a version changes is in the
   [Changelog](../07-changelog.md).
4. **Asks** (default yes). While the update runs, the modules are
   unavailable for a few minutes.
5. **Checks the release's signature.** Release tags are signed by the
   maintainer; `update.sh` installs one only when its signature matches a
   key the installed version lists in `.github/release-signers`. A release
   with a wrong or missing signature is refused. While that file lists no
   key (releases before signing started), it warns and goes on;
   `OUTPOST_REQUIRE_SIGNED=true` in `.env` refuses those too.
6. **Applies** the release with a fast-forward merge to its tag
   (`git merge --ff-only`). It never discards local commits or changes.
7. **Hands over to the new `update.sh`**, so that a changed update
   procedure already applies to this update. That part:
   - prints the command to go back (see below),
   - lists settings the new version added to `.env.example` that your
     `.env` does not have yet, with their defaults,
   - runs the new version's `./install.sh --yes`: it keeps every answer
     you gave, puts data folders the new version adds into your data
     folder, downloads the new images (builds them with `--clean`), and
     recreates every container.

**Image signatures.** CI signs every image it publishes (cosign, with
GitHub's identity for this repository's workflow; the signatures are in
Sigstore's public log). With [cosign](https://docs.sigstore.dev/cosign/system_config/installation/)
installed on the Pi (`sudo apt install cosign` where available, or the
release binary), the installer checks each image's signature before using
it and downloads exactly the signed image; one that doesn't check out is
built from the source instead. `OUTPOST_VERIFY_IMAGES` in `.env`: `auto`
(default, check when cosign is installed), `true` (always; stop without
cosign), `false`. Images from another registry (a fork) are checked only
when `OUTPOST_IMAGES_IDENTITY` names its workflow.

New settings need no action: the defaults apply. To change one, add it to
`.env` and run `./start.sh`, or re-run `./install.sh`.

If the download or build fails, the running containers keep their old
images. The code
is already the new version at that point; fix the problem and run
`./start.sh`, or go back.

If both your checkout and the release have commits the other lacks (local
commits), `update.sh` stops. Rebase by hand (`git rebase v<version>`), then
run `./start.sh`.

## Going back

After a successful pull, `update.sh` prints the way back to the version you
had:

```
✔ Updated a1b2c3d (2026-11-01) -> e4f5a6b (2026-11-09)
  Something wrong with the new version? Go back with:
    git reset --hard a1b2c3d && ./start.sh
```

Note the commit before you close the terminal. `git reset --hard` discards
local changes to tracked files; your data and `.env` are not tracked and
stay as they are. Settings or data written by a newer version may not be
understood by an older one, so check the screens after going back.

## When to re-run install.sh

`update.sh` does not ask any questions about modules or storage. Run
`./install.sh` after an update when you want to:

- install a module that the new version added,
- set a new setting that `install.sh` asks for (for example a module's data
  directory).

## A Pi set up with the former Outpost OS image

Outpost used to offer a ready-made card image for the Raspberry Pi. There
is none any more: new installs start from Raspberry Pi OS and the
[one command](../02-installation/01-install.md#prepare-the-raspberry-pi).
A Pi set up with that image keeps working and updating. There Outpost runs
as its own account `outpost`, so run its scripts through the `outpost`
command the image installed, with `sudo`:

```sh
sudo outpost update      # instead of ./update.sh; also updates the system helpers
sudo outpost tui         # instead of ./manage.sh tui
sudo outpost uninstall   # instead of ./uninstall.sh
```

## See also

- [Everyday commands](01-everyday-commands.md)
- [Backup and restore](03-backup-and-restore.md)
- [Troubleshooting](05-troubleshooting.md)

## From offline-pi to Outpost

The project used to be called offline-pi. The first `./start.sh` (or
`./update.sh`) after the rename removes the old `offline-pi-*` containers
and images and creates the `outpost-*` ones. Your data and `.env` stay as
they are.
