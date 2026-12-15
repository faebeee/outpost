# Scripts

The shell scripts in the project root install, start, update, manage and
uninstall Outpost. They run on a Raspberry Pi (Bash 5) and on a Mac
(Bash 3.2), so they follow a few strict conventions. What each script does
for the user is in [Everyday commands](../04-operations/01-everyday-commands.md).

## Files

| File | Role |
|---|---|
| `get.sh` | One-line install: git, clone to `~/outpost`, `exec install.sh` |
| `install.sh` | Choose modules and the data folder, write `.env`, get images, autostart, then `exec start.sh` |
| `start.sh` | Get the images, recreate the containers; core starts the modules (`--boot`: only start core) |
| `stop.sh` | Stop core, then every module (nothing removed, switches kept) |
| `update.sh` | Move to the newest release tag, then its `install.sh --yes` |
| `manage.sh` | Status, start/stop, logs, module commands |
| `uninstall.sh` | Remove containers and images; data only after confirmation |
| `lib/common.sh` | Log helpers, the `compose` wrapper, `.env` helpers, Podman checks |
| `lib/platform.sh` | Linux and macOS differences, Bash 3.2 stand-ins |
| `lib/ui.sh` | Prompts, menus and the progress spinner |
| `lib/storage.sh` | The data folder(s): `storage_configure`, `prompt_dir`, `resync_dir` |
| `lib/images.sh` | `get_images`: download this commit's images, build what is missing |
| `lib/autostart.sh` | `outpost.service`, the start at boot |
| `lib/app-update.sh`, `lib/run-update.sh` | Updates from the web app: the systemd user units and their runner (`./update.sh --yes`, reports in `CORE_DATA_DIR/update-run/`) |
| `lib/ssh.sh` | SSH on and off through the root helper `host/ssh` (`install.sh --ssh`, `./manage.sh ssh`) |
| `lib/drive.sh` | Maps, books and files on a USB drive: the root helper `host/storage` (`./manage.sh storage`, offered by `install.sh`) |
| `lib/modules.sh` | Module registry from the manifests, hooks, `core_api` |
| `lib/install.sh`, `lib/update.sh`, `lib/migrate.sh` | Steps of `install.sh` and `update.sh`, old layout and old name (offline-pi) migration |
| `lib/modules/<name>.sh` | One module's hooks |

Put logic in `lib/*.sh` rather than growing the entry scripts.

## What each script does

### get.sh

`curl -fsSL .../get.sh | bash` (arguments go to `install.sh`). It refuses
root, installs git (apt, dnf or brew), clones to `~/outpost`
(`OUTPOST_HOME`) or reuses that clone (a new clone is reset to the newest
release tag), and `exec`s `install.sh` with `/dev/tty` as stdin. All of it
is in `main()`, so a cut-off download runs nothing.

### install.sh

`[--advanced] [--yes] [--build] [--no-cache] [--plain] [--verbose] [--ssh]
[--processes]`. Idempotent, five steps, as few questions as possible:

1. **System check**: offers to install Podman and a compose backend
   (`ensure_podman`: apt or dnf; Homebrew and the Podman machine on
   macOS), creates `.env` from `.env.example`, adopts old `apps/*`
   installs (`migrate_old_apps`), detects the vcio device, Podman's
   storage root and socket (enables `podman.socket`). A first run checks,
   before any question, what would fail later (`install_preflight`:
   64-bit, about 2 GB free, `ghcr.io` reachable).
2. **Storage**: on a first run (or `--advanced`; never with `--yes`,
   `--large-data-dir`, `OUTPOST_HOST_HELPERS=external` or with the data on a drive
   already), and only while a usable USB drive is plugged in: whether
   maps, books and files go on it. The drive chosen
   (`install_choose_drive`, `drive_list` in `lib/drive.sh`: USB only,
   never the system's disk) is mounted with sudo by
   `host/usb-storage/install-usb-storage.sh` (fstab by UUID and a udev
   rule) and becomes `INSTALL_LARGE_DATA_DIR` (`<mount point>/outpost`).
3. **Modules**: which ones to install (checkboxes, the current choice as
   default), then which features are on (`install_choose_features`, the
   `"switchable": true` screens, all on by default; first run and
   `--advanced` only). `install_apply_features` writes them to
   `modules.json` once the data folder is set, through core's API while it
   runs.
4. **Data folder** (`OUTPOST_DATA_DIR`, the default without a question on
   a first run; `storage_configure` puts every `*_DIR` in it under its
   default name and moves existing data), then each module's configure
   hook, SSH, then `install_root_tasks`.
5. A summary, `get_images`, the post-build hooks, `ensure_linger`,
   `autostart_enable`, then `exec start.sh`.

`--advanced` adds the port, `BIND_ADDRESS`, a folder per `*_DIR` and a
confirmation before installing; otherwise the defaults (8080, every
device) are used without asking. Accounts are not asked: the first visit
to the web app creates the admin.

**Root work is batched.** A step that needs root never runs `sudo` on the
spot: it queues a function with `root_task FUNCTION LABEL LATER`
(`lib/install.sh`; the function reads its inputs when it runs, from `.env`
or a global set when queued). `install_root_tasks`, at the end of step 4,
lists them, confirms once and runs them after `sudo_begin`
(`lib/common.sh`: asks for the password once and keeps sudo's timestamp
fresh until the script ends; Podman's install and a drive's mount, which
can't wait, call it first). Declined, it prints each LATER command. With
`--yes` only what was asked for explicitly is queued (`--ssh`, lingering)
and run without a question.

### Images

`lib/images.sh`. Compose names the images
`$OUTPOST_REGISTRY/outpost-<service>:$OUTPOST_TAG`, the tag being
`sha-<commit>` of the checkout (`images_init` in `lib/common.sh`, run by
`compose`), or `sha-<commit>-local` with local changes. CI
(`.github/workflows/images.yml`) publishes amd64 and arm64 images of every
commit on main and every tag, each signed with cosign (keyless).

`get_images` pulls each one (`podman pull`: podman-compose skips services
with a `build:`) and builds only what is missing, or everything with
`--build`, `OUTPOST_BUILD=true` or local changes. With cosign on the host
(`OUTPOST_VERIFY_IMAGES=auto`) it verifies the signature first and pulls
the signed digest (`pull_image`); a failed check builds the image instead.
`start.sh` then removes images of other versions (`remove_old_images`).

### start.sh

`[--build] [--no-cache] [--boot]`. Requires `.env` and never prompts.

- Checks every `*_DIR` exists (`active_dir_vars`; with `--boot` it waits up
  to 2 minutes for a drive to mount); `ensure_core_dirs` creates the
  folders core mounts for modules that aren't installed.
- `get_images` (core and the installed modules with a container:
  `container_modules`), `compose up -d --no-start --force-recreate` for
  those modules, removes containers of modules no longer installed and
  the containers and images of retired modules and of modules core now
  serves (`retired_modules`, `has_container` in `lib/modules.sh`), then
  `compose up -d --force-recreate core` (core starts the modules).
  `--force-recreate` is required: podman-compose only replaces a
  container when the compose config changed, not the image.
- On macOS it starts the Podman machine if needed and forwards `PORT`
  from the Mac into it (`macos_expose_port`).
- Waits until core answers, then prints the local and LAN addresses. The
  steps' output goes to `start.log` (or `install.log` when run by
  `install.sh`).
- `--boot` (`outpost.service`) only `podman start`s the existing core
  container; without one it does a full start.

### stop.sh

Stops the running `outpost-*` containers, core first (so it can't start a
module meanwhile), with plain `podman stop`: nothing is removed and
`modules.json` is untouched, so `./start.sh` restores the same state.
Needs no `.env`; on macOS a stopped machine counts as stopped.

### update.sh

`[--check] [--yes] [--clean] [--rebuild]`. Installs the newest **release**,
never the head of `main`.

- Requires `.env` and a git clone on a branch with an upstream and no
  local changes to tracked files.
- Fetches with tags, takes the highest `v<version>` tag without a
  pre-release suffix (`latest_release` in `lib/update.sh`), shows the
  incoming commits and touched modules, asks (default yes), and checks
  the tag's signature against `.github/release-signers` of the installed
  version (`verify_release`; warns while it lists no key).
- `git merge --ff-only <tag commit>` (a checkout already past the newest
  release is left alone), then runs the **new** `update.sh`
  (`--apply <old commit>`), so a changed update procedure applies to the
  same run. That half lists settings new in `.env.example` and `exec`s
  the new `install.sh --yes` (`--no-cache` with `--clean`), which keeps
  every answer, places new `*_DIR`s in the data folder and gets the new
  images.
- Never discards local commits or changes; it prints the
  `git reset --hard <old> && ./start.sh` way back.

### manage.sh

`status`, `start|stop <module>` (through core's API, so the module gates
and `modules.json` stay right), `logs [module]`, `autostart
on|off|status`, `ssh on|off|status`, `storage setup|status`, `users`
(accounts and roles), `users reset-password NAME` (hidden prompt twice,
logs the account out everywhere: the way back from a forgotten admin
password), `backup`, `restore`, `tui`, and `<module> <cmd>`.

### uninstall.sh

`[--purge] [--yes]`. Works with or without `.env` and without Podman.
Shows what it will do and asks once (default no).

- Always removes the containers (`compose down` plus any `outpost-*` left)
  and the images, and `outpost.service`.
- Every `*_DIR` is **kept by default**, shown with its size and deleted
  only after its own confirmation (or `--purge`). Never `/`, `$HOME`,
  system or top-level folders, a drive's root (`df`), a drive folder under
  `/media`, `/mnt` or `/Volumes`, or anything containing the checkout
  (`safe_data_path`).
- `.env` is removed only when all data was deleted (a missing folder
  counts as kept: the drive may just be unplugged).
- Doesn't touch Podman, `podman-restart.service`, lingering or
  `podman.socket`.

## Header

Every script starts the same way:

```bash
#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"
ROOT_DIR="$SCRIPT_DIR"

source "$ROOT_DIR/lib/common.sh"
```

`lib/common.sh` loads `lib/platform.sh` and `lib/ui.sh` itself. Source the
other `lib/` files the script needs after it, and call `load_module_hooks`
to load every `lib/modules/*.sh`.

## Logging

```bash
log_info "Building images"     # [info] in blue
log_warn "SSD not mounted"     # [warn] in yellow
log_error "Run ./install.sh first."   # [error] in red, on stderr
log_ok "core is up"            # a green check mark
```

## Prompts: lib/ui.sh

Interactive input goes through `lib/ui.sh`. It draws on stderr, so prompts
work inside `$(...)`, and it needs no dependencies.

| Function | Use |
|---|---|
| `ui_input QUESTION DEFAULT [VALIDATOR]` | Text; Enter keeps the default. The validator is a function that prints why an answer is wrong and returns non-zero. |
| `ui_confirm QUESTION y\|n` | Yes or no; returns 0 for yes. |
| `ui_select QUESTION DEFAULT ITEM...` | One of a list; each item is `"value\|label\|hint"`. |
| `ui_secret QUESTION` | Hidden input, for a password. Fails with `--yes` (someone has to type it). |
| `ui_multiselect QUESTION ITEM...` | Several of a list; items are `"value\|label\|hint\|on"`. The answer is the chosen values, comma separated. |
| `ui_run MESSAGE COMMAND [ARGS...]` | Run a long step with a spinner and its latest output line; the full output goes to `UI_LOG`, the end of it is shown on failure. |
| `ui_banner`, `ui_step N TOTAL TITLE`, `ui_note TEXT` | Headings and dimmed explanations. |

The answer of `ui_input`, `ui_secret`, `ui_select` and `ui_multiselect` is left in the
global `UI_REPLY` (Bash 3.2 has no namerefs). Read it right after the call:

```bash
ui_input "Port for the web app" "$port" valid_port
set_env PORT "$UI_REPLY"
```

Environment switches, set by the scripts' flags:

| Variable | Effect |
|---|---|
| `UI_PLAIN=true` | Line-by-line `read` prompts instead of menus (also used without a terminal) |
| `UI_ASSUME_YES=true` | Never ask; every prompt takes its default (`--yes`) |
| `UI_VERBOSE=true` | `ui_run` streams the output instead of a spinner (`--verbose`) |
| `UI_LOG=FILE` | Where `ui_run` writes the output (`install.log`, `start.log`) |

`uninstall.sh` is the exception: it is self-contained, uses plain
`read -r -p` prompts and works without `.env` and without Podman.

## Portability: macOS Bash 3.2

macOS ships Bash 3.2 and BSD tools. Therefore:

- No `mapfile` or `readarray`: use `read_lines NAME COMMAND` from
  `lib/platform.sh`.
- No associative arrays (`declare -A`) and no namerefs: use plain functions
  or globals like `UI_REPLY`.
- No `sed -i` (GNU and BSD differ): `set_env` uses `awk` and a temp file.
- No GNU-only flags of `stat`, `df` or `sed`: use the helpers
  (`file_group`, `free_space`) or flags both versions know.
- Test `is_macos` for what differs: Podman runs in a Podman machine, USB
  devices can't be passed through, and `start.sh` forwards `PORT` into the
  VM.

## Compose

Every compose call goes through `compose` in `lib/common.sh`:

```bash
compose up -d --no-start --force-recreate maps
```

It adds `-p outpost -f compose.yml --env-file .env`, plus
`compose.macos.yml` on a Mac. It prefers `podman compose` and falls back to
`podman-compose` (always `podman-compose` on macOS). Never call `docker`,
`docker-compose` or `podman-compose` directly.

## .env

- Only `install.sh` writes `.env`, with `set_env KEY VALUE` (replaces or
  appends; any character is fine in the value). `start.sh` and `manage.sh`
  only read it (`get_env KEY`, `load_env`). `update.sh` never writes it.
- `start.sh` requires `.env` and never prompts:
  `log_error "Run ./install.sh first."`.
- A new setting goes into `.env.example` and gets a default in
  `compose.yml`, so existing installs work without it.

## Hooks

Module hooks live in `lib/modules/<name>.sh`, named `<name>_<hook>` with
dashes turned into underscores. `run_hook` calls them and returns 127 when a
module has none.

| Hook | Called by |
|---|---|
| `<name>_configure` | `install.sh`, every run while installed, after the data folders are set |
| `<name>_post_build` | `install.sh`, once the images are there |
| `<name>_post_start` | `install.sh`, last, after `start.sh`: what may cut the connection (Network: switching the hotspot) |
| `<name>_manage` / `<name>_usage` | `./manage.sh <name> <cmd>`; return 2 for an unknown command |

A configure hook does not ask for data directories: `storage_configure`
has already set every `*_DIR` in the manifest's `dirs` (inside the data
folder, or one by one with `--advanced`). It asks only what the module
cannot run without, and anything optional only with `--advanced`:

```bash
radio_configure() {
  mkdir -p "$(get_env RADIO_DATA_DIR)/recordings"
  if [[ "${INSTALL_ADVANCED:-}" == true ]]; then
    ui_input "Radio: PIN for recording (empty = none)" "$(get_env RADIO_PIN)"
    set_env RADIO_PIN "$UI_REPLY"
  fi
}
```

## Safety rules

- `install.sh` is idempotent: safe to re-run, the current answers are the
  defaults. Keep its questions few: a default and `--advanced` beat a
  prompt.
- Destructive commands confirm first and never silently delete data.
- `uninstall.sh` keeps every `*_DIR` unless each is confirmed (or
  `--purge`), and never deletes `/`, `$HOME`, mount roots or anything
  containing the checkout.
- Module start and stop go through core (`core_api`), so the web app's
  state stays right. `core_api` sends the local admin token from
  `CORE_DATA_DIR/cli.token` (written by core at every start) as
  `Authorization: Bearer`, so the scripts need no login; a password in a
  request body goes through stdin, never on the command line.
- `./manage.sh tui` runs the terminal app (`apps/tui`) next to core:
  `podman exec -it` in core's container, or `.runtime`'s Node in process
  mode. It talks HTTPS to `https://127.0.0.1:$PORT`, trusting only
  `CORE_DATA_DIR/tls/ca.crt` (passed as `--ca`), and logs in with an
  account like the browser (not with `cli.token`), so posts and messages
  carry the person's name.
- `./manage.sh users` and `users reset-password NAME` manage accounts
  through the same API (`ui_secret` for the password).
- `./manage.sh backup [--files] [DEST]` (`lib/backup.sh`) asks core for a
  backup (`POST /api/system/backup`), waits for it and copies the file core
  wrote in `CORE_DATA_DIR/backup/`. `./manage.sh restore FILE` needs no
  API: it stops Outpost, puts the zip at `CORE_DATA_DIR/restore/pending.zip`
  and starts it again; core applies it at its start
  (`applyPendingRestore`, before any store loads) and writes
  `restore/result.json`, which the script reports.
- Every installer has an uninstaller that reverses it, also for host
  utilities like `host/wifi`.
