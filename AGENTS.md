# AGENTS.md: conventions for Outpost

Outpost is **one app** meant to run offline on a host like a Raspberry Pi:
one Podman Compose project, one set of scripts, one `.env`, one port. It is
made of **modules** (maps, library, network, ...), chosen at install and
served by **core**, the one container. Core is the **one API** (NestJS, one
domain module per feature, the modules included) and serves the **one web
app** (`apps/web`, React + TanStack), so the user
works with every module through a single UI. The code is a **Turborepo
monorepo on npm workspaces**: every module is an app in `apps/`, shared code
lives in `packages/`. Read this before adding a feature or a module or
touching the scripts.

## Layout

```
compose.yml              # the whole stack, project "outpost"
compose.macos.yml        # added on macOS (lib/common.sh): what the remote API lacks
.env.example             # checked in; documents every var
.env                     # gitignored; written by install.sh only
get.sh                   # one-line install: installs git, clones, runs install.sh
install.sh               # choose modules + data folder, get images, autostart, start.sh
tools.lock               # native tools (Node, pmtiles, kiwix) pinned per platform: image build + process mode
start.sh                 # get the image, (re)create core; core starts the modules
stop.sh                  # stop core, then every module (nothing removed)
update.sh                # move to the newest release tag, then its install.sh --yes
manage.sh                # status, start/stop, logs, users, module commands
uninstall.sh             # remove containers/images; data only on confirmation
lib/common.sh            # log helpers, compose wrapper, .env helpers
lib/ui.sh                # prompts: inputs, menus, checkboxes, spinner (ui_*)
lib/platform.sh          # Linux/macOS differences, Bash 3.2 stand-ins
lib/install.sh           # install.sh's steps (host check, basics, modules)
lib/storage.sh           # the data folder(s): storage_configure, prompt_dir, resync_dir
lib/images.sh            # get_images: download the commit's images or build them
lib/autostart.sh         # outpost.service: start at boot (systemd user unit)
lib/ssh.sh               # SSH on/off through host/ssh (install.sh --ssh, manage.sh ssh)
lib/drive.sh             # maps, books, files on a USB drive through host/storage (manage.sh storage)
lib/runtime.sh           # process mode: Node, tools, build in .runtime/; start/stop core without Podman
lib/run-core.sh          # process mode: runs core with .env's settings (outpost.service's ExecStart)
lib/app-update.sh        # updates from the web app: outpost-update.path/.service (systemd user units)
lib/run-update.sh        # their runner: ./update.sh --yes for the app, reports in CORE_DATA_DIR/update-run/
lib/modules.sh           # module registry for the scripts, hooks, core_api
lib/migrate.sh           # adopts the old per-app layout, offline-pi -> outpost
lib/update.sh            # update.sh: git checks, versions, incoming changes, new settings
lib/backup.sh            # manage.sh backup / restore (through core; restore applied at core start)
lib/modules/<name>.sh    # per-module hooks (configure, post_build, manage, ...)
package.json             # npm workspaces root (apps/*, apps/maps/*, packages/*)
package-lock.json        # the one lockfile of every JS workspace
turbo.json               # Turborepo tasks: build, typecheck, dev
tsconfig.base.json       # shared TypeScript base config
.dockerignore            # images build with the repo root as context
.github/workflows/images.yml # CI: every service's image per commit, to ghcr.io, signed
.github/workflows/ci.yml # CI: typecheck, core's tests, bash -n, shellcheck
.github/dependabot.yml   # keeps pinned actions and base images current
.github/release-signers  # SSH keys release tags are signed with (update.sh checks)
.shellcheckrc            # shellcheck settings
apps/<name>/             # one module or screen: module.json, README (code in core and web)
apps/core/               # the API (domains), passthrough, supervisor (always on)
apps/logs/               # a screen served by core: module.json + README only
apps/diagnostics/        # the same: troubleshooting checks (core domain diagnostics)
apps/info/               # the docs screen, served by core (reads docs/)
apps/files/              # the shared folder, served by core (domain files)
apps/supplies/           # the supplies list, served by core (domain supplies)
apps/board/              # the notice board, served by core (domain board)
apps/backup/             # backup, restore, install package: a screen served by core, admins only (domain system)
apps/setup/              # the data of the modules (map regions, books, languages, Assistant models): a screen served by core, admins only
apps/config/             # the feature switches (Board, Chat, ...): a screen served by core, admins only
apps/chat/               # chat between accounts: a room and private conversations (domain chat)
apps/users/              # the accounts screen, served by core (domain users, admins only)
apps/connect/            # QR codes to join the Wi-Fi and Outpost, HTTPS help (domain connect)
apps/sync/               # sync with other outposts, served by core (domain sync, admins only)
apps/notes/              # nested rich-text notes, served by core (domain notes; Tiptap editor)
apps/missions/           # mission planning, served by core (domain missions)
apps/web/                # the web app: every screen of every module
apps/web/sw/sw.js        # its service worker (installed app, offline shell)
apps/tui/                # the terminal app (Ink): ./manage.sh tui, logs in like the browser, core's API only
apps/landing/            # the project's landing site (static, not on the Pi): index.html + docs.html (docs/)
apps/assistant/          # questions to the host's Ollama, served by core (domain assistant)
apps/translate/          # text translation on the Pi, served by core (domain translate; Bergamot in a worker thread)
packages/ui/             # @outpost/ui: Outpost design system (DESIGN.md)
packages/api-client/     # @outpost/api-client: generated from core's OpenAPI
packages/maps-shared/    # @outpost/maps-shared: map types and limits for the web app
host/hotspot-pi/         # host-level utility, no container (see below)
host/network-guard/      # host-level: enforces the network module's block list (root)
host/hotspot-name/       # host-level: <name>.local and the captive portal on the hotspot (avahi + dnsmasq + nft, root)
host/usb-storage/        # host-level: automount a USB drive (fstab + udev)
host/power-save/         # host-level: Bluetooth, unused services, LEDs, screen, disk spin-down (root)
host/ssh/                # host-level: switches SSH for core (CORE_DATA_DIR/ssh/ssh.request, root)
host/storage/            # host-level: mounts a USB drive and moves the large data there (CORE_DATA_DIR/storage/storage.request, root)
image/                   # the Outpost OS image: Raspberry Pi OS + Outpost, installed offline at first start
.github/workflows/os-image.yml # CI: builds the image (arm64) per release only (image/build-local.sh to test)
docs/                    # the documentation (Markdown chapters), shown by Info
assets/                  # the Outpost logos (sources); render.sh makes the app's and landing site's copies
data/                    # gitignored default home of every *_DIR
```

## Monorepo (npm workspaces + Turborepo)

- JS workspaces are named `@outpost/<name>` and depend on each other with
  `"*"` (e.g. `"@outpost/ui": "*"`). Install once at the root
  (`npm install`); never add a lockfile inside a workspace.
- Every workspace with code has `build` (output in `dist/`), `typecheck`
  and, where it makes sense, `dev` scripts. `turbo.json` orders them
  (`^build` first), so `npm run build`, `npm run typecheck` and
  `npx turbo run dev --filter=<workspace>` work from the root.
- A module or screen served by core (maps, knowledge, network, files, ...)
  is an `apps/<name>/` folder with only its `module.json` and README; npm
  and turbo ignore it (no `package.json`).
- `@outpost/core` depends on `@outpost/web` and `@outpost/tui`, so `turbo
  prune @outpost/core` and `turbo run build --filter=@outpost/core`
  include them; core's image serves the web app's `dist/` and carries the
  TUI's one-file bundle (`apps/tui/dist/tui.mjs`, esbuild), which
  `./manage.sh tui` runs next to core (HTTPS on loopback, trusting only
  `CORE_DATA_DIR/tls/ca.crt`; an account's login; a client outside the
  browser sets `configureApi` in `@outpost/api-client`). The web app's packages are
  all `devDependencies` (Vite bundles them), so core's runtime image doesn't
  install them.
- **Images build with the repo root as context** (`compose.yml`:
  `context: .`, `dockerfile: apps/<name>/Dockerfile`), so they can use
  `packages/*` directly. Node images start with a `prune` stage
  (`turbo prune <workspace> --docker`), `npm ci` on the pruned
  `out/json/`, then `turbo run build` on `out/full/`. Keep the root
  `.dockerignore` excluding every data directory, `node_modules` and `dist`.

Host-level utilities without a container (e.g. `host/hotspot-pi`, a systemd
networking fallback) are documented on their own terms. One rule applies to
them too: **every installer has an uninstaller** that reverses it, following
the "never silently delete user data" rules of `uninstall.sh`.

## How it fits together

```
browser ──> core :8080 (http:// and https:// on the same port)
            ├─ /                 apps/web (SPA; /maps, /library, ... are its routes)
            ├─ /outpost-ca.crt   this outpost's certificate authority (public)
            ├─ /api/<domain>/*   core's API, one Nest domain module per feature
            ├─ /api/docs         Swagger UI (/api/openapi.json)
            ├─ /socket.io        live updates, one namespace per domain
            ├─ /ui/              @outpost/ui
            └─ /svc/<module>/*   a module's raw files (maps: core itself;
                                 library: passed to kiwix-serve)
core ──spawn──> kiwix-serve :8082 (Library, 127.0.0.1, KNOWLEDGE_PORT)
core ──execFile──> pmtiles (map downloads) · kiwix-manage · iw (hotspot)
core ──HTTP──> the host's Ollama :11434 (Assistant, if set up)
```

- **core** (`apps/core`, NestJS) is the only service the LAN reaches, on
  `PORT` (8080), and the **only thing the browser talks to**. It serves:
  - `/`: the web app (`apps/web`), with an `index.html` fallback for its
    client-side routes (`src/platform/web/web.ts`),
  - `/api/<domain>/*`: its API. Each feature is a **domain module** in
    `src/domains/<name>/` (see "Core: domains"),
  - `/socket.io`: one Socket.IO server, one namespace per domain
    (`/system`, `/maps`, `/logs`, ...),
  - `/svc/<module path>/`: a module's raw files, for what is not JSON.
    Maps (tiles, fonts, sprites, `.pmtiles` range requests) is answered by
    its domain (`ModulesService.servedByCore`); the Library's kiwix
    articles go through a streaming passthrough to `kiwix-serve`
    (`src/platform/passthrough/passthrough.ts`, WebSockets and range
    requests included). **Read only** (GET/HEAD; anything else is 405) and
    without the browser's cookie or token: a module's process trusts
    whatever reaches it, so every change goes through core's API, where
    login, role and CSRF header are checked,
  - `/ui/`: the shared Outpost package.

  Everything under `/api/` and `/svc/` and every Socket.IO connection needs
  a login (see "Accounts and login").
- **Modules** (Maps, Library, Network) are optional features served by
  core (`"service": "core"`, `"optional": true` in the manifest; `inCore`
  in the registry): their logic is in core's domains, their data in their
  own `*_DIR`, mounted into core (paths and tools:
  `src/platform/storage/module-dirs.ts`: `MODULE_DIRS`, `MODULE_BINS`;
  never hard-code a container path). A native program a module needs runs
  as core's child process on `MODULES_BIND_ADDRESS` (127.0.0.1), never
  exposed on its own (the Library's `kiwix-serve`), or is called with
  `execFile`, never through a shell (`pmtiles`, `kiwix-manage`, `iw`);
  core's image carries them, checksum-pinned (`apps/core/Dockerfile`,
  stage `tools`). The browser only ever talks to one origin: no CORS, no
  ports in links.
- **Start/stop**: which installed modules run is chosen with START on a
  module's gate (`ModuleGate`) or `./manage.sh start|stop <module>`,
  and stored in `CORE_DATA_DIR/modules.json` (the modules switched
  *off*). A domain that runs a process for its module calls
  `ModulesService.attach(id, { state, start, stop })` (start must be
  idempotent: `attach()` and `reconcile()` may both call it) and
  supervises it (restart with backoff, a clean stop, its output in core's
  logger; `domains/library/infrastructure/process-supervisor.ts`). A
  module without a process is on while installed (not `controllable`).
  Core uses `restart: on-failure`: podman restarts a crash but not a stop
  (no `restart: always`, so `podman-restart.service` skips Outpost). **At
  boot** the systemd user unit `outpost.service` (`lib/autostart.sh`,
  enabled by `install.sh`, with lingering) runs `start.sh --boot`, which
  starts the existing core container. When core starts it brings every
  module into its desired state (`ModulesService.reconcile`). Core still
  talks to the user's `podman.socket` (libpod REST,
  `src/platform/modules/podman.service.ts`) for its own container's state
  and would start a module with a container of its own through it.
- **Installed vs running**: `MODULES` in `.env` (written by `install.sh`)
  says which modules are shown, get their data folder and run their
  hooks. Adding one means re-running `./install.sh`.
- **SSH** (Config screen, the TUI's Admin > System; `SshController` in
  domain system, `/api/system/ssh`, admins): core writes `on`/`off` to
  `CORE_DATA_DIR/ssh/ssh.request` (`SshStore`); root's `host/ssh`
  (`outpost-ssh.sh`, a path unit) applies it, removes the request and
  reports in `ssh.json`. The helper accepts only those two words, never
  follows a symlink and never installs a package. `ssh/` is local to the
  device (not in backups). `install.sh` queues the helper on a first run
  (`install_ssh` after the data folder, `lib/ssh.sh`, a `root_task`; `--ssh` also turns
  SSH on), `./manage.sh ssh setup|on|off|status`, the OS image installs it
  in `host_helpers` and turns SSH on at its first start (`enable_ssh`,
  `SSH=on` in `outpost.conf` by default); `uninstall.sh` leaves SSH and the
  helper alone.
- **Storage** (the question after the first admin is made,
  `StorageWelcome` in `AuthGate`; Config > Storage, `StorageCard`; Home's
  first step `storage`; `StorageController` in domain system,
  `/api/system/storage`, admins): where the data that grows lives (the
  `*_DIR`s of manifests with `"largeData": true`: maps, map assets, books,
  files). Core writes `scan`, `sd` or `use <UUID>` to
  `CORE_DATA_DIR/storage/storage.request` (`StorageStore`, which also keeps
  `chosen.json`); root's `host/storage` (`outpost-storage.sh`, a path unit,
  `KillMode=process`) checks the UUID is a USB drive plugged in now, mounts
  it with root's own copy of `host/usb-storage` (never the checkout's
  scripts as root), then runs `./install.sh --yes
  --large-data-dir=<mount>/outpost` (or `=none`) **as Outpost's account**;
  it reads the request and writes `storage.json` as that account too, so a
  symlink there can't make root touch another file. `install.sh`
  (`storage_configure`, `lib/storage.sh`) puts those `*_DIR`s under
  `OUTPOST_LARGE_DATA_DIR`, checks the free space (`enough_space`) and
  stops core before the first copy (`storage_stop_core`); start.sh starts
  it again. Core's own data (accounts, keys) and Network's never move
  there. `install.sh` writes a marker (`.outpost-drive`) into each large
  folder on the drive (`drive_markers`) and refuses to run while one is
  missing (`drive_present`). Core checks the markers before any module
  starts (`platform/storage/drive.ts`, `driveMissingAtStart()` in
  `main.ts`): with the drive missing, `largeData` modules count as not
  installed (`ModulesService.installedModule`), `DriveService` (domain
  system) watches for it and restarts core once it is back, and
  `GET /api/system/drive` (`ANY_ACCOUNT`) lets the web app's `DriveGate`
  (inside `AuthGate`) block every screen meanwhile. Container mode:
  `start.sh` still refuses to start without the folders. `storage/` is
  local to the device (not in backups). `install.sh`
  queues the helper on a first run without a question (`install_drive`,
  `lib/drive.sh`, a `root_task`),
  `./manage.sh storage setup|status`, the OS image installs it in
  `host_helpers`; `uninstall.sh` leaves it alone
  (`host/storage/uninstall-storage.sh`).

## Core: domains

Core is a **domain-driven** NestJS app. `src/platform/` is the shared kernel
(module registry and start/stop `ModulesService`, `PodmanService`,
`RuntimeService`, `UpstreamService`, passthrough, OpenAPI, web serving,
multicast DNS in `platform/mdns/`); it
has no feature logic. Every feature is one folder:

```
apps/core/src/domains/<name>/
  <name>.module.ts      # Nest module, imported in src/app.module.ts
  api/                  # <name>.controller.ts: routes under /api/<name>/
  application/          # use cases with logic (may combine domains)
  infrastructure/       # stores (JsonFile), files, parsers, clients of a process or the host
  domain/               # <name>.dto.ts: the domain's model = the API contract
  <name>.events.ts      # Socket.IO namespace /<name> (optional)
```

- **A module's domain** answers 404 while the module isn't installed
  (`ModulesService.isInstalled(id)`; Maps: `maps-installed.guard.ts`),
  like the screens expect.
- **Talking to a module's process** (kiwix-serve):
  `UpstreamService.client('<module id>')` gives an `UpstreamClient` (base
  URL from the manifest). It maps failures to the errors the web app
  expects: not installed 404, not running 503 (with `Retry-After`),
  upstream 4xx/5xx with the upstream message. Anything with logic goes in
  `application/`.
- **The contract**: request and response types are **classes** in
  `*.dto.ts` files; the `@nestjs/swagger` CLI plugin (`nest-cli.json`) turns
  them, the controllers' return types and their doc comments into the OpenAPI
  document. No interfaces for API types (the plugin can't see them). Request
  DTOs need `class-validator` decorators (`ValidationPipe` whitelists).
- **Operation ids** are `<controller without "Controller"><Method>`
  (`MapsController.regions` -> `mapsRegions` -> `useMapsRegions()`), so name
  controller methods for the client.
- **Live updates**: a `*.events.ts` gateway with
  `@WebSocketGateway(socketOptions('/<name>'))`; register the payload classes
  with `registerEventModels(...)` and add the events to
  `packages/api-client/src/events.ts`.
- **The client**: `npm run api:gen` (root) builds core, writes
  `packages/api-client/openapi.json` (Nest preview mode, no containers
  needed) and runs orval: `src/generated/<tag>/` gets fetch functions, query
  keys and TanStack Query hooks, `src/generated/model/` every DTO. The
  generated files are checked in; regenerate after every API change.

### Accounts and login

The whole app needs a login; each account is an `admin` or a `user`. User
guide: `docs/03-modules/14-users.md`.

- **Kernel** `src/platform/auth/`: `UsersStore` (`CORE_DATA_DIR/users.json`,
  scrypt hashes in `password.ts`), `SessionsStore` (`sessions.json`, only
  the SHA-256 of each token; 30 days; per login also the device summary
  from the User-Agent, the last address and last use, written at most
  every 5 minutes; admins list and end them by a `ref` derived from the
  hash, `/api/users/:id/sessions`), `AuthService.resolve()` (session
  cookie `outpost_session` over HTTP, `__Secure-outpost_session` (Secure)
  over HTTPS, both httpOnly and SameSite=Strict, or the bearer token;
  `sessionTokens()` reads them, the HTTPS one first. Two names because a
  browser never lets an http:// page replace a Secure cookie), `authMiddleware` (401 for `/api/` and `/svc/` without a session;
  a `/svc/` page load redirects to `/`), `AuthIoAdapter` (Socket.IO),
  `@CurrentUser()` param decorator. The three files (with `cli.token`) are
  mode 600 (`JsonFile` takes `{ mode }`).
- **Domain** `src/domains/users/`: `AuthController` (`/api/auth`: state,
  setup, login, logout, password) and `UsersController` (`/api/users`,
  admins only; `/api/users/activity` is the activity log).
- **Activity log** `src/platform/activity/`: `ActivityStore`
  (`CORE_DATA_DIR/activity.json`, mode 600, at most 5000 entries and 180
  days, written within 30 s). A handler that logs in or out, changes an
  account, deletes or replaces shared data or does an admin action calls
  `activity.record(req, '<area>.<what>', target)` after it succeeded
  (`@Req() req`: who and from where come from the request). The target
  is what a person recognises (a title, a path, a name), looked up before
  a delete. A new action also gets its sentence in
  `apps/web/src/features/users/Activity.tsx`.
- **Journal** `src/platform/journal/`: `JournalStore`
  (`CORE_DATA_DIR/journal.json`, at most 3000 entries and 90 days, written
  within 15 s): what happened to shared content, for every account (Home's
  log), without addresses or logins. A handler that creates, changes or
  deletes a post, mission, note, supply or place calls
  `journal.record(req, { kind, title, detail, ref, link, tone })` after it
  succeeded; sync records what it received (`sync.received`). The same
  `kind` and `ref` by the same person within 10 minutes counts up one entry.
  A new kind goes into `LOG_KINDS` (`dashboard.dto.ts`) and gets its
  sentence and icon in `apps/web/src/features/home/LogPanel.tsx`.
- **Security rules** (each one closed a real hole once):
  - the rules in `auth.middleware.ts` compare `rulePath()` (lower case,
    slashes collapsed), and routing is case-sensitive (`main.ts`): never
    match a raw `req.path` against a prefix;
  - a module's process (kiwix-serve) is never reachable from the browser
    except through core: the passthrough is read only (see above);
  - a native tool runs with `execFile`/`spawn` and an argument list, never
    through a shell, with a timeout; its input is checked first (MACs,
    interface names, file names);
  - what only the Pi's own scripts may do (the network module's text
    reports for `./manage.sh network`) checks `SessionUser.local` and
    refuses every browser session, admins included, and stays out of the
    OpenAPI document (`@ApiExcludeEndpoint()`; `GET /api/network/cli/*`).
    The hotspot switch (`POST /api/network/hotspot`: start, stop, on which
    interface; the Network screen's Hotspot card and `./manage.sh network
    hotspot`) and the Wi-Fi
    settings (`/api/network/wifi-setup`: hotspot or a Wi-Fi network, the
    interfaces, the country, the hotspot's password) are an admin's, like the whole Network module
    (`"admin": true`): core only writes the request, root's
    `outpost-network-hotspot.sh` checks every value again and puts the
    previous settings back when the Wi-Fi can't be joined. Both are kept
    at every boot (`HOTSPOT_MODE` in `/etc/hotspot-fallback.env`:
    `always`, `fallback` or `off`); the helper refuses to stop the hotspot
    while it is the Pi's only connection, and `off` still opens it at boot
    when the Pi has no other one, so the Pi can't be locked out. They are not
    part of the first setup (Home's first steps have no Wi-Fi step): while
    the hotspot is open, Home's attention list shows admins
    `network.hotspotOpen` (amber, linking to `/network`). The image's
    hotspot starts open (`HOTSPOT_OPEN=yes` in `/etc/hotspot-fallback.env`,
    with the Network module and no `HOTSPOT_PASSWORD` in `outpost.conf`),
    so it is set up without a screen; while it is open (`hotspotOpen`) core
    and the helper refuse a choice without a hotspot password;
  - a check followed by an `await` and then a write must check again after
    the `await` (`UsersStore.create`: the first-run setup and duplicate
    names), and a rate limit counts an attempt when it starts;
  - every answer gets `X-Frame-Options: SAMEORIGIN`, `nosniff` and
    `Referrer-Policy: same-origin`; the auth API `no-store`;
  - sync between outposts is HTTPS only (TLS 1.3): `PeerClient` trusts the
    peer's own CA alone (`StoredPeer.ca`; `PeersStore` sets the pins of
    `platform/tls/pinned-fetch.ts` at every save, by peer id and origin,
    one undici `Agent` per CA, closed when unused; no host name check), fetched over
    plain HTTP from `peer/tls` with an HMAC of the pairing secret over a
    fresh challenge and the CA's fingerprint (`caProof`), and again once
    when a certificate check fails. `PeerGuard.verify`/`verifyBlob` refuse
    plain HTTP from another device (426), `peer/tls` excepted; a peer's
    signed blob links are `https://` and downloaded with `outpostFetch`
    (the pinned agent for a paired origin, the system's CAs otherwise);
  - `/api/sync/peer/*` (other outposts, domain sync) has no session:
    `authMiddleware` lets it through (`isPeerPath`, plain spelling only) and
    every route there must check the caller itself (`PeerGuard`: signed
    request, signed link, or loopback plus token). A peer is never a
    `SessionUser` and only gets what this device's profile for it marks
    "send" (`SenderService`). `/api/sync/pair` is public and braked;
  - what discovery hears (multicast DNS, `DiscoveryService`) is a hint,
    never proof: a paired device's stored address changes only after it
    answered `peer/proof` there (HMAC over a challenge and the address it
    answered on), and `peer/proof` never notes the caller's address. Parse
    packets from the network with bounds on every length, count and table
    (`platform/mdns/dns-packet.ts`, `Browser`).
- **New endpoints are protected by default.** Only add to the public list
  in `auth.middleware.ts` what the login screen needs. A module marked
  `"admin": true` is admin only as a whole (see the manifest).
- **Ownership.** Records people create (board posts, notes, missions)
  store `createdBy: { id, name }` from the session (never a typed name;
  it does not travel with sync). Anyone may read them, and editing content
  stays as open as the feature intends (notes and missions are edited
  together, board posts are not). But **deleting, replacing, and switching
  sharing with other outposts are for the creator or an admin**; a record
  without `createdBy` (from another outpost, or from before accounts) is an
  admin's. The check lives in the store (`owns(record, user)`), the view
  tells the web app (`canEdit`/`canDelete`/`canShare`) so it disables what
  core would refuse. A delete that takes other records along (a note's
  subtree) needs the right to delete each of them. Shared data without an
  owner (files, map regions, library books) is deleted or replaced by
  admins only.
- **The data of the modules** (map regions, library books, translation
  languages: what a module downloads to work offline) is chosen,
  downloaded, updated and deleted by admins only, on the Setup screen
  (`/setup`, `apps/web/src/features/setup/`, one page per module). Its
  changing routes are `@AdminOnly()` (`platform/http/data-admin-only.spec.ts`
  lists them); reading it and a download's progress stay open to every
  account. The module's own screen shows the data without anything that
  changes it: an empty state says an admin adds it in Setup, with a link
  for admins. A new module that downloads data gets a Setup page and a card
  on the overview (`SetupScreen.tsx`).
- **Checks on by default** (`platform/http/security.guard.ts`, a global
  guard): every state-changing call (not GET/HEAD/OPTIONS) needs the
  `X-Pi-Monitor: 1` header (CSRF), unless its controller is marked
  `@NoCsrf()` (only the peer routes of domain sync, which verify their
  caller themselves); `@AdminOnly()` on a handler or controller makes it
  admins only, reads included. Prefer `@AdminOnly()` for a new admin-only
  route. The login rule itself is one function, `access()` in
  `auth.middleware.ts`, used by the HTTP middleware, the passthrough's
  WebSocket upgrades and Socket.IO (`AuthIoAdapter`, every namespace, `/`
  included). `/api/docs` and `/api/openapi.json` are admins only.
- **Guards** in `platform/http/control-guard.ts`, for checks that depend on
  the request (a field that deletes, e.g. `force`): `assertCsrf(piMonitor)`,
  `assertControl(piMonitor, user)` (CSRF + admin, for control actions:
  module start/stop, devices and the hotspot, deleting shared data,
  pinning posts, accounts), `assertAdmin(user)` (admin-only reads). Such a
  method takes `@Headers('x-pi-monitor') piMonitor` and `@CurrentUser()
  user: SessionUser | undefined`; a user gets 403 "Only an admin can do
  this." Existing handlers still call them as well (harmless, the guard
  ran first).
- **Content-Security-Policy**: the web app's (`platform/web/web.ts`,
  `webCsp`): scripts from core only, the inline theme boot by its hash
  (computed from the built `index.html` at start), no plugins, no framing
  by other sites. Never add inline scripts or `eval`; an inline script in
  `index.html` is hashed automatically. The passthrough (`svcCsp`) gives a
  module's documents `sandbox` (an opaque origin), except kiwix: its
  viewer runs on core's origin, so every document there but kiwix's own
  pages (`KIWIX_PAGES`) runs without scripts (`KNOWLEDGE_BOOK_SCRIPTS=true`
  allows them). The passthrough drops a module's `Set-Cookie` and sets
  `X-Forwarded-For` itself.
- **HTTPS** (`platform/tls/`): `polyglotServer` serves HTTP and HTTPS on
  `PORT` (the first byte of a connection tells them apart; both reach the
  one Node HTTP server, so routes, Socket.IO and upgrades need nothing of
  their own; `req.secure` says which). `TlsService` keeps a certificate
  authority per outpost in `CORE_DATA_DIR/tls/` (ECDSA P-256, name
  constraints: private IPv4 ranges, `.local`, `localhost`,
  `TLS_HOSTNAMES`; never widen them, a phone that trusts it must not be
  exposed for real websites) and a server certificate for the host's
  names and addresses, swapped in without a restart. **HTTPS only**
  (`platform/tls/https-only.ts`, `plainVerdict`; `TLS_ONLY=false` turns it
  off): over plain HTTP from another device a page load is redirected to
  `https://` and `/api/`, `/svc/` and Socket.IO are refused (403), except
  `PLAIN_API` (the captive portal's welcome page and its two calls, the CA
  download, `/api/sync/pair`, `/api/sync/peer/*`). Loopback (the scripts'
  `core_api`, Vite's proxy) stays on `http://`. A new route that a phone
  must reach before it trusts the certificate goes into `PLAIN_API`;
  nothing else does. The plain session cookie (`outpost_session`) counts
  only from loopback then (`AuthService.plainCookie`); from another device
  `httpsOnly` ends its session and clears it, over HTTPS too. Features that need a secure context (geolocation, clipboard,
  service workers) check `window.isSecureContext` and point to Connect.
- **Scripts**: core writes a random local admin token to
  `CORE_DATA_DIR/cli.token` at start and accepts it only from a loopback
  peer (`isLocalPeer`); `core_api` (`lib/modules.sh`) sends it as
  `Authorization: Bearer`, the whole request as a curl config on stdin (no
  secret in `ps`), on macOS through `podman machine ssh` so it is local.
- **First run**: while no account exists, `POST /api/auth/setup` creates
  the admin, without a code (an outpost is set up without a screen, from a
  phone on the OS image's hotspot), so whoever comes first is admin;
  `start.sh` prints a reminder (`needs_admin`).
- **Web**: `apps/web/src/app/auth.tsx`: `AuthGate` (wraps the frame in
  `routes/__root.tsx`, shows the first-run setup or the login),
  `useMe()` (`{ user, isAdmin }`, to disable admin-only actions),
  `AccountButton` (in every header). `main.tsx` refetches the auth state
  on any 401.

### Adding a feature (endpoint -> screen)

1. In `apps/core/src/domains/<name>/`: the DTO classes, the client call, the
   controller method (and an application service if there is logic). A new
   domain: also its `<name>.module.ts` in `src/app.module.ts`. An
   admin-only action calls `assertControl` (see "Accounts and login").
2. `npm run api:gen`.
3. In `apps/web`: use the generated hook (`useXxx()` from
   `@outpost/api-client`) in `src/features/<name>/`, and a route in
   `src/routes/` if it is a new screen.

**Syncable data.** Data people create on one outpost and may share with
another (board posts, notes, missions, places on the map) carries sync fields: a `uid`, its `origin`
instance, the HLC of its last change (`InstanceService.now()`,
`platform/instance/hlc.ts`) and a local `seq`; deleting leaves a
tombstone (`platform/sync/record-merge.ts`). The store offers
`changes(since)` and `applyRemote()`, and domain sync's `SenderService`
and `RunService` get a case for it. Tests: `npm test` in `apps/core`
(`node:test`, `*.spec.ts`, excluded from the build);
`domains/sync/sync-tls.spec.ts` starts two real cores (`dist-test/main.js`)
and syncs between them: extend it for a new kind of synced data.

A feature may combine domains: import the other domain's Nest module and
inject its exported client or service. A screen may also use another
domain's hooks and namespaces (e.g. a Maps layer drawn from another domain's
`useXxx()` hook and its Socket.IO namespace). Never call a module's process (kiwix-serve) from the browser except through `/svc/`.

## Adding a module

A module (an optional feature chosen in `install.sh`) is served by core,
like Maps, Library and Network: its logic is a domain of core, its data a
`*_DIR` of its own mounted into core, a native tool it needs is in core's
image. No container, no port, no image of its own: installs stay fast and
small.

1. `apps/<name>/module.json` (and an `apps/<name>/README.md`; nothing
   else there), **one key per line** (the shell scripts read it with
   `sed`, arrays on one line). `<name>` is the module's id in `MODULES`:

   ```json
   {
     "id": "<name>",
     "num": 6,
     "label": "Radio",
     "icon": "signal",
     "description": "One line for the home page tile.",
     "service": "core",
     "path": "/radio/",
     "dirs": ["RADIO_DATA_DIR"],
     "optional": true,
     "requires": [],
     "dependsOn": []
   }
   ```

   - `service`: `"core"`. `optional: true` makes it a module chosen in
     `install.sh`; `false` a screen that is always there (System, Board,
     Files, ...: their data in `CORE_DATA_DIR`, or a `*_DIR` of their own
     like Files' `FILES_DATA_DIR`).
   - `path`: the module's route in the web app (`/radio/`); its raw files
     are under `/svc` + path (`/svc/radio/`), answered by its domain
     (`ModulesService.servedByCore`) or, with `portEnv`/`port` (and
     `stripPrefix`, `health`), passed through to a process core runs for
     it on loopback (the Library: `kiwix-serve`, `stripPrefix: false` for
     its `--urlRootLocation=/svc/library`).
   - `admin`: optional, `true` makes the screen admins only and puts it in
     the admin bar (`AdminBar` in `apps/web/src/app/Nav.tsx`, shown to
     admins only) instead of the module nav (System, Logs,
     Settings, Config, Diagnostics, Users, Setup): hidden from users' nav and tiles
     (`adminOnly` in `/api/modules`), its route wrapped in `<AdminOnly>`
     (`apps/web/src/app/AdminOnly.tsx`), and core refuses `/api/<id>/...`
     and the Socket.IO namespace `/<id>` to non-admins (`authMiddleware`,
     `AuthIoAdapter`). Exceptions for every account go in `ANY_ACCOUNT` in
     `auth.middleware.ts` (`/api/system/vitals`, the status strip; `/api/system/drive`, the missing-drive screen).
   - `switchable`: optional, only with `"optional": false`; `true` makes
     the screen a **feature** an admin may turn off and on (the Config
     screen, `/config`: Board, Supplies, Chat, Missions, Notes, Files), through the
     same `/api/modules/:id/start|stop` and `modules.json` as a module.
     Turned off it is hidden for everyone (the web app's `isAvailable()`),
     core refuses `/api/<id>/...` (404, `platform/modules/feature-gate.ts`)
     and the namespace `/<id>` (`AuthIoAdapter`; open connections are
     closed), and `ModulesService.isInstalled(id)` is false; the data is
     kept. So whatever reads another feature's data asks first: in core
     `modules.isInstalled('<id>')` (Home, search, the Assistant's tools and
     situation), in the web app `useFeatureOn('<id>')` (a hook's `enabled`,
     a button or a section left out).
   - `nav`: `"apps"` (top of the nav) or `"system"` (the bottom group);
     default: optional modules are apps, core screens system. Board is a
     core screen with `"nav": "apps"`; Network an optional module with
     `"nav": "system"`. A screen with `"admin": true` is in the admin bar
     whatever its `nav`.
   - `port`: the default internal port of its process, the same as in
     `.env.example`. Core uses it when `portEnv` is not in `.env`
     (`install.sh` writes `.env` once, so an older install lacks the
     variables of modules added later).
   - `requires`: env vars that must be non-empty before it may start (e.g.
     `RADIO_DEVICE`, set by its configure hook). While one is empty the
     module counts as not configured; a screen core serves always counts
     as not installed then, hidden from nav and home, its API 404 (the
     Assistant without `ASSISTANT_OLLAMA_URL`). `dependsOn`: installed
     modules started with it.
   - `dirs`: its `*_DIR` vars (checked by `start.sh`, set by
     `storage_configure`).
   - `largeData`: optional, `true` when its `dirs` grow (downloads,
     uploads: Maps, Library, Files): they go to the drive an admin chose
     (`OUTPOST_LARGE_DATA_DIR`, see "Storage") instead of the data folder.
   - core picks up the manifest at the next build (its Dockerfile copies
     every `apps/*/module.json` into the image; in development it reads them
     from the checkout): home tile, nav entry, start/stop, the upstream URL
     and the `/svc/` path come from it.
2. Its folders in core's compose service: a volume
   `${RADIO_DATA_DIR:-./data/radio}:/app/radio` and the variable
   `RADIO_PATH: /app/radio`, a `MODULE_DIRS` entry in
   `src/platform/storage/module-dirs.ts` (`RADIO_PATH`, else `RADIO_DATA_DIR`
   for development), and the pair in `core_mounted_dirs`
   (`lib/modules.sh`), so the folder exists when the module isn't
   installed (compose can't mount conditionally).
3. A native tool it needs: in the `tools` stage of `apps/core/Dockerfile`
   (pinned version and checksum, per architecture) or from Debian in the
   runtime stage, with a `MODULE_BINS` entry. Called with `execFile`
   (never a shell); a long-running one supervised by its domain and
   attached with `ModulesService.attach()` (see "How it fits together").
   A device: `devices:` on core's service from an `.env` variable, like
   `VCIO_DEVICE`.
4. Its settings in `.env.example`, prefixed with the module name
   (`RADIO_DATA_DIR`, `RADIO_PORT` if it has a process, ...).
5. Optional `lib/modules/<name>.sh` with hooks (dashes in the name become
   underscores, e.g. `field_radio_configure`):
   - `<name>_configure`: install.sh, every run while installed: prompts
     that are really needed, device checks; what needs root is queued with
     `root_task` (Network: its host helpers), never `sudo` on the spot. Not the data folders: `storage_configure` (`lib/storage.sh`)
     sets every `*_DIR` listed in `dirs`, before the hooks run. Ask
     anything optional only with `INSTALL_ADVANCED=true` (`--advanced`).
   - `<name>_post_start`: install.sh, last of all, after start.sh: what
     may cut the connection (Network switches the hotspot here).
   - `<name>_manage` / `<name>_usage`: `./manage.sh <name> <cmd>`, through
     core's API (`core_api`, the local token; never `podman exec`); return
     2 for "unknown command" (prints the usage).
6. Its domain in core (`apps/core/src/domains/<name>/`, see "Core:
   domains"; 404 while not installed) and its screen in the web app
   (`apps/web/src/routes/<path>.tsx` + `src/features/<name>/`, see "Web
   UI").
7. A row in the root `README.md` module table and its README, plus its
   user page in `docs/03-modules/` and a row in the module table of
   `docs/01-overview/README.md`.
8. Its `*_DIR` vars in `uninstall.sh`'s config block.

**With a container of its own** (only when a module can't live in core,
e.g. it needs a runtime core's image can't carry): `apps/<name>/Dockerfile`
and its code, `"service": "<name>"` (the compose service; the container is
`outpost-<name>`), a service block in `compose.yml` (see "Compose rules")
binding `MODULES_BIND_ADDRESS` on its `portEnv`, a `health` path, the
service in both matrices of `.github/workflows/images.yml` and in
`uninstall.sh`'s image pattern, and optionally a `<name>_post_build` hook
(install.sh, once the images are there). The scripts create and start it
(`container_modules`), core starts and stops it through `podman.socket`
and passes `/svc/<path>` through to it.

**Limits on what grows.** Every store and every input from outside has an
upper bound, so a full disk, a hostile peer or a script can't take the Pi
down: a count per store (`MAX_NOTES`, ...), a total size for a store saved
as one JSON file (`ByteBudget`, `platform/storage/byte-budget.ts`; notes
and missions), tombstones through `pruneTombstones` and remote deletion
times through `remoteDeletedAt` (`platform/sync/record-merge.ts`), answers
from peers through `PeerClient` (byte limit, idle timeout) and pages
through `checkPage` (`sources.ts`). `applyRemote` looks records up in a
`Map`, never with `find` per item. `JsonFile` fsyncs each save; a broken
file is moved aside as `<name>.broken-<time>`, and a file that must never
start over (accounts, instance id, peers) is `{ critical: true }`: core
stops instead.

## Scripts

Every script: `#!/usr/bin/env bash`, `set -euo pipefail`, and starts with:

```bash
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"
ROOT_DIR="$SCRIPT_DIR"
```

then sources `lib/common.sh` (and what else it needs).

- **`get.sh`**: `curl -fsSL .../get.sh | bash` (arguments go to
  install.sh). Refuses root, installs git (apt/dnf/brew), clones to
  `~/outpost` (`OUTPOST_HOME`) or reuses that clone (a new clone is reset
  to the newest release tag, releases only), `exec`s `install.sh`
  with `/dev/tty` as stdin. All in `main()`, so a cut-off download runs
  nothing.
- **`install.sh`** `[--advanced] [--yes] [--build] [--no-cache] [--plain]
  [--verbose] [--ssh]`: idempotent, five steps, **as few questions as possible**.
  1. System check: offers to install podman and a compose backend
  (`ensure_podman`: apt/dnf, Homebrew on macOS plus the Podman machine);
  creates `.env` from `.env.example`; adopts old `apps/*` installs
  (`migrate_old_apps`); detects the vcio device, Podman's storage root and
  socket (enables `podman.socket`); a first run checks before any question
  what would fail later (`install_preflight`: 64-bit, about 2 GB free,
  `ghcr.io` reachable). 2. Storage: on a first run (or `--advanced`, never
  with `--yes`, `--large-data-dir`, on the OS image or with the data on a
  drive already), and only while a usable USB drive is plugged in, whether
  maps, books and files go on one; the one chosen (`install_choose_drive`, `drive_list` in
  `lib/drive.sh`: USB only, never the system's disk) is mounted with sudo
  by `host/usb-storage/install-usb-storage.sh` (fstab by UUID + udev rule)
  and becomes `INSTALL_LARGE_DATA_DIR` (`<mount point>/outpost`). 3. Which
  modules to install (checkboxes, current choice as default), then which
  features are on (`install_choose_features`, the `"switchable": true`
  screens, all on by default; first run and `--advanced` only; written to
  `modules.json` by `install_apply_features` after the data folder is set,
  through core's API while it runs). 4. One data folder
  (`OUTPOST_DATA_DIR`, the default without a question on a first run;
  `storage_configure` puts every `*_DIR` in it under its default name and
  moves existing data), then each module's configure hook, SSH, then
  `install_root_tasks`. 5. A summary, `get_images`, post-build hooks, `ensure_linger`,
  `autostart_enable`, `exec start.sh`. `--advanced` adds the port,
  `BIND_ADDRESS`, a folder per `*_DIR` and a confirmation before
  installing; the defaults (8080, every device) are otherwise used without
  asking. **Root work is batched**: a step that needs root never runs
  `sudo` on the spot but queues a function with `root_task FUNCTION LABEL
  LATER` (`lib/install.sh`; it reads its inputs when it runs: `.env` or a
  global set when queued); `install_root_tasks` at the end of step 4 lists
  them, confirms once and runs them after `sudo_begin` (`lib/common.sh`:
  asks for the password once and keeps sudo's timestamp fresh until the
  script ends; Podman's install and a drive's mount, which can't wait, call
  it first). Declined, it prints each LATER command. With `--yes` only what
  was asked for explicitly is queued (`--ssh`, lingering), run without a
  question. Accounts are not asked: the first visit to the web app creates
  the admin (`start.sh` prints a reminder while none exists).
- **Images** (`lib/images.sh`): compose names them
  `$OUTPOST_REGISTRY/outpost-<service>:$OUTPOST_TAG`, the tag being
  `sha-<commit>` of the checkout (`images_init` in `lib/common.sh`, run by
  `compose`), `sha-<commit>-local` with local changes. CI
  (`.github/workflows/images.yml`) publishes amd64 + arm64 images of every
  commit on main and every tag, each multi-arch image signed with cosign
  (keyless). `get_images` pulls each one (`podman pull`:
  podman-compose skips services with a `build:`) and builds only what is
  missing, or everything with `--build`/`OUTPOST_BUILD=true`/local changes.
  With cosign on the host (`OUTPOST_VERIFY_IMAGES=auto`) it verifies the
  signature first and pulls the signed digest (`pull_image`); a failed
  check builds the image instead.
  `start.sh` then removes images of other versions (`remove_old_images`).
- **`start.sh`** `[--build] [--no-cache] [--boot]`: requires `.env`
  (`log_error "Run ./install.sh first."`, never prompts). Checks every
  `*_DIR` exists (`active_dir_vars`; with `--boot` it waits up to 2 min for
  a drive to mount; `ensure_core_dirs` creates the folders core mounts
  for modules that aren't installed), `get_images` (core and the
  installed modules with a container: `container_modules`),
  `compose up -d --no-start --force-recreate <those modules>`, removes
  containers of modules no longer installed and the containers and images
  of retired modules and of modules core now serves (`retired_modules`,
  `has_container` in `lib/modules.sh`: files, maps, knowledge, network,
  ...), then `compose up -d --force-recreate core` (core starts the
  modules). `--force-recreate` is required: podman-compose
  only replaces a container when the compose config changed, not the image.
  On macOS it starts the Podman machine if needed and forwards `PORT` from
  the Mac into it (`macos_expose_port`). Waits until core answers, then
  prints the local + LAN URL. Output of the steps goes to `start.log` (or
  `install.log` when run by install.sh).
  `--boot` (outpost.service) only `podman start`s the existing core
  container; without one it does a full start.
- **Process mode** (`OUTPOST_RUNTIME=processes`, `./install.sh
  --processes`; `lib/runtime.sh`, `lib/run-core.sh`): no Podman. Node and
  the modules' tools come from `tools.lock` (version and SHA-256 per
  platform, the same file core's image build reads; never sourced) into
  `.runtime/` (gitignored), the checkout is built there (`npm ci`, turbo;
  skipped while `.runtime/build.stamp` matches the commit and local
  changes) or, for a clean checkout of a release tag cloned from GitHub,
  the release's ready-made build is used (`outpost-runtime-<version>.tar.xz`:
  `scripts/runtime-bundle.sh`, job `runtime-bundle` of `images.yml`, cosign
  signed; `runtime_fetch_prebuilt` checks its SHA-256, the signature per
  `OUTPOST_VERIFY_IMAGES`, the commit in its `.outpost-runtime` and that it
  holds only `node_modules`, `apps/*/dist`, `packages/*/dist` with no link
  out; any doubt builds here, as does `OUTPOST_BUILD=true`). Its packages
  are JavaScript only (the script refuses a native module), and `lib/run-core.sh` runs `apps/core/dist/main.js` with
  `.env` exported (`load_env export`), every `*_DIR` absolute, and the
  variables compose would set (`DATA_DIR`, `FILES_DIR`, `OUTPOST_DIR`,
  `HOST_ROOT=/`). The systemd user unit `outpost.service` runs it
  (`Restart=on-failure`, `KillMode=mixed`; `ProtectSystem=strict`,
  `ProtectHome=read-only`, `PrivateTmp` and `ReadWritePaths=` of the data
  folders when `systemd-run` shows the user manager can sandbox);
  without a systemd user manager `start.sh` runs it with `nohup` and a pid
  file. `start.sh`, `stop.sh`, `manage.sh` (status, logs) and `install.sh`
  branch on `is_process_mode`; switching to it stops (never removes) this
  checkout's core container, switching back stops the process. Every
  script that sources `lib/autostart.sh` sources `lib/runtime.sh` too.
- **Install package** (Backup screen, `domains/system/application/package.service.ts`,
  `/api/system/package`, admins): a ZIP (`platform/storage/zip-writer.ts`,
  ZIP64, modes and symlinks kept) in `CORE_DATA_DIR/package/` of the files
  git tracks (read from `.git/index`, `infrastructure/git-index.ts`: no git
  binary), `.git` (credentials removed from its config), and per runtime the
  core image (libpod `images/{name}/get`) or `.runtime`, `node_modules` and
  every `dist`, plus the map fonts (`offline/maps-assets/`) and
  `.outpost-package` (KEY=VALUE: version, runtime, `OUTPOST_TAG`,
  `BUILD_STAMP`). Never `.env`, data folders or logs (tested). On the new
  device the scripts read it: `load_package_image` (`lib/images.sh`, before
  any pull or build), `package_value` for the tag and the build stamp when
  git is missing (`lib/common.sh`, `lib/runtime.sh`), the runtime default
  (`install_choose_runtime`), `maps_configure` copies the fonts. What it
  adds to a checkout is gitignored and dockerignored.
- **Backup and restore** (Backup screen, `./manage.sh backup|restore`;
  `domains/system/application/backup.ts`, `backup.service.ts`): a zip of
  `CORE_DATA_DIR` (`core/`, minus `cli.token`, `package/`,
  `backup/`, `restore/`, `before-restore-*`, tmp/broken files), the Files
  folder with `files` (`files/`), `.env` as `outpost.env` (never
  restored) and `.outpost-backup` (`FORMAT`, version, date). A restore is
  staged as `CORE_DATA_DIR/restore/pending.zip` (upload checked by
  `inspectBackup`, or put there by the script) and applied by
  `applyPendingRestore` in `main.ts` **before the app is created**, so no
  store holds its file: the old data is renamed to
  `before-restore-<time>/` and moved back on failure; the outcome goes to
  `restore/result.json`. Core restarts itself only when Podman or systemd
  will start it again (`platform/runtime/restart.ts`, exit 75). A new file
  in `CORE_DATA_DIR` is in backups automatically; one that is local to the
  device goes into `coreLocal()`. Zips are read by
  `platform/storage/zip-reader.ts` (checks CRCs; `safeEntryPath` for names).
- **`stop.sh`**: stops the running `outpost-*` containers, core first (so
  it can't start a module meanwhile), with plain `podman stop`: nothing is
  removed and `modules.json` is untouched, so `./start.sh` restores the
  same state. Needs no `.env`; on macOS a stopped machine means stopped.
- **`update.sh`** `[--check] [--yes] [--clean] [--rebuild]`: installs the
  newest **release**, never the head of `main`. Requires `.env` and a git
  clone on a branch with an upstream and no local changes to tracked files;
  fetches with tags, takes the highest `v<version>` tag without a
  pre-release suffix (`latest_release` in `lib/update.sh`), shows the
  incoming commits and touched modules, asks (default yes), checks the
  tag's signature against `.github/release-signers` of the installed
  version (`verify_release`; warns while it lists no key), then
  `git merge --ff-only <tag commit>` (a checkout already past the newest
  release is left alone), then re-runs
  the **new** `update.sh` (`--apply <old commit>`) so a changed update
  procedure applies to the same run. That half lists settings new in
  `.env.example` and `exec`s the new `install.sh --yes` (`--no-cache` with
  `--clean`), which keeps every answer, places new `*_DIR`s in the data
  folder and gets the new images. Never discards local commits or changes; prints the
  `git reset --hard <old> && ./start.sh` way back.
- **Updates from the web app** (Version card, Home's banner, the TUI;
  `POST /api/system/update/install`, `assertControl`, only while a newer
  release is known): core writes `install` to
  `CORE_DATA_DIR/update-run/request` (`UpdateRunStore`); the systemd user
  path unit `outpost-update.path` (`lib/app-update.sh`, set up by
  `install.sh` with the start at boot) runs `lib/run-update.sh` as the
  user: `./update.sh --yes` with no terminal, its state in `run.json`,
  its output in `run.log` (600). The unit has `KillMode=process` (the
  containers it recreates must outlive it); the runner is all in `main()`
  (the update replaces the file). Core restarts on the way and follows
  the run again at start (`UpdateService.watchInstall`, socket event
  `update`). Process mode without a systemd user manager (`nohup`, macOS):
  no units; `lib/run-core.sh` sets `OUTPOST_UPDATE_SPAWN=true` and core
  `spawn`s `lib/run-update.sh` itself, detached (its own session, so
  `runtime_stop` killing core's pid leaves it), with only the account's
  basic variables. Nothing runs as root; `CORE_UPDATE_INSTALL=false` turns it
  off; `update-run/` is local to the device (not in backups).
- **`manage.sh`**: `status`, `start|stop <module>` (through core's API, so
  the module gates and `modules.json` stay right), `logs [module]`, `autostart
  on|off|status`, `ssh on|off|status`, `users` (accounts and roles), `users reset-password
  NAME` (hidden prompt twice, logs the account out everywhere; the way back
  from a forgotten admin password), `<module> <cmd>`.
  Destructive commands confirm first and never silently delete data.
- **`uninstall.sh`** `[--purge] [--yes]`: works with or without `.env` and
  without Podman. Shows what it will do, asks once (default no). Always
  removes containers (`compose down` plus any `outpost-*` left) and the
  images. Every `*_DIR` is **kept by default**, shown with its size and only
  deleted after its own confirmation (or `--purge`); never `/`, `$HOME`,
  system or top-level folders, a drive's root (`df`) or a drive folder
  under `/media`, `/mnt`, `/Volumes`, or anything containing the checkout
  (`safe_data_path`). `.env` is removed only
  when all data was deleted (a missing dir counts as kept: the SSD may just
  be unplugged). Removes `outpost.service` (start at boot). Doesn't touch
  Podman, `podman-restart.service`, lingering or `podman.socket`. Uses
  plain `read` prompts.
- Only `install.sh` writes `.env` (`set_env`); `start.sh`/`manage.sh` read
  it, through `load_env`/`get_env`: **never `source` a config file** (`.env`,
  `/etc/*.env`). `load_env` reads `KEY=VALUE` lines literally; root's
  scripts parse their config with an allow-list of keys
  (`read_config` in `hotspot-fallback.sh`). Core writes to `CORE_DATA_DIR` (`modules.json`, `history.json`,
  `board.json`, `chat.json`, `supplies.json`, `users.json`, `sessions.json`,
  `cli.token`, `update.json`, `instance.json`, `sync/`, `storage/`, `notes.json`, `missions.json`, `tls/`, `connect.json`, `device-names.json`, `activity.json`, `journal.json`, `places.json`, `routes.json`, `console.json`, `ssh/`, `update-run/`, `backup/`, `restore/`, `before-restore-*/`) and the Files folder (`FILES_DATA_DIR`),
  and the folders of the modules it serves (`MAPS_DATA_DIR`,
  `MAPS_ASSETS_DIR`, `KNOWLEDGE_CONTENT_DIR`, `NETWORK_DATA_DIR`,
  `TRANSLATE_DATA_DIR`).
- Every compose call goes through `compose` in `lib/common.sh`, which adds
  `-p outpost -f compose.yml --env-file .env` and prefers `podman compose`
  over `podman-compose`. On macOS it always uses `podman-compose` (`podman
  compose` may hand over to Docker Compose, which resolves bind mounts such
  as `/` on the Mac, not in the VM) and adds `-f compose.macos.yml`.

### Outpost OS image (`image/`)

`sudo image/build-image.sh` builds a Raspberry Pi OS Lite image with
Outpost on it (process mode, built, every module's tools, the map fonts,
`APT_PACKAGES` of `image/image.lock`); details in `image/README.md`.
`image/build-local.sh` builds it from the checkout as it is (uncommitted
changes as a snapshot commit; macOS: in the rootful Podman machine), to
test a change without CI. Its
first start (`image/files/outpost-firstboot`, root) runs `./install.sh
--yes --processes` as the account `outpost` **without internet**, then the
host helpers as root. Rules:

- **Nothing the install fetches may be missing from the image.** Every
  download path in `lib/runtime.sh` checks `runtime_offline` (refuses it
  under `OUTPOST_OFFLINE_INSTALL=true`); a new download in an install or
  start step gets the same check, and its file goes onto the image
  (`prepare-outpost.sh`, `image.lock`). A new apt package an installer or
  host helper needs goes into `APT_PACKAGES`. `verify-offline.sh` proves
  it in every build, with the network cut off.
- **Nothing per device on the image**: no `.env`, no data folder (accounts,
  TLS authority, instance id are made at the first start;
  `verify-offline.sh` checks).
- A host helper the install would offer with sudo checks
  `OUTPOST_HOST_HELPERS=external` (`network_helpers_external`): the image
  installs it as root afterwards (`outpost-firstboot --host-helpers`, also
  after `outpost install|update`).
- Inputs pinned like the rest (base image and fonts by SHA-256); the
  scripts in `image/files/` have no `.sh` and are listed in `ci.yml`.

### Logging & prompts

```bash
log_info()  { printf '\033[1;34m[info]\033[0m %s\n' "$*"; }
log_warn()  { printf '\033[1;33m[warn]\033[0m %s\n' "$*"; }
log_error() { printf '\033[1;31m[error]\033[0m %s\n' "$*" >&2; }
log_ok()    { printf '\033[1;32m✔\033[0m %s\n' "$*"; }
```

Prompts go through `lib/ui.sh` (sourced by `lib/common.sh`), never a bare
`read`: `ui_input QUESTION DEFAULT [VALIDATOR]`, `ui_secret QUESTION`
(hidden input, fails with `--yes`), `ui_confirm QUESTION y|n`,
`ui_select QUESTION DEFAULT "value|label|hint"...`, `ui_multiselect
QUESTION "value|label|hint|on"...` (answers in `UI_REPLY`), `ui_run MESSAGE
CMD...` for long steps (spinner, output to `UI_LOG`, its end shown on
failure; stdin is `/dev/null`, so nothing run by it may prompt). They draw on
stderr, so they work inside `$(...)`, fall back to plain `read` prompts
without a terminal (or `UI_PLAIN=true`, `--plain`) and take every default
with `UI_ASSUME_YES=true` (`--yes`). Put logic in `lib/*.sh` rather than
growing the entry scripts.

### Portability (Raspberry Pi OS and macOS)

The scripts run on a Pi/Linux and on a Mac, whose `/bin/bash` is 3.2 and
whose tools are BSD. Check with `/bin/bash -n` and avoid: `mapfile`/
`readarray` (`read_lines` in `lib/platform.sh`), associative arrays
(`declare -A`; use `case` functions), `${var,,}`, namerefs, fractional
`read -t`, `sed -i` (`set_env` uses awk), `stat -c` (`file_group`),
`hostname -I` (`lan_ip`). Branch on `is_macos` / `is_pi` for host
specifics (apt vs brew, systemd, devices). Never `producer | grep -q` under
`pipefail`: grep exiting early fails the pipeline at random. Capture the
output first (`x="$(producer || true)"; grep -q ... <<< "$x"`); the same for
`awk '... exit'` and `head` on a long stream. CI (`ci.yml`) runs `bash -n`
and `shellcheck -x -S warning` on every script; keep both clean.

**CI and supply chain.** Actions are pinned by commit SHA (`# vX.Y.Z`
comment), base images by digest (`tag@sha256:...`), downloads in
Dockerfiles by commit or checksum; Dependabot proposes updates. Workflows
start with `permissions: {}` (or read-only) and each job asks for what it
needs (`packages: write` only where it pushes, `id-token: write` only
where it signs).

## Podman, not Docker

- Always Podman Compose in scripts, docs and compose files, never
  `docker`/`docker-compose`.
- Rootless Podman. Outpost starts at boot through its own systemd user
  unit (`outpost.service`, `./manage.sh autostart off` to stop that);
  lingering (`ensure_linger`) makes the user's systemd run at boot and keeps
  Outpost running after a logout. Never use `restart: always` or enable
  `podman-restart.service`.
- macOS (development): Podman runs in a VM (`podman machine`). The
  containers' host network, `/`, the Podman socket and storage root
  (`PODMAN_*` in `.env`) are the VM's; `*_DIR`s must be under a path the
  machine shares (`/Users`); no USB devices. A setting Linux needs that the
  remote API rejects goes into `compose.macos.yml` (e.g.
  `group_add: !reset []`), not into `compose.yml`.

### Compose rules (`compose.yml`)

- `build: { context: ., dockerfile: apps/<name>/Dockerfile }`,
  `image: ${OUTPOST_REGISTRY:-ghcr.io/faebeee}/outpost-<name>:${OUTPOST_TAG:-local}`
  (see "Images"), `container_name: outpost-<name>`; or a pinned upstream
  image. The context is always the repo root (see
  "Monorepo"), so `COPY` paths in a Dockerfile start at the root
  (`COPY apps/<name>/app/ app/`).
- Every value `${VAR:-default}`, so `.env` is the single source of truth.
- `network_mode: host`, no `ports:`. The rootless bridge depends on a
  long-lived `aardvark-dns`/`pasta` pair that can get stuck after the host's
  network changes (Wi-Fi reconnect), breaking outbound requests until every
  container restarts. With host networking `PORT`/`HOST` env vars are the
  real bind address: modules bind `${MODULES_BIND_ADDRESS:-127.0.0.1}` on
  `${<NAME>_PORT}`, and healthchecks/code read the port from the environment.
  Dockerfile `CMD` in shell form if it expands `$PORT`/`$HOST`.
- `restart: on-failure` for every service, core included (see above).
- Healthchecks: `test: ["CMD-SHELL", "<command>"]`. podman-compose re-quotes
  `CMD` arrays into a broken shell string.
- Images running as a non-root user (e.g. `USER node`, uid 1000) can't
  write host-owned bind mounts under rootless Podman: set
  `userns_mode: "keep-id:uid=1000,gid=1000"`. The top-level
  `x-podman: { in_pod: false }` (already set) is required for that.
- External drives are often exFAT, which rejects chmod/chown with `EPERM`:
  copy with `rsync -a --no-perms --no-owner --no-group` or `cp -r` (not
  `cp -a`), and in app code avoid `fs.cp`/`fs.copyFile` onto such mounts.

## Persistent data & external storage

Every bind-mounted directory that can grow is relocatable through its own
`.env` variable, `<MODULE>_<PURPOSE>_DIR` (e.g. `MAPS_DATA_DIR`,
`KNOWLEDGE_CONTENT_DIR`), defaulting to `./data/<module>`; never a literal
path in `compose.yml`. That is what lets a user put data on an SSD instead of
the SD card.

- `compose.yml` (core's service): `- ${MAPS_DATA_DIR:-./data/maps}:/app/maps`
  and `MAPS_PATH: /app/maps` (see "Adding a module", step 2).
- `.env.example`: a comment per dir saying what grows there; its default
  `./data/<name>` also gives its name inside the data folder.
- `install.sh` asks for **one** data folder on every run
  (`OUTPOST_DATA_DIR`, `storage_configure`; `prompt_dir`, default = current
  value: expands to an absolute path, `mkdir -p`, checks it is writable,
  fails fast if not, e.g. SSD not mounted) and sets every `*_DIR` of
  `active_dir_vars` to `<folder>/<name>`. A `*_DIR` set elsewhere by hand
  is left alone. `--advanced` asks for each `*_DIR` instead.
- When a location changes, `resync_dir` treats it as "move my data here":
  confirm, copy (`rsync`, falling back to `cp -r`), remove the old copy,
  then `set_env`. If the copy fails, both copies stay and `.env` is left
  alone. An empty or missing old dir: just create the new one.
- List the vars in `module.json` `dirs`, in `uninstall.sh` and in the root
  README's config table.

## Web UI: one app, the Outpost design system

There is one UI: `apps/web` (`@outpost/web`), Vite + React + TanStack
Router (file routes) + TanStack Query, built into core's image and served
at `/`. It follows [`DESIGN.md`](DESIGN.md) and builds on
[`packages/ui`](packages/ui/README.md) (`@outpost/ui`: tokens,
self-hosted fonts, icon sprite, components, `outpost.js`), bundled by Vite.
Don't restyle components per feature; add missing ones to `packages/ui` with
tokens only and note them in the `DESIGN.md` changelog.

```
apps/web/src/
  main.tsx              # QueryClient, router
  routes/               # one file per screen (/, /system, /maps, /library, ...)
  features/<domain>/    # components, hooks and CSS of one domain
  app/                  # Screen (frame), strip, Nav, realtime, maplibre
  ui/outpost.tsx        # React wrappers for the Outpost package
```

- **Data only through `@outpost/api-client`**: generated hooks for REST
  (`useMapsRegions()`, ...), `useSocketEvent("/<domain>", ...)`
  (`src/app/realtime.ts`) for live updates, updating the Query cache. No
  hand-written `fetch` to `/api`, never a module's process directly; raw
  files (tiles, `.pmtiles`, kiwix pages) through `/svc/<module>/`.
- **Every screen** is `<Screen module="<id>" title=...>` (header with the
  account button and theme toggle, content, module nav; the status strip is shared) and, for a
  module, `<ModuleGate id="<id>">`, which shows "not installed / not
  running / START" instead of the screen. The nav and home tiles come from
  `/api/modules`, so a new module needs no change in `packages/ui`. The
  whole frame is behind `AuthGate`; disable admin-only actions with
  `useMe().isAdmin`.
- The status strip is **the same on every screen** (`src/app/strip.tsx`):
  the link to core, internet (`NET`), the host vitals, the installed version (`VER`)
  and the UTC time. Screens don't add to
  it; a screen's own state (its data source, counts, progress) goes in its
  context line or a banner.
- No runtime network requests: no CDNs, web fonts or remote icons.
- **Size**: the build writes `.br`/`.gz` copies of every text file
  (`precompress` in `vite.config.ts`), which core sends by
  `Accept-Encoding` (`platform/web/web.ts`); `/assets/*` is cached for a
  year (hashed names). A heavy library (MapLibre, Tiptap) is imported
  only by its screen's route or through `lazy()` (Home's map:
  `SituationMiniMap.tsx`), never by the frame or Home directly. Core's
  JSON answers are gzipped (`platform/http/compress.ts`).
- **Vitals**: core samples every `SAMPLE_INTERVAL_MS` only while a client
  sent `watch` true on `/system` (the visible System screen), else every
  `SAMPLE_IDLE_INTERVAL_MS`; a screen that needs fast values asks for them
  the same way.
- **Translations** (`src/app/i18n.ts`): every text the screen shows goes
  through it, in English, German, French and Italian (de: du, „…“; fr:
  vous, « … »; it: tu, «…»). Each feature has a `messages.ts` with
  `defineMessages({ en, de, fr, it })`; the type makes every language
  carry every key and keep plurals (`{ one, other }`, the variable
  `count`) plural. Components call `const t = useT(xMessages)` and
  `t("key", { var })`; code outside React (MapLibre layers, helpers,
  `renderToStaticMarkup`) calls `translate(xMessages)` when it runs, and a
  constant whose label must follow the language uses a getter. `*bold*`
  and `` `code` `` render through `<Rich>`; numbers, dates and lists
  through `formatNumber`/`formatDate`/`formatList`. The language is per
  device (`localStorage`, `LanguageSelect`). Text from core (errors, check
  summaries), `module.json`, `docs/`, the diagnostics report and the
  status strip stay English; stored values (units, "Untitled") are kept
  as stored and only translated for display.
- **Installed app and offline** (`src/app/pwa.ts`, `sw/sw.js`,
  `public/manifest.webmanifest`): on a secure connection the service
  worker keeps every built file (a page loads from it at once) and saves
  the GET answers listed in `KEEP` (auth state, modules, board, notes,
  supplies, missions), used when the Pi doesn't answer; `Screen` then shows the offline banner.
  Add a screen's GET endpoints to `KEEP` only for data every account may
  read; saved data is dropped on login, logout and a new version. The
  worker's file list and version are written at build time (`vite.config.ts`).
- **Dialogs and confirmations** (`src/app/Dialog.tsx`): a form in a
  `<Dialog>` passes `dirty={useChanged(...fields)}`, so a tap next to it,
  Escape or the close button ask before discarding what was typed. Ask
  before a delete, unpair or block with `useConfirm()` (`ConfirmDialog`:
  the question, Cancel focused, the action in red), never
  `window.confirm`.
- **Errors of changes**: a screen shows a mutation's error next to what
  failed (a `Banner` with `mutation.error`). A failure nobody would see
  (its component is gone) becomes a toast by itself
  (`src/app/mutationErrors.ts`); a button with no room for a banner (a
  row's -/+) sets `meta: { toastError: true }`.
- Dev: `npm run dev:core` (API on :8080) and `npm run dev:web` (Vite on
  :5173, proxies `/api`, `/socket.io`, `/svc`, `/ui` to core).

## Documentation

- `docs/`: the project documentation, for users and developers, in
  chapters (`docs/NN-chapter/README.md` + `NN-page.md`). Plain Markdown
  that reads well without the app; the Info module renders it. Relative
  links to other `.md` files in `docs/` only, one `# ` title per file, no
  raw HTML. A change to a feature, setting, command or module updates its
  page here too (see `docs/06-development/09-documentation.md`).
- `docs/07-changelog.md`: the changelog (see "Versioning & changelog").
- Root `README.md`: what Outpost is, quick start (`git clone`,
  `./install.sh`), the module table (path, internal port, description), the
  `.env` table, `manage.sh` usage, uninstall.
- `apps/<name>/README.md`: what the module does, its settings and
  `manage.sh <name>` commands, its architecture and development notes.

## Versioning & changelog

One version for the whole app: `version` in the root `package.json`
(SemVer). The changelog is `docs/07-changelog.md` (shown by Info, linked
from the root README). Details: `docs/06-development/10-releases.md`.

- **Every change keeps the changelog current.** Add one line per notable
  change under `## Unreleased`, in `### Added` / `### Changed` /
  `### Fixed` / `### Removed`, in the same change as the code. Write for
  the person running Outpost (what changed, what they must do); no commit
  hashes. Pure refactorings and docs-only edits need no line.
- **A tag push makes the release:** `.github/workflows/images.yml`
  publishes the tag's images, then (job `release`) the GitHub Release with
  the version's changelog section (`scripts/release-notes.sh`). Core's
  update check (`UpdateService`, system domain, `/releases/latest` once a
  day while online, `CORE_UPDATE_CHECK`) shows admins a banner, and
  `update.sh` installs only release tags. A changelog line starting with
  `Action needed:` turns the banner into a caution.
- **Never make a release on your own.** No version bump, no dated
  changelog section, no tag, unless the maintainer explicitly asks for a
  new version. Collecting lines under `## Unreleased` is not a release.
- **When asked for a release**: pick the version from the unreleased
  changes (or use the one given), rename `## Unreleased` to
  `## <version> (<YYYY-MM-DD>)` and add a fresh empty `## Unreleased`
  ("Nothing yet.") above it, check the list against
  `git log v<last>..HEAD`, set `version` in the root `package.json`, run
  `npm install` (lockfile), commit as `Release <version>`. Tag
  (`git tag -s v<version>`, signed: see
  `docs/06-development/10-releases.md`) and push only when asked.
- Workspace `package.json` versions (`apps/*`, `packages/*`) are not the
  app's version; leave them alone.
