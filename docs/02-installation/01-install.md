# Install

## Requirements

- A Raspberry Pi (64-bit Raspberry Pi OS) or another Linux machine, with
  internet access during the installation. See
  [Hardware](../01-overview/02-hardware.md).
- Optional: an SSD for maps, books and shared files.

Everything else (git, Podman, a compose backend) the installer offers to
install for you. No internet at the device? Copy Outpost from one that
runs, with an [install package](#from-an-install-package). Outpost can
also run without Podman, see [Without containers](#without-containers).

Run everything as your normal user, not as root. Outpost uses rootless
Podman and needs `sudo` only for what has to run as root (installing
packages, mounting a drive, the small host helpers, lingering). It asks for
your sudo password at most once per run.

## Prepare the Raspberry Pi

Outpost installs on Raspberry Pi OS, set up the usual way:

1. Install **Raspberry Pi Imager** on a computer
   ([raspberrypi.com/software](https://www.raspberrypi.com/software/)).
2. Choose your Pi model, then **Raspberry Pi OS Lite (64-bit)** (under
   *Raspberry Pi OS (other)*; the desktop version works too, it just uses
   more memory), and the microSD card or SSD to write to.
3. In the settings Imager offers before writing (*Edit settings*):
   - a **host name** (e.g. `outpost`: the Pi is then `outpost.local`),
   - a **user name and password** (the account Outpost runs as),
   - your **Wi-Fi** and its country, unless the Pi uses a network cable,
   - under *Services*, **Enable SSH** (with a password or your key).
4. Write the card, put it into the Pi and start it. After a minute or two
   it is on your network.
5. Log in from your computer: `ssh <user>@outpost.local` (or the Pi's IP
   address, which your router shows).

Then run the one command below on the Pi. The Pi needs internet while
Outpost installs; afterwards it doesn't.

## One command

```sh
curl -fsSL https://raw.githubusercontent.com/faebeee/outpost/main/get.sh | bash
```

This installs git if it is missing, downloads Outpost to `~/outpost` and
starts the installer there. To put it somewhere else, set `OUTPOST_HOME`:

```sh
curl -fsSL https://raw.githubusercontent.com/faebeee/outpost/main/get.sh | OUTPOST_HOME=/opt/outpost bash
```

To check the installer before running it, take it from the newest
release, where it comes with its checksum:

```sh
curl -fsSLO https://github.com/faebeee/outpost/releases/latest/download/get.sh
curl -fsSLO https://github.com/faebeee/outpost/releases/latest/download/get.sh.sha256
sha256sum -c get.sh.sha256 && less get.sh && bash get.sh
```

If you prefer to do it by hand:

```sh
git clone https://github.com/faebeee/outpost.git ~/outpost
cd ~/outpost
./install.sh
```

## What the installer asks

On a first install there are only a few questions:

1. **An external drive?** Only asked when a USB drive is plugged in:
   whether maps, books and shared files should go on it (an SSD is best)
   instead of the SD card. Pick one of the drives listed (name, size, file
   system; *Look again* after plugging in another), or *No* (the default).
   The installer then mounts it, at every boot and whenever it is plugged
   in, and keeps those folders in `outpost` on it; accounts and settings
   stay in the data folder. exFAT, FAT32, NTFS, ext4, XFS and Btrfs work;
   the disk the Pi starts from is not offered. Without a drive plugged in
   there is no question: an admin can move the data to a drive later in
   the web app. Linux only; see
   [Storage and SSD](02-storage.md#a-drive-at-install).
2. **Which modules?** A checkbox list: Maps, Library, Network and
   [Translate](../03-modules/23-translate.md). If
   [Ollama](../03-modules/18-assistant.md) is installed on the Pi, it
   also asks whether to use it for the Assistant.
   System, Logs, Info, Settings, Config, Setup, Backup, Diagnostics,
   Users, Connect and Sync are always included.
3. **Which features?** A checkbox list of the features: Files, Board,
   Supplies, Notes, Missions and Chat, all on by default. Untick the ones
   this outpost doesn't need. These are the same switches as on the
   [Config](../03-modules/21-config.md#features) screen, where admins turn
   them on and off later. `./install.sh --advanced` asks again, showing the
   current choice.
4. **SSH** (first install only, when SSH is off): whether to turn it on,
   so you can log in to the Pi from another computer (see [SSH](#ssh)).
5. **One confirmation for what needs root.** The installer lists what it
   would set up as root, for example the Network module's helpers, the
   SSH switch, the drive choice in the web app and the start at boot, and
   asks once. Answer yes and it asks for your sudo password once (or not
   at all, if sudo already has it) and sets up all of them. Answer no and
   it prints the command for each one, to run later.

Everything else uses defaults: the data folder (`~/outpost/data`; run
`./install.sh` again to move it, see [Storage and SSD](02-storage.md)),
port `8080`, every device on the network may open Outpost, and the
hotspot stays as it is (admins switch it in the web app, Network > Wi-Fi).
`./install.sh --advanced` asks for those too (see [Options](#options)).

Before the first question, a first install checks what would make it fail
later: a 32-bit system (Outpost needs a 64-bit OS), less than about 2 GB
free, or no connection to the server the images come from (`ghcr.io`).

## What it does

The installer runs five steps and shows each with a progress line:

1. **System check.** Offers to install Podman and the compose backend if
   they are missing, creates `.env`, and detects the Pi's firmware device
   (for voltage readings) and Podman's API socket, and offers SSH.
2. **Storage.** The external drive from above, mounted.
3. **Modules.** Your choice from above.
4. **Data and settings.** The data folder, the module settings, SSH, and
   then everything that needs root, after one confirmation.
5. **Download and start.** Downloads the ready-made container images for
   this version (a few minutes), runs one-off setup (Maps fetches its
   fonts and sprites), makes Outpost **start by itself when the Pi boots**,
   and starts it.

The images are built for 64-bit Raspberry Pis and PCs (arm64 and amd64)
and published for every version. If there are none for your version (for
example on a fork, or with local changes), the installer builds them on
the Pi instead. That takes 10 to 30 minutes the first time.

## Options

| Option | Effect |
|---|---|
| `--advanced` | Also asks for the port, who may open Outpost (every device, or only this machine) and a separate folder for each kind of data. Shows a summary and asks before installing. |
| `--yes` | Asks nothing: keeps the current answers (the defaults on a first run). |
| `--build` | Builds the images on this machine instead of downloading them. |
| `--no-cache` | Builds them from scratch (implies `--build`). |
| `--plain` | Line-by-line prompts instead of menus. Used automatically without a terminal. |
| `--verbose` | Shows the download and build output instead of a progress line. |
| `--processes` | Runs Outpost without containers (see below). Kept in `.env` (`OUTPOST_RUNTIME`). |
| `--containers` | Back to containers (the default). |
| `--ssh` | Turns on SSH without asking (see [SSH](#ssh)). |
| `--large-data-dir=DIR` | Puts maps, books and shared files in `DIR` (for example a drive's `<mount point>/outpost`) and the rest in the data folder, without the drive question; `--large-data-dir=none` moves them back into the data folder. This is what the Storage card on the [Config](../03-modules/21-config.md#storage) screen runs. |
| `--help` | Prints the usage. |

Short forms: `-a` (`--advanced`), `-y` (`--yes`), `-v` (`--verbose`),
`-h` (`--help`).

With the one-line install, pass options after `bash -s --`:

```sh
curl -fsSL https://raw.githubusercontent.com/faebeee/outpost/main/get.sh | bash -s -- --advanced
```

`get.sh` itself reads two variables: `OUTPOST_HOME` (where the clone
goes, `~/outpost` by default) and `OUTPOST_REPO` (the Git URL to clone,
for a fork). Run as root it refuses: use your normal user.

## SSH

SSH lets you log in to the Pi from another computer
(`ssh <user>@<pi address>`) with one of the Pi's own system accounts, not an
Outpost account. Once its switch is set up, **admins turn SSH on and off
in the app**: on the Config screen of the web app, or in the TUI under
Admin > System (key `s`). The switch is a small helper that runs as root
(`host/ssh`): Outpost itself can't start or stop system services, so it
asks the helper, which switches SSH within a few seconds. Every switch is
in the activity log.

On a first install (and with `--advanced`) the installer asks:

| Answer | What happens |
|---|---|
| Off for now (default) | Sets up the switch; SSH stays off until an admin turns it on. |
| On now | Sets up the switch and turns SSH on, now and at every boot. |
| Off | Nothing. `./manage.sh ssh setup` or `./manage.sh ssh on` later. |

When SSH is on already (you are probably installing over it), there is no
question: the installer sets up the switch. `--ssh` turns it on without
asking; `--yes` never asks. Setting up the switch installs the OpenSSH
server if it is missing (that needs internet once); it is part of the one
confirmation for what needs root. From the Pi's terminal:

```sh
./manage.sh ssh status   # on or off, how to log in, switchable in the app?
./manage.sh ssh setup    # let admins switch it in the app (SSH stays as it is)
./manage.sh ssh on       # turn it on (sets up the switch too)
./manage.sh ssh off      # turn it off (the package stays)
```

Anyone on the network, the hotspot included, who knows the password of
one of the Pi's system accounts can log in while SSH is on, so give those
accounts strong passwords (or use SSH keys). Switching SSH off keeps the
sessions that are open. `./uninstall.sh` leaves SSH and its switch as they
are; `sudo host/ssh/uninstall-ssh.sh` removes the switch. Move the data
folder? Run `./manage.sh ssh setup` again. On a Mac, SSH is Remote Login
in System Settings; the installer doesn't ask there.

## Without containers

Outpost normally runs in Podman. On a machine where Podman can't be
installed, it can run **without containers**: core then runs as a plain
program. On a first install without Podman the installer asks; otherwise:

```sh
./install.sh --processes
```

What changes:

- The installer downloads its own Node.js and the tools the modules need
  (`pmtiles`, `kiwix-serve`) into `.runtime/` in the project folder, each
  checked against the checksum in `tools.lock`. For a release it then
  downloads Outpost's ready-made build (about 12 MB, attached to the
  GitHub Release, checked against its checksum and, with cosign installed,
  its signature); otherwise (local changes, a fork, `OUTPOST_BUILD=true`)
  it builds Outpost on this machine (a few minutes on a Pi). Nothing is
  installed system-wide.
- A systemd user unit (`outpost.service`) runs core and restarts it after
  a crash; `./manage.sh autostart on|off` decides whether it starts at boot.
  Where systemd allows it, the unit keeps core away from the rest of the
  system: everything read only except the data folders. Without a systemd
  user manager (macOS, some containers) `./start.sh` runs core in the
  background instead (`.runtime/core.pid`, log in `.runtime/core.log`), and
  nothing restarts it after a crash or a reboot.
- `./start.sh`, `./stop.sh`, `./update.sh` and `./manage.sh` work as before;
  `./manage.sh logs` follows core's log.
- The data folders stay the same. Switching (`--processes` or
  `--containers`) keeps everything; `./start.sh` stops what ran before (the
  core container is stopped, not removed).

The price is the container's isolation: core runs with your user's rights,
and so does the Library's `kiwix-serve`. Prefer containers where you can.
It needs 64-bit Linux (or macOS for development), `curl` and `tar`.

## From an install package

An Outpost that runs can make an **install package** for another device:
[Backup](../03-modules/22-backup.md#install-on-another-device) screen, card **Install on another device** (admins). It is a zip of
the project without any data, plus what installing would download, so the
new device needs no internet. The new device needs the same processor type.

1. Copy the zip to the new device (USB stick, network share) and unpack it
   as your normal user:

   ```sh
   unzip outpost-*.zip -d ~/outpost
   cd ~/outpost
   ./install.sh
   ```

2. The installer asks which modules and where the data goes, like any
   first install, and then creates its own accounts, certificate and
   identity. Nothing of the first device comes along
   except the program.

What the installer takes from the package:

- **Made in containers:** the core image (`images/outpost-core.tar`, loaded
  with `podman load` instead of downloaded). Podman itself must be
  installed on the new device (`sudo apt-get install podman
  podman-compose`, which needs internet once), or install without
  containers: `./install.sh --processes` (that needs internet to build).
- **Made without containers:** Node.js, the tools and the built app: the
  installer uses them as they are and runs without containers, nothing is
  downloaded.
- **The map fonts and sprites** (`offline/maps-assets/`), copied into the
  maps folder, so maps show their labels without internet.
- **The git history**, so `./update.sh` works there later (it needs
  internet then); git itself is not needed for the install.

`INSTALL-OFFLINE.txt` in the package says the same. Map regions and books
are not inside: download them on the new device, or share them with
[Sync](../03-modules/15-sync.md).

## install.log

The full output of every step (downloads, builds) goes to `install.log` in
the project folder. The file is overwritten on each run. When a step fails,
the installer shows the last lines and the path of the log. A failed
download or build starts nothing: fix the error and re-run `./install.sh`.

## First start

At the end, the installer starts Outpost and waits until the web app
answers. It prints the addresses:

```
✔ Outpost is up and running!
  Local:   http://localhost:8080
  LAN:     http://192.168.1.20:8080
```

Open the LAN address in a browser on any device on the same network:
`http://<pi>:8080`, where `<pi>` is the Pi's IP address or host name.

**Create the admin account** right away. The installer reminds you:

```
[info] First run: open Outpost in a browser now and create the admin account
[info] (whoever opens it first becomes its admin).
```

The first visit shows `Welcome` and `Create the admin account`: choose a
user name (`admin` by default) and a password of at least 8 characters.
No code is asked for, so whoever opens Outpost first becomes its admin:
do it before others on the network do. Add accounts for everyone else on
the Users screen. See
[Users and login](../03-modules/14-users.md).

From now on Outpost starts by itself whenever the Pi boots, and stops
cleanly when it shuts down. `./manage.sh autostart off` turns that off.

After logging in, the home page lists every installed module. Next steps:

- **Setup** (admin bar): download map regions, books and translation
  languages. See [Setup](../03-modules/24-setup.md).

## Re-running install.sh

`install.sh` is safe to run again at any time, also through the one-line
command. Use it to:

- add or remove modules,
- move the data to another disk: answer the data question with the new
  folder and the existing data is moved there,
- change the port or access (`./install.sh --advanced`).

Settings that `install.sh` does not ask about can be edited in `.env`
directly; run `./start.sh` afterwards. See
[Settings](../05-reference/01-settings.md).

## Upgrading from the per-app layout

Older versions of Outpost had one stack per app under `apps/<name>/`, each
with its own `.env`. After `git pull`, run `./install.sh` once. For every
`apps/<name>/.env` it finds, it:

1. copies the settings into the new `.env`, including the data locations,
   so nothing has to be downloaded again,
2. marks the module as installed,
3. removes the old containers and images,
4. renames the old file to `apps/<name>/.env.migrated`.

The data stays where it is; data folders set by hand are left where they
are (`./install.sh --advanced` moves them one by one).

## See also

- [Storage and SSD](02-storage.md)
- [Everyday commands](../04-operations/01-everyday-commands.md)
- [Troubleshooting](../04-operations/05-troubleshooting.md)
