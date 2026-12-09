# Everyday commands

Three scripts cover daily operation: `start.sh` (re)starts Outpost,
`stop.sh` stops it, and `manage.sh` shows the state, starts and stops
modules, follows logs and runs module commands. `start.sh` and `manage.sh`
need an existing installation (`.env`); without
one they tell you to run `./install.sh` first.

On the [Outpost OS image](../02-installation/05-os-image.md) Outpost
runs as its own account: use `sudo outpost <command>` instead of
`./manage.sh <command>` (and `sudo outpost start|stop` for `./start.sh`
and `./stop.sh`).

## start.sh

```sh
./start.sh              # get the images of this version, recreate every container
./start.sh --build      # build the images on this machine instead of downloading
./start.sh --no-cache   # build every image from scratch
```

Run it after you edit `.env`, after a failed start, or whenever something
seems stuck. It:

1. checks that every data directory exists (see
   [Storage and SSD](../02-installation/02-storage.md#when-the-drive-is-not-there)),
2. gets the images of this version: those already here are used, the
   others downloaded; only what can't be downloaded is built,
3. recreates the container of every installed module without starting it,
4. removes containers of modules no longer in `MODULES` (and the
   containers and images of retired modules),
5. recreates and starts core, which then starts the modules that are
   switched on,
6. waits until the web app answers and prints its address, and, while no
   account exists, a reminder to create the admin account.

A failed download or build stops at step 2: the running containers keep
their old images. Images of earlier versions are removed at the end, to
free the disk. If one module's container cannot be created, the others still start and the module is
listed as "Not available" at the end. The full output goes to `start.log`.

## Start at boot

Outpost starts by itself when the Pi boots and stops cleanly when it shuts
down (a systemd user unit, `outpost.service`, set up by `install.sh`). At
boot it only starts the existing containers, so it is quick, and it waits
up to two minutes for a USB drive to mount.

```sh
./manage.sh autostart status   # does it start at boot?
./manage.sh autostart off      # no: start it with ./start.sh yourself
./manage.sh autostart on       # yes again
```

On a Mac there is no start at boot: run `./start.sh` after a restart.

## stop.sh

```sh
./stop.sh
```

Stops core, then every module. Nothing is removed: containers, images and
data stay, and so do the switches on the home page, so the next
`./start.sh` brings back the same modules. On a Mac it leaves the Podman
machine running (`podman machine stop` stops it too).

## manage.sh

| Command | What it does |
|---|---|
| `./manage.sh status` | Every module: installed or not, and the container's state. |
| `./manage.sh start knowledge` | Switches the Library on, like the switch on the home page. |
| `./manage.sh stop knowledge` | Switches the Library off (stops its `kiwix-serve`). It stays off after a reboot. Maps and Network are on while installed. |
| `./manage.sh logs` | Follows core's log (Ctrl+C to quit). Maps, Library and Network log there too. |
| `./manage.sh tui` | Outpost in this terminal: Home, Board, Chat, Supplies, Missions and Modules (see [below](#outpost-in-the-terminal)). |
| `./manage.sh users` | Lists the accounts and their roles. |
| `./manage.sh users reset-password <name>` | Sets a new password for an account (asked twice, not shown) and logs it out on every device. |
| `./manage.sh autostart on\|off\|status` | Whether Outpost starts when the Pi boots (on by default). |
| `./manage.sh ssh on\|off\|status` | Whether you can log in to the Pi from another computer over SSH (asks for the sudo password; see [SSH](../02-installation/01-install.md#ssh)). Admins switch it on the Config screen too. |
| `./manage.sh ssh setup` | Lets admins switch SSH in the web app and the TUI (installs the switch, sudo). |
| `./manage.sh storage status` | Where maps, books and shared files are: the data folder or a USB drive. |
| `./manage.sh storage setup` | Lets admins put them on a USB drive in the web app (installs the helper, sudo; see [Storage](../02-installation/02-storage.md#choosing-a-drive-in-the-web-app)). |
| `./manage.sh help` | Prints the usage with every module command. |

Module names are the ones in `MODULES`: `maps`, `knowledge`,
`network`. Files, Board, Supplies, Notes, Missions and Sync are part of
core and always on.
Note that the Library module is called `knowledge` here.

`start` and `stop` go through core's API, so the home page shows the same
state and core remembers it at the next boot. They need no login: core
writes a local admin token to `cli.token` in `CORE_DATA_DIR` at every
start, and the script sends it. Core accepts the token only from the Pi
itself (on a Mac, the script runs curl inside the Podman machine for that). If core is not running, they fail with "is core running?"; run
`./start.sh`.

Example output of `status`:

```
MODULE       INSTALLED  STATE
core         yes        Up 2 hours (healthy)
maps         yes        Up 2 hours (healthy)
knowledge    yes        Up 2 hours (healthy)
network      no         -
```

## Accounts

```sh
./manage.sh users                       # list the accounts and their roles
./manage.sh users reset-password admin  # new password for "admin"
```

`reset-password` asks for the new password twice without showing it, and
logs the account out on every device. It is the way back in when the admin
password is forgotten. It needs core to be running and can't be used with
`--yes`. Everything else about accounts happens on the Users screen; see
[Users and login](../03-modules/14-users.md).

## Library commands

These go through core's API, so Outpost must be running. A download runs in
the background; its progress is on the Library screen and in
`./manage.sh logs core`.

| Command | What it does |
|---|---|
| `./manage.sh knowledge list` | Installed books, which are served, what is missing. |
| `./manage.sh knowledge sync` | Downloads missing books of your selection (choose them on the Library screen). |
| `./manage.sh knowledge update` | Downloads newer versions of your books. Old versions are kept but no longer served. |
| `./manage.sh knowledge prune` | Deletes outdated and unselected book files. Shows the list and asks first. |

## Assistant models

The Assistant uses the Ollama installed on the Pi, so its models are
managed with Ollama's own command. See [Assistant](../03-modules/18-assistant.md).

| Command | What it does |
|---|---|
| `ollama list` | The models, with their size. |
| `ollama pull MODEL` | Downloads a model (needs internet), e.g. `qwen2.5:1.5b`. |
| `ollama rm MODEL` | Deletes a model. |
| `ollama ps` | The model in memory right now. |

Maps has no commands of their own; everything happens in the
web app.

## Changing settings

| To change | Do this |
|---|---|
| Modules installed | `./install.sh` |
| A data directory | `./install.sh` (moves the data along) |
| Port, access | `./install.sh --advanced`, or edit `.env` and run `./start.sh` |
| Accounts, passwords, roles | The Users screen in the web app; a forgotten password: `./manage.sh users reset-password <name>` |
| Anything else in `.env` | Edit `.env`, then `./start.sh` |

## See also

- [Updating](02-updating.md)
- [Troubleshooting](05-troubleshooting.md)
- [Settings](../05-reference/01-settings.md)
- [Logs](../03-modules/06-logs.md)

## Outpost in the terminal

```sh
./manage.sh tui        # on the OS image: sudo outpost tui
```

Over SSH on the Pi (`ssh -t` if you pass the command along), the TUI shows
Outpost without a browser: what needs a look, the board, the chat, the
supplies, the missions and the modules. Log in with your account, the same
as in the web app; you can do what your account may do there. Quitting
(`q` or Ctrl+C) logs you out. It talks to Outpost over HTTPS only and
checks Outpost's certificate against this outpost's own certificate
authority, so it does not start while HTTPS is switched off (`TLS=false`
in `.env`).

Switch screens with `1` to `7` or Tab, move in lists with the arrow keys.
The bottom line of each screen lists its keys, for example `n` for a new
post, `+` and `-` for a supply's quantity, or Space to tick a mission's
checklist item. Board, Chat, Supplies, Missions and Modules update live
while you look at them.

Admins also get an **Admin** screen with the admin's tasks: accounts
(new, role, password, logging out devices), the activity log, the network
(the hotspot, the Wi-Fi settings, blocking devices), sync with other
outposts (pairing, sync now), updates and backups, diagnostics and the
logs. Changing the Wi-Fi settings over SSH can drop your session if it runs
over that Wi-Fi: the form says what will happen before it applies.

Notes, Maps, the Library, Settings and a peer's sync profile are in the web
app only.

