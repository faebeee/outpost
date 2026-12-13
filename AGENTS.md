# AGENTS.md: conventions for Outpost

Outpost is **one app** meant to run offline on a host like a Raspberry Pi:
one Podman Compose project, one set of scripts, one `.env`, one port. It is
made of **modules** (maps, library, network, ...), chosen at install and
served by **core**, the one container. Core is the **one API** (NestJS, one
domain module per feature, the modules included) and serves the **one web
app** (`apps/web`, React + TanStack), so the user works with every module
through a single UI. The code is a **Turborepo monorepo on npm
workspaces**: every module is an app in `apps/`, shared code lives in
`packages/`.

This file holds the rules. The background is in `docs/06-development/`:
read the page for the area you touch before changing it.

| Area | Page |
|---|---|
| The big picture, core's platform, passthrough | `docs/06-development/01-architecture.md` |
| Workspaces, builds, images | `docs/06-development/02-monorepo-and-builds.md` |
| Domains, DTOs, guards, the generated client | `docs/06-development/03-core-api.md` |
| The web app | `docs/06-development/04-web-app.md`, `DESIGN.md` |
| Step by step: a feature, a module | `docs/06-development/06-adding-a-feature.md`, `07-adding-a-module.md` |
| What each script does, prompts, hooks | `docs/06-development/08-scripts.md` |
| Start and boot, SSH, USB drive, sessions, HTTPS, sync, Wi-Fi helper, backup, install package, updates, process mode, OS image, offline web app | `docs/06-development/11-subsystems.md` |
| Releases | `docs/06-development/10-releases.md` |
| Work not built yet | `docs/06-development/plans/` |

## Layout

```
compose.yml, compose.macos.yml   # the stack (project "outpost"); macOS additions
.env.example / .env              # every setting documented / written by install.sh only
get.sh install.sh start.sh stop.sh update.sh manage.sh uninstall.sh
tools.lock                       # Node, pmtiles, kiwix pinned per platform (image build + process mode)
lib/common.sh ui.sh platform.sh  # logs, compose wrapper, .env helpers; prompts; Linux/macOS
lib/install.sh storage.sh images.sh update.sh migrate.sh   # steps of install.sh / update.sh
lib/autostart.sh runtime.sh run-core.sh app-update.sh run-update.sh  # boot, process mode, web updates
lib/ssh.sh drive.sh backup.sh    # manage.sh ssh / storage / backup|restore
lib/modules.sh, lib/modules/<name>.sh   # module registry, hooks, core_api; per-module hooks
apps/core/                       # the API (domains), passthrough, supervisor
apps/web/                        # the web app: every screen (sw/sw.js: its service worker)
apps/tui/                        # the terminal app (Ink): ./manage.sh tui, core's API only
apps/landing/                    # the project's landing site (static, not on the Pi)
apps/<name>/                     # a module or screen served by core: module.json + README only
packages/ui/                     # @outpost/ui: the design system (DESIGN.md)
packages/api-client/             # @outpost/api-client: generated from core's OpenAPI
packages/maps-shared/            # map types and limits for the web app
host/<helper>/                   # root helpers without a container: wifi, hotspot-name,
                                 #   usb-storage, power-save, ssh, storage
image/                           # the Outpost OS image (Raspberry Pi OS + Outpost, offline first start)
docs/                            # the documentation (Markdown chapters), shown by Info
assets/                          # logo sources; render.sh makes the copies
scripts/                         # release notes, the ready-made runtime build
data/                            # gitignored default home of every *_DIR
.github/                         # workflows (images, ci, os-image), dependabot, release-signers
```

## Monorepo

- JS workspaces are named `@outpost/<name>` and depend on each other with
  `"*"`. Install once at the root (`npm install`); one lockfile, never one
  inside a workspace.
- Every workspace with code has `build` (output in `dist/`), `typecheck`
  and, where it makes sense, `dev`. `turbo.json` orders them.
- A module or screen served by core is an `apps/<name>/` folder with only
  `module.json` and README (no `package.json`).
- `@outpost/core` depends on `@outpost/web` and `@outpost/tui`, so pruning
  and building core includes them. The web app's packages are all
  `devDependencies` (Vite bundles them).
- **Images build with the repo root as context** (`context: .`,
  `dockerfile: apps/<name>/Dockerfile`; `COPY` paths start at the root).
  Node images: a `prune` stage (`turbo prune <workspace> --docker`),
  `npm ci` on `out/json/`, then `turbo run build` on `out/full/`. The root
  `.dockerignore` excludes every data folder, `node_modules` and `dist`.

## How it fits together

```
browser ──> core :8080 (http:// and https:// on the same port)
            ├─ /                 apps/web (SPA; /maps, /library, ... are its routes)
            ├─ /outpost-ca.crt   this outpost's certificate authority (public)
            ├─ /api/<domain>/*   core's API, one Nest domain module per feature
            ├─ /api/docs         Swagger UI (/api/openapi.json), admins only
            ├─ /socket.io        live updates, one namespace per domain
            ├─ /ui/              @outpost/ui
            └─ /svc/<module>/*   a module's raw files (maps: core itself;
                                 library: passed to kiwix-serve)
core ──spawn──> kiwix-serve :8082 (Library, 127.0.0.1, KNOWLEDGE_PORT)
core ──execFile──> pmtiles (map downloads) · kiwix-manage
core ──NETWORK_DATA_DIR/wifi.request──> root's host/wifi (Network: nmcli)
core ──HTTP──> the host's Ollama :11434 (Assistant, if set up)
```

- Core is the only service the LAN reaches and the **only thing the
  browser talks to**: one origin, no CORS, no ports in links. Everything
  under `/api/` and `/svc/` and every Socket.IO connection needs a login.
- `/svc/` is **read only** (GET/HEAD, else 405) and carries neither the
  browser's cookie nor a token: a module's process trusts whatever reaches
  it, so every change goes through core's API. Never call a module's
  process from the browser except through `/svc/`.
- **Modules** are optional features served by core (`"service": "core"`,
  `"optional": true`): logic in core's domains, data in their own `*_DIR`
  mounted into core. Paths and tools come from
  `src/platform/storage/module-dirs.ts` (`MODULE_DIRS`, `MODULE_BINS`):
  never hard-code a container path.
- A native program a module needs runs as core's child process on
  `MODULES_BIND_ADDRESS` (127.0.0.1), never exposed on its own, or is
  called with `execFile`. Core's image carries them, checksum-pinned
  (`apps/core/Dockerfile`, stage `tools`; `tools.lock`).
- A domain that runs a process calls `ModulesService.attach(id, { state,
  start, stop })` and supervises it; `start` must be idempotent. Core is
  `restart: on-failure`; never `restart: always`.
- `MODULES` in `.env` says what is installed; `CORE_DATA_DIR/modules.json`
  what is switched off. Adding a module means running `./install.sh`
  again.
- A root helper (`host/*`) is driven through a request file core writes in
  its own data folder (`ssh.request`, `storage.request`, `wifi.request`)
  and read by a path unit as root. The helper accepts only the values it
  knows, never follows a symlink in the account's folder, checks every
  value again and never runs the checkout's scripts as root. **Every
  installer has an uninstaller** that reverses it, following the "never
  silently delete user data" rules of `uninstall.sh`.

## Core: domains

`src/platform/` is the shared kernel, without feature logic. Every feature
is one folder:

```
apps/core/src/domains/<name>/
  <name>.module.ts      # Nest module, imported in src/app.module.ts
  api/                  # <name>.controller.ts: routes under /api/<name>/
  application/          # use cases with logic (may combine domains)
  infrastructure/       # stores (JsonFile), files, parsers, clients of a process or the host
  domain/               # <name>.dto.ts: the domain's model = the API contract
  <name>.events.ts      # Socket.IO namespace /<name> (optional)
```

- A module's domain answers **404 while the module isn't installed**
  (`ModulesService.isInstalled(id)`).
- Talk to a module's process with `UpstreamService.client('<module id>')`,
  fetched per call: it maps failures to the errors the web app expects
  (404 not installed, 503 not running with `Retry-After`, the upstream's
  4xx/5xx). Anything with logic goes in `application/`.
- **The contract**: request and response types are **classes** in
  `*.dto.ts` (the `@nestjs/swagger` plugin can't see interfaces). Request
  DTOs need `class-validator` decorators (`ValidationPipe` whitelists).
- **Operation ids** are `<controller without "Controller"><Method>`
  (`MapsController.regions` -> `useMapsRegions()`): name controller
  methods for the client.
- **Live updates**: a `*.events.ts` gateway with
  `@WebSocketGateway(socketOptions('/<name>'))`, payload classes in
  `registerEventModels(...)`, events added to
  `packages/api-client/src/events.ts`.
- **The client**: `npm run api:gen` after every API change; the generated
  files are checked in.
- A feature may combine domains: import the other domain's Nest module
  and inject what it exports. A feature that reads another, switchable
  feature's data asks first: `modules.isInstalled('<id>')` in core,
  `useFeatureOn('<id>')` in the web app.
- A new kind of record people create gets a case in `SearchService`
  (domain `search`) and a row in `KINDS` (`CommandMenu.tsx`).

### Adding a feature

1. In `apps/core/src/domains/<name>/`: DTO classes, controller method,
   application service if there is logic. A new domain: its module in
   `src/app.module.ts`.
2. `npm run api:gen`.
3. In `apps/web`: the generated hook in `src/features/<name>/`, a route in
   `src/routes/` for a new screen.

## Accounts, security and data

The whole app needs a login; each account is an `admin` or a `user`.
Details: "Accounts and sessions", "HTTPS", "Sync between outposts" and
"The Wi-Fi helper" in `11-subsystems.md`.

**Protection by default**

- **New endpoints are protected by default.** Only add to the public list
  in `auth.middleware.ts` what the login screen needs.
- Every state-changing call needs the `X-Pi-Monitor: 1` header (CSRF,
  `platform/http/security.guard.ts`), unless its controller is `@NoCsrf()`
  (only domain sync's peer routes, which verify their caller themselves).
- `@AdminOnly()` on a handler or controller makes it admins only, reads
  included: prefer it for a new admin-only route. For checks that depend
  on the request (a field like `force`), `platform/http/control-guard.ts`:
  `assertCsrf`, `assertControl` (CSRF + admin: module start/stop, devices,
  deleting shared data, pinning, accounts), `assertAdmin`. A user gets 403
  "Only an admin can do this."
- A module with `"admin": true` is admins only as a whole (API and
  namespace). Exceptions for every account go in `ANY_ACCOUNT` in
  `auth.middleware.ts`.
- What only the Pi's own scripts may do checks `SessionUser.local`,
  refuses every browser session (admins included) and stays out of the
  OpenAPI document (`@ApiExcludeEndpoint()`).

**Security rules** (each one closed a real hole once)

- The rules in `auth.middleware.ts` compare `rulePath()` (lower case,
  slashes collapsed), and routing is case-sensitive: never match a raw
  `req.path` against a prefix.
- A native tool runs with `execFile`/`spawn` and an argument list, never
  through a shell, with a timeout; its input is checked first (MACs,
  interface names, file names).
- A check followed by an `await` and then a write checks again after the
  `await` (`UsersStore.create`). A rate limit counts an attempt when it
  starts.
- Never add inline scripts or `eval` to the web app (`webCsp`; an inline
  script in `index.html` is hashed automatically). Module documents stay
  sandboxed (`svcCsp`).
- **HTTPS only**: a new route that a phone must reach before it trusts the
  certificate goes into `PLAIN_API` (`platform/tls/https-only.ts`);
  nothing else does. Never widen the CA's name constraints.
- Sync is HTTPS only and trusts a peer's own pinned CA alone. Every route
  under `/api/sync/peer/*` checks its caller itself (`PeerGuard`); a peer
  is never a `SessionUser` and only gets what this device's profile for it
  marks "send".
- What the network tells us (multicast DNS, a peer's address) is a hint,
  never proof. Parse packets from the network with bounds on every length,
  count and table.
- Secret files (accounts, sessions, `cli.token`, activity) are mode 600.

**Ownership**

- Records people create (board posts, notes, missions) store
  `createdBy: { id, name }` from the session (never a typed name; not
  synced). Anyone may read them; editing stays as open as the feature
  intends. **Deleting, replacing and switching sharing are for the
  creator or an admin**; a record without `createdBy` is an admin's.
- The check lives in the store (`owns(record, user)`); the view tells the
  web app (`canEdit`/`canDelete`/`canShare`) so it disables what core
  would refuse. A delete that takes other records along needs the right
  to delete each of them.
- Shared data without an owner (files, map regions, library books) is
  deleted or replaced by admins only.
- **The data of the modules** (map regions, books, translation languages)
  is chosen, downloaded, updated and deleted by admins only, on the Setup
  screen (`apps/web/src/features/setup/`, one page per module). Its
  changing routes are `@AdminOnly()` and listed in
  `platform/http/data-admin-only.spec.ts`; reading it and a download's
  progress stay open. The module's own screen shows the data without
  anything that changes it, with an empty state that points admins to
  Setup. A new module that downloads data gets a Setup page and a card on
  `SetupScreen.tsx`.

**Logs of what people do**

- A handler that logs in or out, changes an account, deletes or replaces
  shared data or does an admin action calls `activity.record(req,
  '<area>.<what>', target)` after it succeeded. The target is what a
  person recognises (a title, a path, a name), looked up before a delete.
  A new action gets its sentence in `apps/web/src/features/users/Activity.tsx`.
- A handler that creates, changes or deletes a post, mission, note, supply
  or place calls `journal.record(req, { kind, title, detail, ref, link,
  tone })` after it succeeded. A new kind goes into `LOG_KINDS`
  (`dashboard.dto.ts`) and gets its sentence and icon in
  `apps/web/src/features/home/LogPanel.tsx`.

**Syncable data** (board posts, notes, missions, places, routes): records
carry `uid`, `origin`, the HLC of their last change
(`InstanceService.now()`) and a local `seq`; deleting leaves a tombstone
(`platform/sync/record-merge.ts`). The store offers `changes(since)` and
`applyRemote()`; domain sync's `SenderService` and `RunService` get a case
for it, and `domains/sync/sync-tls.spec.ts` (two real cores) is extended
for it. Tests: `npm test` in `apps/core` (`node:test`, `*.spec.ts`).

**Limits on what grows.** Every store and every input from outside has an
upper bound, so a full disk, a hostile peer or a script can't take the Pi
down:

- a count per store (`MAX_NOTES`, ...), and a total size for a store saved
  as one JSON file (`ByteBudget`, `platform/storage/byte-budget.ts`);
- tombstones through `pruneTombstones`, remote deletion times through
  `remoteDeletedAt`;
- answers from peers through `PeerClient` (byte limit, idle timeout),
  pages through `checkPage` (`sources.ts`);
- `applyRemote` looks records up in a `Map`, never with `find` per item.

`JsonFile` fsyncs each save; a broken file is moved aside as
`<name>.broken-<time>`; a file that must never start over (accounts,
instance id, peers) is `{ critical: true }`: core stops instead.

**Core's data** lives in `CORE_DATA_DIR`. A new file there is in backups
automatically; one that is local to the device (like `ssh/`, `storage/`,
`update-run/`) goes into `coreLocal()` (`backup.ts`).

## Adding a module

A module is served by core: its logic a domain of core, its data a
`*_DIR` of its own mounted into core, a native tool it needs in core's
image. No container, no port, no image of its own. Every step, with
examples: `docs/06-development/07-adding-a-module.md`.

1. `apps/<name>/module.json` and README, **one key per line** (the
   scripts read it with `sed`, arrays on one line): `id`, `num`, `label`,
   `icon`, `description`, `service: "core"`, `path`, `dirs`, `optional`,
   `requires`, `dependsOn`; optionally `admin`, `switchable` (only with
   `optional: false`), `nav`, `largeData`, `port`/`portEnv`/
   `stripPrefix`/`health` for a process core passes `/svc/` through to.
2. Its folders: a volume `${RADIO_DATA_DIR:-./data/radio}:/app/radio` and
   `RADIO_PATH: /app/radio` on core's compose service, a `MODULE_DIRS`
   entry, and the pair in `core_mounted_dirs` (`lib/modules.sh`).
3. A native tool: in the `tools` stage of `apps/core/Dockerfile` (pinned
   version and checksum per architecture) and in `tools.lock`, or from
   Debian in the runtime stage, with a `MODULE_BINS` entry. A device:
   `devices:` on core's service from an `.env` variable.
4. Its settings in `.env.example`, prefixed with the module's name.
5. Optional hooks in `lib/modules/<name>.sh` (`<name>_configure`,
   `_post_start`, `_manage`/`_usage`; dashes become underscores). Ask only
   what's really needed, anything optional only with `--advanced`; root
   work through `root_task`.
6. Its domain in core (404 while not installed) and its screen in the web
   app.
7. A row in the root `README.md` module table, its README, its page in
   `docs/03-modules/` and a row in `docs/01-overview/README.md`.
8. Its `*_DIR` vars in `uninstall.sh`'s config block.

Only when a module can't live in core (a runtime core's image can't
carry) does it get a container of its own: `apps/<name>/Dockerfile`,
`"service": "<name>"`, a block in `compose.yml` binding
`MODULES_BIND_ADDRESS` on its `portEnv`, a `health` path, both matrices
of `.github/workflows/images.yml` and `uninstall.sh`'s image pattern.

## Scripts

What each script does: `docs/06-development/08-scripts.md`.

- Every script: `#!/usr/bin/env bash`, `set -euo pipefail`, and starts
  with:

  ```bash
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  cd "$SCRIPT_DIR"
  ROOT_DIR="$SCRIPT_DIR"
  ```

  then sources `lib/common.sh` (and what else it needs). A script that
  sources `lib/autostart.sh` sources `lib/runtime.sh` too. Put logic in
  `lib/*.sh` rather than growing the entry scripts.
- Log with `log_info`, `log_warn`, `log_error` (stderr), `log_ok`.
- Prompts go through `lib/ui.sh`, never a bare `read` (`uninstall.sh`
  excepted): `ui_input`, `ui_secret`, `ui_confirm`, `ui_select`,
  `ui_multiselect` (answer in `UI_REPLY`), `ui_run` for long steps (stdin
  is `/dev/null`: nothing it runs may prompt).
- `install.sh` is idempotent and asks **as few questions as possible**: a
  default and `--advanced` beat a prompt. `--yes` takes every default.
- **Root work is batched**: never `sudo` on the spot; queue it with
  `root_task FUNCTION LABEL LATER`, run by `install_root_tasks` after one
  confirmation.
- Only `install.sh` writes `.env` (`set_env`). Everything else reads it
  through `load_env`/`get_env`: **never `source` a config file** (`.env`,
  `/etc/*.env`). Root's scripts parse their config with an allow-list of
  keys.
- `start.sh` requires `.env` and never prompts
  (`log_error "Run ./install.sh first."`).
- Every compose call goes through `compose` in `lib/common.sh`.
- Module start/stop and module commands go through core's API
  (`core_api`, the local token), never `podman exec`.
- Destructive commands confirm first and never silently delete data.
- `update.sh` installs release tags only and never discards local commits
  or changes.
- Process mode (`OUTPOST_RUNTIME=processes`): `start.sh`, `stop.sh`,
  `manage.sh` and `install.sh` branch on `is_process_mode`.

### Portability (Raspberry Pi OS and macOS)

The scripts run on a Pi and on a Mac, whose `/bin/bash` is 3.2 and whose
tools are BSD. Check with `/bin/bash -n` and avoid: `mapfile`/`readarray`
(`read_lines`), `declare -A` (use `case` functions), `${var,,}`, namerefs,
fractional `read -t`, `sed -i` (`set_env` uses awk), `stat -c`
(`file_group`), `hostname -I` (`lan_ip`). Branch on `is_macos`/`is_pi`.

Never `producer | grep -q` under `pipefail`: grep exiting early fails the
pipeline at random. Capture the output first (`x="$(producer || true)";
grep -q ... <<< "$x"`); the same for `awk '... exit'` and `head` on a long
stream. CI runs `bash -n` and `shellcheck -x -S warning` on every script:
keep both clean.

### Outpost OS image (`image/`)

Its first start runs `./install.sh --yes --processes` **without
internet** (details: "Outpost OS image" in `11-subsystems.md`).

- **Nothing the install fetches may be missing from the image.** Every
  download path in `lib/runtime.sh` checks `runtime_offline` (refused
  under `OUTPOST_OFFLINE_INSTALL=true`); a new download in an install or
  start step gets the same check, and its file goes onto the image
  (`prepare-outpost.sh`, `image.lock`). A new apt package an installer or
  host helper needs goes into `APT_PACKAGES`. `verify-offline.sh` proves
  it in every build.
- **Nothing per device on the image**: no `.env`, no data folder.
- A host helper the install would offer with sudo checks
  `OUTPOST_HOST_HELPERS=external`: the image installs it as root
  afterwards (`outpost-firstboot --host-helpers`).
- Inputs pinned like the rest; the scripts in `image/files/` have no
  `.sh` and are listed in `ci.yml`.

### Install package and backups

- The install package (Backup screen) never holds `.env`, data folders or
  logs. What it adds to a checkout is gitignored and dockerignored.
- A backup is applied **before the app is created** (`applyPendingRestore`
  in `main.ts`), so no store holds its file.

### CI and supply chain

Actions are pinned by commit SHA (`# vX.Y.Z` comment), base images by
digest (`tag@sha256:...`), downloads in Dockerfiles by commit or checksum;
Dependabot proposes updates. Workflows start with `permissions: {}` (or
read-only) and each job asks for what it needs (`packages: write` only
where it pushes, `id-token: write` only where it signs).

## Podman, not Docker

- Always Podman Compose in scripts, docs and compose files, never
  `docker`/`docker-compose`. Rootless Podman.
- Outpost starts at boot through its own systemd user unit
  (`outpost.service`) with lingering. Never `restart: always` or
  `podman-restart.service`.
- macOS (development): Podman runs in a VM. `*_DIR`s must be under a path
  the machine shares (`/Users`); no USB devices. A setting Linux needs
  that the remote API rejects goes into `compose.macos.yml`.

### Compose rules (`compose.yml`)

- `build: { context: ., dockerfile: apps/<name>/Dockerfile }`,
  `image: ${OUTPOST_REGISTRY:-ghcr.io/faebeee}/outpost-<name>:${OUTPOST_TAG:-local}`,
  `container_name: outpost-<name>`; or a pinned upstream image.
- Every value `${VAR:-default}`, so `.env` is the single source of truth.
- `network_mode: host`, no `ports:` (the rootless bridge can get stuck
  after the host's network changes). Modules bind
  `${MODULES_BIND_ADDRESS:-127.0.0.1}` on `${<NAME>_PORT}`; code reads the
  port from the environment; a Dockerfile `CMD` that expands `$PORT` is in
  shell form.
- `restart: on-failure` for every service.
- Healthchecks: `test: ["CMD-SHELL", "<command>"]` (podman-compose breaks
  `CMD` arrays).
- An image running as a non-root user can't write host-owned bind mounts:
  `userns_mode: "keep-id:uid=1000,gid=1000"` (needs the top-level
  `x-podman: { in_pod: false }`, already set).
- External drives are often exFAT (no chmod/chown): copy with
  `rsync -a --no-perms --no-owner --no-group` or `cp -r` (not `cp -a`);
  in app code avoid `fs.cp`/`fs.copyFile` onto such mounts.

## Persistent data

- Every bind-mounted folder that can grow is relocatable through its own
  `.env` variable, `<MODULE>_<PURPOSE>_DIR`, defaulting to
  `./data/<name>`; never a literal path in `compose.yml`.
- `.env.example` has a comment per folder saying what grows there.
- `install.sh` asks for **one** data folder (`OUTPOST_DATA_DIR`) and puts
  every `*_DIR` in it; a `*_DIR` set elsewhere by hand is left alone.
  `--advanced` asks for each.
- When a location changes, `resync_dir` moves the data: confirm, copy,
  remove the old copy, then `set_env`. If the copy fails, both copies stay
  and `.env` is left alone.
- `largeData` folders go to the USB drive an admin chose
  (`OUTPOST_LARGE_DATA_DIR`); core's own data never does.
- List the vars in `module.json` `dirs`, in `uninstall.sh` and in the root
  README's config table.

## Web UI

One UI: `apps/web` (Vite, React, TanStack Router file routes and
TanStack Query), built into core's image and served at `/`. It follows
`DESIGN.md` and builds on `packages/ui`. Don't restyle components per
feature; add missing ones to `packages/ui` with tokens only and note them
in the `DESIGN.md` changelog.

- **Data only through `@outpost/api-client`**: generated hooks for REST,
  `useSocketEvent("/<domain>", ...)` for live updates. No hand-written
  `fetch` to `/api`; raw files through `/svc/<module>/`.
- **Every screen** is `<Screen module="<id>" title=...>` and, for a
  module, inside `<ModuleGate id="<id>">`. The nav and home tiles come
  from `/api/modules`. Admin-only actions are disabled with
  `useMe().isAdmin`; an admin-only screen is wrapped in `<AdminOnly>`.
- The status strip is **the same on every screen** (`src/app/strip.tsx`):
  a screen's own state goes in its context line or a banner.
- **No runtime network requests**: no CDNs, web fonts or remote icons.
- **Size**: a heavy library (MapLibre, Tiptap) is imported only by its
  screen's route or through `lazy()`, never by the frame or Home directly.
- **Translations** (`src/app/i18n.ts`): every text the screen shows, in
  English, German, French and Italian (de: du, „…“; fr: vous, « … »; it:
  tu, «…»). Each feature has a `messages.ts` with
  `defineMessages({ en, de, fr, it })`; plurals are `{ one, other }` with
  `count`. Components use `useT(xMessages)`, code outside React
  `translate(xMessages)` when it runs. Numbers, dates and lists through
  `formatNumber`/`formatDate`/`formatList`. Text from core, `module.json`,
  `docs/`, the diagnostics report and the status strip stay English;
  stored values are translated for display only.
- **Offline**: add a screen's GET endpoints to `KEEP` (`sw/sw.js`) only
  for data every account may read.
- **Secure context**: features that need one (geolocation, clipboard,
  service workers) check `window.isSecureContext` and point to Connect.
- **Dialogs** (`src/app/Dialog.tsx`): a form in a `<Dialog>` passes
  `dirty={useChanged(...fields)}`. Ask before a delete, unpair or block
  with `useConfirm()`, never `window.confirm`.
- **Errors of changes**: show a mutation's error next to what failed (a
  `Banner`). A failure nobody would see becomes a toast by itself
  (`src/app/mutationErrors.ts`); a button with no room for a banner sets
  `meta: { toastError: true }`.
- Dev: `npm run dev:core` (API on :8080) and `npm run dev:web` (Vite on
  :5173, proxies to core).

## Documentation

- `docs/`: the documentation, for users and developers, in chapters
  (`docs/NN-chapter/README.md` + `NN-page.md`). Plain Markdown that reads
  well without the app; relative links to `.md` files in `docs/` only, one
  `# ` title per file, no raw HTML. **A change to a feature, setting,
  command or module updates its page here too**, and a change to how a
  part works updates its page in `docs/06-development/`.
- Root `README.md`: what Outpost is, quick start, the module table, the
  `.env` table, `manage.sh` usage, uninstall.
- `apps/<name>/README.md`: what the module does, its settings and
  commands, its architecture and development notes.
- `docs/06-development/plans/`: plans for work not built yet; a plan is
  removed once built.

## Versioning & changelog

One version for the whole app: `version` in the root `package.json`
(SemVer). The changelog is `docs/07-changelog.md`. Details:
`docs/06-development/10-releases.md`.

- **Every change keeps the changelog current.** One line per notable
  change under `## Unreleased`, in `### Added` / `### Changed` /
  `### Fixed` / `### Removed`, in the same change as the code. Write for
  the person running Outpost (what changed, what they must do); no commit
  hashes. Pure refactorings and docs-only edits need no line. A line
  starting with `Action needed:` turns the update banner into a caution.
- **Never make a release on your own.** No version bump, no dated
  changelog section, no tag, unless the maintainer explicitly asks.
- **When asked for a release**: pick the version from the unreleased
  changes (or use the one given), rename `## Unreleased` to
  `## <version> (<YYYY-MM-DD>)` and add a fresh empty `## Unreleased`
  ("Nothing yet.") above it, check the list against
  `git log v<last>..HEAD`, set `version` in the root `package.json`, run
  `npm install` (lockfile), commit as `Release <version>`. Tag
  (`git tag -s v<version>`, signed) and push only when asked. A tag push
  makes the release (`.github/workflows/images.yml`).
- Workspace `package.json` versions are not the app's version; leave them
  alone.
