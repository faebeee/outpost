# Plan: portable bundle

> **Status (2026-12-13):** not started. Its first two parts are built:
> Maps is a domain of core, and process mode
> (`OUTPOST_RUNTIME=processes`, `lib/runtime.sh`) runs Outpost without
> containers, with Node and the tools of `tools.lock` and the release's
> ready-made build (`scripts/runtime-bundle.sh`). What's left is the part
> that needs no install at all.

## What it is

A download per system with its own Node runtime, the built app and the few
native tools, started by a small launcher. Unpack, start, done: no
installation, no admin rights, no bash. For "a laptop or office PC where I
can't install anything", and for moving an Outpost to another computer by
copying one folder. The Pi install stays as it is and remains the
recommended way.

## Decisions

| Question | Decision |
|---|---|
| Platforms | Linux x64 and arm64, macOS arm64 and x64, Windows x64. No Windows arm64 (no `kiwix-serve` build; x64 runs there through emulation). |
| Node | **The official Node runtime as a folder** (`runtime/`), not a single executable (SEA): simpler to build, update and debug. The version and checksums of `tools.lock`. |
| Network module | **Not available.** It needs Linux, NetworkManager and root helpers; shown as "not available on this system". |
| Process stats | Linux and macOS; Windows shows none in the first version. |
| Signature | **Open.** (a) a signed `SHA256SUMS` with an Ed25519 key whose public half is in the launcher (checked with Node's `crypto`, nothing to install); (b) cosign keyless like the images, which needs `cosign` on the computer. (a) fits "nothing to install" but adds a key to guard in CI secrets. Decide in B4. |

## Sessions

### B1: Build a bundle

**Goal:** `npm run bundle -- linux arm64` makes a working folder.

- [ ] `scripts/bundle.mjs`: reuses the ready-made build of
  `scripts/runtime-bundle.sh`, then the layout:

  ```
  outpost/
    outpost, outpost.cmd   launcher (B2)
    runtime/               Node, official build, checksum-pinned
    app/                   core, web dist, manifests (apps/*/module.json), docs/
    bin/                   pmtiles, kiwix-serve, kiwix-manage
    outpost.env.example    the settings that make sense here
    data/                  created at first start
  ```

- [ ] Core finds everything through the existing variables (`APPS_DIR`,
  `INFO_DOCS_DIR`, the web app's `dist/`, `MODULE_BINS`), set by the
  launcher like `lib/run-core.sh` does.
- [ ] Only modules that can run on the platform are in `MODULES`.

**Done when:** the folder, copied to a clean machine of that platform,
starts with `runtime/bin/node app/apps/core/dist/main.js` and the web app
works.

### B2: The launcher

**Goal:** one command for everything, on every system, without bash.

- [ ] `outpost` (sh) and `outpost.cmd` call `runtime/node launcher.js`.
- [ ] Commands: `start` (in the background, waits for the health check,
  prints the addresses), `stop`, `status`, `logs`, `users` and
  `users reset-password NAME` (through the loopback token, like
  `core_api`), `open` (the browser). `start --foreground` for a terminal
  or a service.
- [ ] Settings in `outpost.env` next to it, read as `KEY=VALUE` literally
  (the rules of `load_env`); data in `./data` unless `OUTPOST_DATA_DIR`
  says otherwise. A lock file prevents two instances on one folder.
- [ ] Double-click on Windows (`outpost.cmd` with no arguments) starts it
  and opens the browser.

**Done when:** on Linux, macOS and Windows: start, log in, stop, start
again with the same data, reset a password.

### B3: Start at login

**Goal:** `outpost autostart on|off|status`, without admin rights.

- [ ] Linux: a systemd user unit (and a hint about lingering).
- [ ] macOS: a LaunchAgent in `~/Library/LaunchAgents`.
- [ ] Windows: a Task Scheduler task "at log on" (`schtasks`, current
  user).
- [ ] Moving the folder: `autostart on` again rewrites the path; `status`
  warns when the entry points elsewhere.

**Done when:** after a restart and login, Outpost is up on each system.

### B4: CI and releases

**Goal:** every release has the five bundles, checked and signed.

- [ ] A job per platform on a matching runner: build, then a smoke test
  (start, first-run setup, `GET /api/auth/state`, a book from a tiny test
  ZIM, stop).
- [ ] Archives: `tar.gz` for Linux and macOS, `zip` for Windows; a size
  budget (under 150 MB packed) checked in CI.
- [ ] Decide and build the signature (see Decisions), attach the bundles
  and `SHA256SUMS` to the GitHub Release.
- [ ] `docs/06-development/10-releases.md` describes it.

**Done when:** a test tag produces a release with five bundles whose
signatures check out, and each one starts on a clean machine.

### B5: Updates and the user guide

**Goal:** a bundle can be updated, online and offline, and people know
what to expect.

- [ ] `UpdateService` knows the runtime: the banner says `outpost update`
  (or which file to download) instead of `./update.sh`; updates from the
  web app use the launcher.
- [ ] `outpost update [--file outpost-<version>-<platform>.zip]`: downloads
  or takes the file, checks the signature, swaps `runtime/`, `app/` and
  `bin/` (the old ones kept as `*.previous` for `outpost rollback`), keeps
  `data/` and `outpost.env`, restarts.
- [ ] `docs/02-installation/`: a page "Without an install (portable)":
  download, start, the first-start warnings (Windows SmartScreen: More
  info, Run anyway; macOS: right-click, Open, or `xattr -dr
  com.apple.quarantine outpost/`; the firewall asking whether other devices
  may connect: allow), what isn't available (hotspot, Network, Pi
  readings), moving it to another computer.
- [ ] Changelog: the portable download.

**Done when:** an older bundle updates to a newer one from a file without
internet, and rolls back.

## Risks

- **Isolation:** `kiwix-serve` and `pmtiles` run as the user, without a
  container (as in process mode). They only read files Outpost downloaded
  and listen on loopback; the passthrough rules (read only, `svcCsp`)
  stay. Say so in the docs.
- **Windows:** long paths, file locks while a file is open (atomic renames
  of `library.xml` and `.pmtiles` while served), antivirus scanning large
  downloads, no `fsync` on directories. Test early, in B1.
- **Unsigned programs:** without paid code signing (Windows) and Apple
  notarization, every bundle shows a first-start warning. Worth revisiting
  if the bundle is used widely.
