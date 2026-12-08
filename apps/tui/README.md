# Outpost TUI

Outpost in the terminal, for an SSH session on the Pi: the same accounts,
data and live updates as the web app, through core's API.

```sh
./manage.sh tui        # on the OS image: sudo outpost tui
```

It asks for an account and its password, and logs out when you quit.

| Key | Where | What it does |
|---|---|---|
| `1`-`7`, Tab | everywhere | switch screens |
| `q`, Ctrl+C | everywhere | quit (Ctrl+C also while typing) |
| ↑ ↓ (`k` `j`), PgUp PgDn | lists | move |

| Screen | Shows | Keys |
|---|---|---|
| Home | what needs a look, the system's checks, the log | |
| Board | posts, pinned first, done last; the selected post's text | `n` new, `d` done / open again, `D` delete (yours, or as an admin), `p` pin (admins) |
| Chat | Everyone and private conversations, unread counts | Enter opens; type and Enter sends; Esc back |
| Supplies | the stock with expiry and water days | `+` `-` quantity, `a` add, `D` delete (admins) |
| Missions | missions by status; Enter: objective and checklist | `n` new, Space tick, `a` add item, `s` next status, Esc back |
| Modules | optional modules and features, their state | `s` start / turn on, `x` stop / turn off (admins) |
| Admin | admins only: a menu of sections, Enter opens one, Esc comes back | see below |

A screen whose feature an admin turned off (Config) is left out.

### Admin (admins only)

| Section | Shows | Keys |
|---|---|---|
| Users | the accounts and their roles | `n` new, `p` password, `r` role, Enter: the account's logins (`x` log one out, `X` all), `D` delete |
| Activity | the activity log, newest first; older pages load while scrolling | `r` newest |
| Network | the hotspot, the Wi-Fi settings, the devices on the hotspot (only with the Network module) | `w` Wi-Fi settings, `s` scan, `b` block / unblock, `N` name, `f` forget |
| Sync | this outpost's name, its pairing code, paired and nearby outposts, the running sync | `R` rename, `c` new code, `C` withdraw it, `a` pair by address (Enter on a nearby one), `s` sync now, `t` automatic, `D` unpair, `x` cancel |
| System | updates and the backup | `u` check, `b` back up, `B` with the shared files |
| Diagnostics | every check, the worst first | Enter details and fix, `r` again |
| Logs | core's and the modules' logs, followed live | Enter follow, ↑↓ PgUp PgDn scroll, `G` follow again, `f` level |

The Wi-Fi settings (hotspot or a Wi-Fi network, interfaces, country) are the
web app's, with the same checks: the form says what happens to existing
connections before it applies, and an SSH session over the Wi-Fi being changed
may drop (the host helper puts the old settings back if the Wi-Fi can't be
joined). Installing an update, restoring a backup and choosing what a paired
outpost gets stay with `./update.sh`, `./manage.sh restore` and the web app. Board,
Chat, Supplies, Missions and Modules update live (Socket.IO).

## How it works

- **Where it runs**: next to core, which it reaches on loopback
  (`https://127.0.0.1:$PORT`). `manage.sh tui` runs it inside core's
  container with `podman exec -it` (core's image carries
  `apps/tui/dist/tui.mjs`), or with `.runtime`'s Node in process mode.
  `--url` or `OUTPOST_URL` point it elsewhere (another port in
  development).
- **HTTPS only**: it refuses an `http://` address, loopback included, so
  the password and the session never travel in plain text. It trusts one
  certificate authority, this outpost's own, read from core's data folder
  (`--ca`, else `OUTPOST_CA`, else `$DATA_DIR/tls/ca.crt`;
  `manage.sh tui` passes `CORE_DATA_DIR/tls/ca.crt`), through
  `tls.setDefaultCACertificates`, so `fetch` and the Socket.IO WebSocket
  both check core's certificate against it (it names `localhost` and
  `127.0.0.1`). With `TLS=false` in `.env` there is no HTTPS, and
  `manage.sh tui` says so instead of starting.
- **Login**: `POST /api/auth/login` like the browser; the
  `__Secure-outpost_session` cookie is kept in memory only and sent with
  every request and Socket.IO connection (`configureApi` in
  `@outpost/api-client`). Quitting calls `/api/auth/logout`. Every check
  (roles, ownership, CSRF header) is core's, as for the web app.
- **Code**: Ink (React for terminals) with TanStack Query and the
  generated hooks and functions of `@outpost/api-client`. `src/App.tsx`
  is the frame (login, tabs, header, status line), `src/screens/` one file
  per screen (`src/screens/admin/` the Admin sections), `src/ui/` the small widgets (text field, form, list,
  confirm), `src/live.ts` the Socket.IO events.
- **Build**: `build.mjs` (esbuild) bundles everything into one file,
  `dist/tui.mjs`, so neither the image nor process mode needs its
  `node_modules`. Core depends on `@outpost/tui` (a `devDependency`), so
  `turbo run build --filter=@outpost/core` builds it.
- Its texts are English, like the scripts.

## Development

```sh
npm run dev:core                         # core on :8080 (its CA: apps/core/data/tls/ca.crt)
npm run dev:tui                          # builds and starts the TUI against it
npm run dev:tui -- --url https://127.0.0.1:18080 --ca /path/to/data/tls/ca.crt   # another core
```

`dev:tui` trusts the development core's authority (`apps/core/data/tls/ca.crt`).
When `:8080` is an installed Outpost instead (on a Mac: the Podman machine's
core), pass its authority, `CORE_DATA_DIR/tls/ca.crt` of `.env`:

```sh
npm run dev:tui -- --ca "$PWD/data/core/tls/ca.crt"      # from the checkout's root
```
