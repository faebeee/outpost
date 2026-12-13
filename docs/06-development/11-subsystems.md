# Subsystems

How the larger parts of Outpost work inside: what each one keeps, which
files and helpers it uses, and why it is built that way. The rules for
changing them are in `AGENTS.md` in the project root; this page is the
background.

## Modules: start, stop and boot

- Which installed modules run is chosen with START on a module's gate
  (`ModuleGate`) or `./manage.sh start|stop <module>`, and stored in
  `CORE_DATA_DIR/modules.json` (the modules switched *off*).
- A domain that runs a process for its module calls
  `ModulesService.attach(id, { state, start, stop })` and supervises it:
  restart with backoff, a clean stop, its output in core's logger
  (`domains/library/infrastructure/process-supervisor.ts`). `start` must
  be idempotent: `attach()` and `reconcile()` may both call it. A module
  without a process is on while installed (not `controllable`).
- Core uses `restart: on-failure`: Podman restarts a crash but not a stop.
  There is no `restart: always`, so `podman-restart.service` skips
  Outpost.
- **At boot** the systemd user unit `outpost.service` (`lib/autostart.sh`,
  enabled by `install.sh`, with lingering) runs `start.sh --boot`, which
  starts the existing core container. When core starts it brings every
  module into its desired state (`ModulesService.reconcile`).
- Core talks to the user's `podman.socket` (libpod REST,
  `src/platform/modules/podman.service.ts`) for its own container's state,
  and would start a module with a container of its own through it.
- **Installed vs running**: `MODULES` in `.env` (written by `install.sh`)
  says which modules are shown, get their data folder and run their hooks.
  Adding one means running `./install.sh` again.
- **Features** (`"switchable": true`: Board, Supplies, Chat, Missions,
  Notes, Files) are switched on the Config screen through the same
  `/api/modules/:id/start|stop` and `modules.json`. Turned off, a feature
  is hidden for everyone (`isAvailable()` in the web app), core refuses
  `/api/<id>/...` (404, `platform/modules/feature-gate.ts`) and the
  namespace `/<id>` (open connections are closed), and
  `ModulesService.isInstalled(id)` is false. The data is kept.

## SSH

The Config screen and the terminal app's Admin > System switch SSH
(`SshController` in domain system, `/api/system/ssh`, admins).

- Core writes `on` or `off` to `CORE_DATA_DIR/ssh/ssh.request`
  (`SshStore`). Root's `host/ssh` (`outpost-ssh.sh`, a path unit) applies
  it, removes the request and reports in `ssh.json`.
- The helper accepts only those two words, never follows a symlink and
  never installs a package.
- `ssh/` is local to the device (not in backups).
- `install.sh` queues the helper on a first run (`install_ssh` after the
  data folder, `lib/ssh.sh`, a `root_task`; `--ssh` also turns SSH on).
  `./manage.sh ssh setup|on|off|status`. The OS image installs it in
  `host_helpers` and turns SSH on at its first start (`enable_ssh`,
  `SSH=on` in `outpost.conf` by default). `uninstall.sh` leaves SSH and
  the helper alone.

## Storage on a USB drive

Where the data that grows lives: the `*_DIR`s of manifests with
`"largeData": true` (maps, map assets, books, files). Asked after the first
admin is made (`StorageWelcome` in `AuthGate`), changed on Config >
Storage (`StorageCard`), and Home's first step `storage`
(`StorageController` in domain system, `/api/system/storage`, admins).

- Core writes `scan`, `sd` or `use <UUID>` to
  `CORE_DATA_DIR/storage/storage.request` (`StorageStore`, which also keeps
  `chosen.json`).
- Root's `host/storage` (`outpost-storage.sh`, a path unit,
  `KillMode=process`) checks the UUID is a USB drive plugged in now, mounts
  it with root's own copy of `host/usb-storage` (never the checkout's
  scripts as root), then runs
  `./install.sh --yes --large-data-dir=<mount>/outpost` (or `=none`) **as
  Outpost's account**. It reads the request and writes `storage.json` as
  that account too, so a symlink there can't make root touch another file.
- `install.sh` (`storage_configure`, `lib/storage.sh`) puts those
  `*_DIR`s under `OUTPOST_LARGE_DATA_DIR`, checks the free space
  (`enough_space`) and stops core before the first copy
  (`storage_stop_core`); `start.sh` starts it again. Core's own data
  (accounts, keys) and Network's never move there.
- `install.sh` writes a marker (`.outpost-drive`) into each large folder
  on the drive (`drive_markers`) and refuses to run while one is missing
  (`drive_present`).
- Core checks the markers before any module starts
  (`platform/storage/drive.ts`, `driveMissingAtStart()` in `main.ts`).
  With the drive missing, `largeData` modules count as not installed
  (`ModulesService.installedModule`), `DriveService` (domain system)
  watches for it and restarts core once it is back, and
  `GET /api/system/drive` (open to every account) lets the web app's
  `DriveGate` (inside `AuthGate`) block every screen meanwhile. In
  container mode `start.sh` still refuses to start without the folders.
- `storage/` is local to the device (not in backups). `install.sh` queues
  the helper on a first run without a question (`install_drive`,
  `lib/drive.sh`, a `root_task`), `./manage.sh storage setup|status`, the
  OS image installs it in `host_helpers`; `uninstall.sh` leaves it alone
  (`host/storage/uninstall-storage.sh`).

## Accounts and sessions

User guide: [Users](../03-modules/14-users.md).

- `UsersStore` (`CORE_DATA_DIR/users.json`, scrypt hashes in
  `password.ts`).
- `SessionsStore` (`sessions.json`): only the SHA-256 of each token, 30
  days. Per login also the device summary from the User-Agent, the last
  address and last use, written at most every 5 minutes. Admins list and
  end sessions by a `ref` derived from the hash
  (`/api/users/:id/sessions`).
- `AuthService.resolve()`: the session cookie `outpost_session` over HTTP
  or `__Secure-outpost_session` (Secure) over HTTPS, both httpOnly and
  SameSite=Strict, or the bearer token. `sessionTokens()` reads them, the
  HTTPS one first. There are two names because a browser never lets an
  http:// page replace a Secure cookie.
- `authMiddleware` answers 401 for `/api/` and `/svc/` without a session;
  a `/svc/` page load redirects to `/`. `AuthIoAdapter` does the same for
  Socket.IO. The rule itself is one function, `access()` in
  `auth.middleware.ts`, used by the HTTP middleware, the passthrough's
  WebSocket upgrades and every Socket.IO namespace.
- The three files (with `cli.token`) are mode 600 (`JsonFile` takes
  `{ mode }`).
- Domain `src/domains/users/`: `AuthController` (`/api/auth`: state,
  setup, login, logout, password) and `UsersController` (`/api/users`,
  admins only).
- **Scripts**: core writes a random local admin token to
  `CORE_DATA_DIR/cli.token` at start and accepts it only from a loopback
  peer (`isLocalPeer`). `core_api` (`lib/modules.sh`) sends it as
  `Authorization: Bearer`, the whole request as a curl config on stdin (no
  secret in `ps`), on macOS through `podman machine ssh` so it is local.
- **First run**: while no account exists, `POST /api/auth/setup` creates
  the admin, without a code (an outpost is set up without a screen, from a
  phone on the OS image's hotspot), so whoever comes first is admin.
  `start.sh` prints a reminder (`needs_admin`).
- **Web**: `apps/web/src/app/auth.tsx`: `AuthGate` (wraps the frame in
  `routes/__root.tsx`, shows the first-run setup or the login), `useMe()`
  (`{ user, isAdmin }`), `AccountButton` (in every header). `main.tsx`
  fetches the auth state again on any 401.

## Activity log and journal

- **Activity log** (`src/platform/activity/`, `ActivityStore`):
  `CORE_DATA_DIR/activity.json`, mode 600, at most 5000 entries and 180
  days, written within 30 s. Logins, account changes, deletes of shared
  data and admin actions, with who and from where. Admins read it at
  `/api/users/activity`; the sentences are in
  `apps/web/src/features/users/Activity.tsx`.
- **Journal** (`src/platform/journal/`, `JournalStore`):
  `CORE_DATA_DIR/journal.json`, at most 3000 entries and 90 days, written
  within 15 s. What happened to shared content, for every account (Home's
  log), without addresses or logins. Sync records what it received
  (`sync.received`). The same `kind` and `ref` by the same person within
  10 minutes counts up one entry. Kinds are listed in `LOG_KINDS`
  (`dashboard.dto.ts`), their sentences and icons in
  `apps/web/src/features/home/LogPanel.tsx`.

## HTTPS

`platform/tls/`:

- `polyglotServer` serves HTTP and HTTPS on `PORT`: the first byte of a
  connection tells them apart, and both reach the one Node HTTP server, so
  routes, Socket.IO and upgrades need nothing of their own (`req.secure`
  says which).
- `TlsService` keeps a certificate authority per outpost in
  `CORE_DATA_DIR/tls/` (ECDSA P-256, name constraints: private IPv4
  ranges, `.local`, `localhost`, `TLS_HOSTNAMES`) and a server certificate
  for the host's names and addresses, swapped in without a restart. The
  name constraints mean a phone that trusts the CA is not exposed for real
  websites.
- **HTTPS only** (`platform/tls/https-only.ts`, `plainVerdict`;
  `TLS_ONLY=false` turns it off): over plain HTTP from another device a
  page load is redirected to `https://`, and `/api/`, `/svc/` and
  Socket.IO are refused (403), except `PLAIN_API`: the captive portal's
  welcome page and its two calls, the CA download, `/api/sync/pair` and
  `/api/sync/peer/*`. Loopback (the scripts' `core_api`, Vite's proxy)
  stays on `http://`.
- The plain session cookie (`outpost_session`) counts only from loopback
  then (`AuthService.plainCookie`); from another device `httpsOnly` ends
  its session and clears it, over HTTPS too.
- Features that need a secure context (geolocation, clipboard, service
  workers) check `window.isSecureContext` and point to Connect.

## Content-Security-Policy

- The web app's policy (`platform/web/web.ts`, `webCsp`): scripts from
  core only, the inline theme boot allowed by its hash (computed from the
  built `index.html` at start), no plugins, no framing by other sites.
- The passthrough (`svcCsp`) gives a module's documents `sandbox` (an
  opaque origin), except kiwix: its viewer runs on core's origin, so every
  document there but kiwix's own pages (`KIWIX_PAGES`) runs without
  scripts (`KNOWLEDGE_BOOK_SCRIPTS=true` allows them).
- The passthrough drops a module's `Set-Cookie` and sets
  `X-Forwarded-For` itself.
- Every answer gets `X-Frame-Options: SAMEORIGIN`, `nosniff` and
  `Referrer-Policy: same-origin`; the auth API `no-store`.

## Sync between outposts

User guide: [Sync](../03-modules/15-sync.md).

- Sync is HTTPS only (TLS 1.3). `PeerClient` trusts the peer's own CA
  alone (`StoredPeer.ca`). `PeersStore` sets the pins of
  `platform/tls/pinned-fetch.ts` at every save, by peer id and origin,
  one undici `Agent` per CA, closed when unused; there is no host name
  check.
- The CA is fetched over plain HTTP from `peer/tls` with an HMAC of the
  pairing secret over a fresh challenge and the CA's fingerprint
  (`caProof`), and again once when a certificate check fails.
- `PeerGuard.verify`/`verifyBlob` refuse plain HTTP from another device
  (426), `peer/tls` excepted. A peer's signed blob links are `https://`
  and downloaded with `outpostFetch` (the pinned agent for a paired
  origin, the system's CAs otherwise).
- `/api/sync/peer/*` has no session: `authMiddleware` lets it through
  (`isPeerPath`, plain spelling only) and every route there checks the
  caller itself (`PeerGuard`: signed request, signed link, or loopback
  plus token). A peer is never a `SessionUser` and only gets what this
  device's profile for it marks "send" (`SenderService`).
  `/api/sync/pair` is public and rate limited.
- **Discovery** (multicast DNS, `DiscoveryService`, `platform/mdns/`):
  what it hears is a hint, never proof. A paired device's stored address
  changes only after it answered `peer/proof` there (HMAC over a
  challenge and the address it answered on), and `peer/proof` never notes
  the caller's address. Packets are parsed with bounds on every length,
  count and table (`platform/mdns/dns-packet.ts`, `Browser`).
- **Syncable records** carry a `uid`, their `origin` instance, the HLC of
  their last change (`InstanceService.now()`, `platform/instance/hlc.ts`)
  and a local `seq`; deleting leaves a tombstone
  (`platform/sync/record-merge.ts`). The store offers `changes(since)` and
  `applyRemote()`; `SenderService` and `RunService` have a case per kind.
  `domains/sync/sync-tls.spec.ts` starts two real cores
  (`dist-test/main.js`) and syncs between them.

## The Wi-Fi helper

The Network module's interface pages (`/network/$iface`) give each Wi-Fi
interface one job (`PUT /api/network/interfaces/:name`: join a Wi-Fi, run
a hotspot, or off); the Wi-Fi country is `PUT /api/network/country`. Both
are an admin's, like the whole module (`"admin": true`).

- Core only writes `wifi.request` (mode 600) in `NETWORK_DATA_DIR`.
- Root's `outpost-wifi.sh` (`host/wifi`, a path unit) moves it out of that
  folder before reading it. The folder is the account's, so the helper
  never follows a symlink there, and writes its reports with `set -C`,
  `chown -h` and a rename. It checks every value again and puts the
  interface back as it was when the job fails or leaves the Pi without
  any connection.
- A job is a NetworkManager profile (`outpost-wifi-<iface>`,
  `outpost-hotspot-<iface>`), so it is kept at every boot. With no
  connection a minute after a start, the helper opens the rescue hotspot
  (`outpost-rescue`, `/etc/outpost-wifi.env`), so the Pi can't be locked
  out.
- The text reports for `./manage.sh network` (`GET /api/network/cli/*`)
  check `SessionUser.local` and refuse every browser session; they are not
  in the OpenAPI document.
- The image's hotspot has a password from the start (`HOTSPOT_PASSWORD` in
  `outpost.conf`, else a made-up one in `outpost-setup.txt`).

## Backup and restore

The Backup screen and `./manage.sh backup|restore`
(`domains/system/application/backup.ts`, `backup.service.ts`).

- A backup is a zip of `CORE_DATA_DIR` (`core/`, minus `cli.token`,
  `package/`, `backup/`, `restore/`, `before-restore-*`, temporary and
  broken files), the Files folder with `files` (`files/`), `.env` as
  `outpost.env` (never restored) and `.outpost-backup` (`FORMAT`,
  version, date).
- A restore is staged as `CORE_DATA_DIR/restore/pending.zip` (an upload
  checked by `inspectBackup`, or put there by the script) and applied by
  `applyPendingRestore` in `main.ts` **before the app is created**, so no
  store holds its file. The old data is renamed to
  `before-restore-<time>/` and moved back on failure; the outcome goes to
  `restore/result.json`.
- Core restarts itself only when Podman or systemd will start it again
  (`platform/runtime/restart.ts`, exit 75).
- A new file in `CORE_DATA_DIR` is in backups automatically; one that is
  local to the device goes into `coreLocal()`.
- Zips are read by `platform/storage/zip-reader.ts` (checks CRCs;
  `safeEntryPath` for names).

## Install package

The Backup screen offers a ZIP to install Outpost on another device without
internet (`domains/system/application/package.service.ts`,
`/api/system/package`, admins).

- Written by `platform/storage/zip-writer.ts` (ZIP64, modes and symlinks
  kept) in `CORE_DATA_DIR/package/`.
- It holds the files git tracks (read from `.git/index`,
  `infrastructure/git-index.ts`: no git binary), `.git` (credentials
  removed from its config), and per runtime the core image (libpod
  `images/{name}/get`) or `.runtime`, `node_modules` and every `dist`,
  plus the map fonts (`offline/maps-assets/`) and `.outpost-package`
  (`KEY=VALUE`: version, runtime, `OUTPOST_TAG`, `BUILD_STAMP`).
- Never `.env`, data folders or logs (tested).
- On the new device the scripts read it: `load_package_image`
  (`lib/images.sh`, before any pull or build), `package_value` for the tag
  and the build stamp when git is missing (`lib/common.sh`,
  `lib/runtime.sh`), the runtime default (`install_choose_runtime`), and
  `maps_configure` copies the fonts.

## Updates from the web app

The Version card, Home's banner and the terminal app
(`POST /api/system/update/install`, admins, only while a newer release is
known).

- Core writes `install` to `CORE_DATA_DIR/update-run/request`
  (`UpdateRunStore`).
- The systemd user path unit `outpost-update.path` (`lib/app-update.sh`,
  set up by `install.sh` with the start at boot) runs `lib/run-update.sh`
  as the user: `./update.sh --yes` with no terminal, its state in
  `run.json`, its output in `run.log` (mode 600).
- The unit has `KillMode=process` (the containers it recreates must
  outlive it); the runner is all in `main()`, because the update replaces
  the file.
- Core restarts on the way and follows the run again at start
  (`UpdateService.watchInstall`, socket event `update`).
- Process mode without a systemd user manager (`nohup`, macOS): no units;
  `lib/run-core.sh` sets `OUTPOST_UPDATE_SPAWN=true` and core `spawn`s
  `lib/run-update.sh` itself, detached (its own session, so `runtime_stop`
  killing core's pid leaves it), with only the account's basic variables.
- Nothing runs as root. `CORE_UPDATE_INSTALL=false` turns it off.
  `update-run/` is local to the device (not in backups).
- Core's update check (`UpdateService`, `/releases/latest` once a day
  while online, `CORE_UPDATE_CHECK`) shows admins the banner. A changelog
  line starting with `Action needed:` turns it into a caution.

## Process mode

`OUTPOST_RUNTIME=processes` (`./install.sh --processes`; `lib/runtime.sh`,
`lib/run-core.sh`): Outpost without Podman.

- Node and the modules' tools come from `tools.lock` (version and SHA-256
  per platform, the same file core's image build reads; never sourced)
  into `.runtime/` (gitignored).
- The checkout is built there (`npm ci`, turbo; skipped while
  `.runtime/build.stamp` matches the commit and local changes). For a
  clean checkout of a release tag cloned from GitHub, the release's
  ready-made build is used instead (`outpost-runtime-<version>.tar.xz`:
  `scripts/runtime-bundle.sh`, job `runtime-bundle` of `images.yml`,
  cosign signed). `runtime_fetch_prebuilt` checks its SHA-256, the
  signature per `OUTPOST_VERIFY_IMAGES`, the commit in its
  `.outpost-runtime`, and that it holds only `node_modules`,
  `apps/*/dist`, `packages/*/dist` with no link out. Any doubt builds
  here, as does `OUTPOST_BUILD=true`. Its packages are JavaScript only
  (the script refuses a native module).
- `lib/run-core.sh` runs `apps/core/dist/main.js` with `.env` exported
  (`load_env export`), every `*_DIR` absolute, and the variables compose
  would set (`DATA_DIR`, `FILES_DIR`, `OUTPOST_DIR`, `HOST_ROOT=/`).
- The systemd user unit `outpost.service` runs it (`Restart=on-failure`,
  `KillMode=mixed`; `ProtectSystem=strict`, `ProtectHome=read-only`,
  `PrivateTmp` and `ReadWritePaths=` of the data folders when
  `systemd-run` shows the user manager can sandbox). Without a systemd
  user manager `start.sh` runs it with `nohup` and a pid file.
- `start.sh`, `stop.sh`, `manage.sh` (status, logs) and `install.sh`
  branch on `is_process_mode`. Switching to it stops (never removes) this
  checkout's core container; switching back stops the process.

## Outpost OS image

`sudo image/build-image.sh` builds a Raspberry Pi OS Lite image with
Outpost on it: process mode, built, every module's tools, the map fonts,
the `APT_PACKAGES` of `image/image.lock`. Details in `image/README.md`.
`image/build-local.sh` builds it from the checkout as it is (uncommitted
changes as a snapshot commit; macOS: in the rootful Podman machine), to
test a change without CI.

Its first start (`image/files/outpost-firstboot`, root) runs
`./install.sh --yes --processes` as the account `outpost` **without
internet**, then the host helpers as root (`outpost-firstboot
--host-helpers`, also after `outpost install|update`).
`verify-offline.sh` proves in every build, with the network cut off, that
nothing the install fetches is missing.

## The web app offline

`src/app/pwa.ts`, `sw/sw.js`, `public/manifest.webmanifest`:

- On a secure connection the service worker keeps every built file (a
  page loads from it at once) and saves the GET answers listed in `KEEP`
  (auth state, modules, board, notes, supplies, missions), used when the
  Pi doesn't answer; `Screen` then shows the offline banner.
- Saved data is dropped on login, logout and a new version. The worker's
  file list and version are written at build time (`vite.config.ts`).
- **Size**: the build writes `.br`/`.gz` copies of every text file
  (`precompress` in `vite.config.ts`), which core sends by
  `Accept-Encoding` (`platform/web/web.ts`). `/assets/*` is cached for a
  year (hashed names). Core's JSON answers are gzipped
  (`platform/http/compress.ts`).
- **Vitals**: core samples every `SAMPLE_INTERVAL_MS` only while a client
  sent `watch` true on `/system` (the visible System screen), else every
  `SAMPLE_IDLE_INTERVAL_MS`.
