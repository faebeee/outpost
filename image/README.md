# Outpost OS image

`image/` builds the **Outpost OS image**: Raspberry Pi OS Lite (64-bit) with
Outpost and everything its install needs already on it, so a new device
installs Outpost at its first start **without internet**. User guide:
[docs/02-installation/05-os-image.md](../docs/02-installation/05-os-image.md).
CI builds one **only for releases** (`.github/workflows/os-image.yml`,
called by `images.yml` after the GitHub Release of a `v*` tag) and
attaches it to the release; never per push. To try a change on a Pi,
build it on your computer with `image/build-local.sh` (below). A run
started by hand (Actions > os-image > Run workflow) builds the chosen
branch's image as the run's artifact `outpost-os-<commit>` (kept 3 days,
attached to no release). GitHub delivers an artifact as a `.zip`:
**unzip it first** and give Imager the `.img.xz` inside; Imager would
write the still-compressed `.img.xz` in a zip to the card as it is (no
partitions: "Operating system did not mount FAT32 partition").

```sh
sudo image/build-image.sh            # -> image/out/outpost-os-<version>-<commit>-arm64.img.xz
sudo image/build-image.sh --help     # --ref, --repo, --out, --work, --no-compress, ...
```

**To try a change without CI**, `image/build-local.sh` builds the image on
your computer from the checkout **as it is**, uncommitted changes and new
files included:

```sh
image/build-local.sh                 # -> image/out/outpost-os-<version>-<snapshot>-arm64.img
image/build-local.sh --xz            # compressed, as CI makes it
image/build-local.sh --committed     # HEAD only, without local changes
```

It commits the working tree into a snapshot on top of `HEAD` with a
temporary index (your branch, index and files stay as they are), keeps it
as `refs/outpost-image/local` (replaced by the next build) and passes it to
`build-image.sh --ref`, which hands a commit on no branch to the image's
clone as `refs/outpost/image` (removed there after the checkout). On Linux
it runs `build-image.sh` with sudo. On macOS it runs it in a privileged
Debian container (`localhost/outpost-image-builder`, made once) in the
Podman machine, which must be rootful for loop devices (`podman machine
stop && podman machine set --rootful && podman machine start`); the build
happens inside the container, the base image is cached in `image/.cache/`.
The result is a plain `.img` by default (no xz: faster, Imager writes it
as it is).

Linux, as root. On arm64 (a Pi, an arm64 runner, Podman on an Apple
silicon Mac: a `--privileged` Debian container with `-v /dev:/dev`) it runs
natively in about 15 minutes. Elsewhere it needs QEMU's aarch64 emulation
(`qemu-user-static`, `binfmt-support`) and takes much longer. Needs about
10 GB in `--work` (a loop device: a local disk, not a shared folder).

## Files

```
image.lock                 base image (URL, SHA-256), map fonts (commit, SHA-256), apt packages
build-image.sh             host side: download, unpack, grow, mount, chroot, check, shrink, xz
chroot-setup.sh            in the image (root, online): packages, the outpost account,
                           the checkout, the first start, the outpost command
prepare-outpost.sh         in the image (outpost): Node, every module's tools, the build
verify-offline.sh          in the image, network cut off (unshare --net): the first start
                           needs nothing from the internet
files/outpost-firstboot    -> /usr/local/sbin: the first start (root)
files/outpost-firstboot.service -> /etc/systemd/system, enabled
files/outpost              -> /usr/local/bin: Outpost's scripts as the outpost account
files/outpost.conf         -> the boot partition: settings for the first start
build-local.sh             on your computer: build-image.sh on the checkout as it is
                           (macOS: in the Podman machine), to test without CI
```

## How it works

**Build** (`build-image.sh`): the pinned base image is downloaded once
into `image/.cache/` and checked against its SHA-256 (as are the map
fonts). It is unpacked into `image/.work/`, its root partition grown by
`--extra-mb`, and both partitions mounted (`/boot/firmware` too). Then
`chroot-setup.sh` runs in it:

- `APT_PACKAGES` from `image.lock`: everything `install.sh`, the Network
  module (`iw`, `ieee-data`) and the host helpers (`nftables`, `avahi`)
  would otherwise install with apt at the first start.
- The account `outpost` (uid 2000+, no password, no login shell, group
  `video` for the firmware interface). Imager's login account keeps uid
  1000.
- `/home/outpost/outpost`: a clone of the commit with its history and
  tags, on `main` with `origin/main` as upstream and origin `--repo`,
  like `get.sh` makes it, so `update.sh` works later. The map fonts and
  sprites go to `offline/maps-assets/`, where `maps_configure` copies
  them from (as from an install package).
- `prepare-outpost.sh` as `outpost`: `.runtime/` with Node and **every**
  module's tools (`runtime_install_all_tools`: the modules are chosen on
  the device), then `npm ci` and the build (`runtime_build`, which writes
  `build.stamp`), then `npm prune --omit=dev --no-save`: only the packages
  core runs with stay (about 100 MB instead of 400). The lockfile stays as
  committed, so the build stamp still matches and the first start doesn't
  build again; an update runs a full `npm ci` online.
- The first start's script and service, the `outpost` command,
  `outpost.conf` on the boot partition, `/etc/outpost-image`.

Then `verify-offline.sh` runs in the image **without a network**
(`unshare --net`): every package is installed, and the install's own
functions (`runtime_install_node`, `runtime_install_all_tools`,
`runtime_build`) run with `OUTPOST_OFFLINE_INSTALL=true`, which makes
any download fail (`runtime_offline` in `lib/runtime.sh`). It also checks
that the image has no `.env` and no data folder. A build that would
need the internet on the device fails here.

Finally: `/etc/fake-hwclock.data` set to the build time (a Pi without a
clock starts from it), freed blocks trimmed, the root file system shrunk
to its contents plus 512 MB (Raspberry Pi OS grows it to the card at the
first start), `xz`.

**First start** (`outpost-firstboot`, `outpost-firstboot.service`, until
`/var/lib/outpost-image/firstboot.done` exists; log in
`/var/log/outpost-firstboot.log` and on the console):

1. `outpost.conf` from the boot partition, read with an allow-list of
   keys and every value checked (never sourced).
2. The Wi-Fi country (`raspi-config nonint`, when `outpost.conf` sets one;
   otherwise the Wi-Fi settings in the app ask for it),
   `rfkill unblock wifi` and NetworkManager's Wi-Fi switch on (`nmcli radio
   wifi on`: Raspberry Pi OS ships it off until a country is set).
3. As root, from the checkout's `host/`, before the long install: the
   hotspot fallback (its `/etc/hotspot-fallback.env` from `outpost.conf`
   with `HOTSPOT_MODE=always`; without `HOTSPOT_PASSWORD` an **open**
   hotspot (`HOTSPOT_OPEN=yes`) with the Network module, whose Wi-Fi
   settings then require a password, else a random one; `WIFI_SSID` is kept there
   but not joined), the hotspot name and captive portal. With
   the Network module it notes the networks
   nearby while the radio still can (`/var/lib/outpost-network/networks`);
   then `hotspot-fallback.service` opens the hotspot, whatever Wi-Fi the
   Pi knows. So the hotspot is there while the install runs, and also when
   it fails (the service opens it at every start, retries included).
4. SSH on (`SSH=on`, the default; `ssh.service` enabled and started, host
   keys made), before the install, so a Pi without a screen is reachable
   even when the install fails.
5. Lingering for `outpost` and its systemd user manager.
   (After the install, with the other host helpers: power saving,
   `host/power-save/install-power-save.sh --leds <LEDS>`, unless
   `POWER_SAVE=off`; after an update it is re-installed with its settings.)
6. `.env` from `.env.example` with `OUTPOST_RUNTIME=processes`, `MODULES`,
   `PORT`, `OUTPOST_DATA_DIR`, `NETWORK_IFACE`.
7. `./install.sh --yes --processes` as `outpost`, with
   `OUTPOST_OFFLINE_INSTALL=true` (no download, see above) and
   `OUTPOST_HOST_HELPERS=external` (the Network hooks don't ask for sudo:
   the account has none). Everything it would fetch is there, so it only
   writes `.env`, makes the data folders, copies the map fonts, writes and
   enables `outpost.service` and starts core. Core creates this device's
   accounts file, certificate authority and instance id. Then,
   as root, the storage helper (`host/storage`: admins put maps, books and
   files on a USB drive from the web app; the question comes right after
   the first admin is made), the Network guard, which reports the interfaces and networks
   (`hotspot.json`). The Wi-Fi is not part of the first setup: while
   the hotspot is open, Home's attention list warns admins
   (`network.hotspotOpen`) and links to the Network screen's Wi-Fi card (`WifiCard`,
   `apps/web/src/features/network/WifiSetup.tsx`), which sends the mode
   and the hotspot password to `/api/network/wifi-setup`; core writes `wifi-setup.request` and `hotspot.request` ("wifi"), and
   root's `outpost-network-hotspot.sh` writes the fallback config, runs
   `hotspot-fallback.sh --apply`, or puts the previous config back.
8. The passwords are removed from `outpost.conf`; `outpost-setup.txt` (boot
   partition) and `/etc/issue.d/outpost.issue` (before the console login)
   say where to open Outpost and how to join the hotspot (open, or its
   password if it was made up).

Before `hotspot-fallback.service` starts, its drop-in
(`/etc/systemd/system/hotspot-fallback.service.d/outpost-repair.conf`,
written by `hotspot_helpers`) runs `outpost-firstboot --repair-hotspot`:
once the first start is done, an `/etc/hotspot-fallback.env` without a
single setting (a power cut while it was written) gets the image's
defaults again: the hotspot open with the Network module, else a new
random password (in `outpost-setup.txt`). Every script that writes that
file writes a temporary file, `sync`s it and renames it over the old one,
so a power cut leaves the old or the new file.

At every later start `outpost-banner.service` runs `outpost-firstboot
--report` again (current addresses and hotspot; `agetty --reload`
updates prompts already shown). The banner on
top is `files/outpost-banner` (`/usr/local/share/outpost/banner`, its `#`
lines left out) or `outpost-banner.txt` from the boot partition. After a
login `/etc/update-motd.d/20-outpost` (`files/outpost-motd`) prints the
banner and a short status (`outpost-firstboot --motd`). While the hotspot
runs (`pi-hotspot` active), both show its Wi-Fi QR code
(`WIFI:T:WPA;S:...;P:...;;`, `WIFI:T:nopass;S:...;;` while it is open, drawn by `qrencode` from
`/etc/hotspot-fallback.env`: `-t UTF8` on the console, `-t ANSIUTF8` with
its own colours after a login, for light terminals too). The network
helper (`host/network-guard`) starts `outpost-banner.service` when the
hotspot starts or stops, so the console note follows it.

An admin switches the note before the login off on the System screen
(`/api/system/console`): core writes `{"preLogin":false}` to
`CORE_DATA_DIR/console.json` (not in backups), `outpost-console.path`
(written by `outpost-firstboot` with the absolute folder, again after
`outpost install|update`) starts `outpost-banner.service`, and
`--report` then removes `/etc/issue.d/outpost.issue`. Root takes nothing
from that file but `"preLogin": false`.

A failed first start writes the end of its log to `outpost-setup.txt` and
runs again at the next boot (every step can be repeated).

**Afterwards**: `outpost <command>` (`files/outpost`, via sudo) runs
`manage.sh`, `install.sh`, `update.sh`, `start.sh`, `stop.sh` and
`uninstall.sh` as `outpost` with its user manager, and then, after
`install` and `update`, reinstalls the host helpers as root
(`outpost-firstboot --host-helpers`, keeping their settings). The few
`manage.sh network` commands that need root go straight to the helpers.

## Updating what the image is built from

- **Base image**: the newest folder under
  `https://downloads.raspberrypi.com/raspios_lite_arm64/images/`, its
  `.img.xz` URL and the SHA-256 from the `.sha256` next to it, into
  `image.lock`.
- **Map fonts**: a commit of `protomaps/basemaps-assets` and the SHA-256
  of `https://github.com/protomaps/basemaps-assets/archive/<commit>.tar.gz`.
- **Node, pmtiles, kiwix-tools**: `tools.lock`, as for process mode.
- **A new apt package** the install or a host helper needs: add it to
  `APT_PACKAGES`; `verify-offline.sh` checks every one of them.

## Testing

The offline check runs in every build. To try a built image without a Pi,
boot its root file system in a container with no network: on a Linux
machine (or an arm64 Linux VM) with `systemd-container`:

```sh
sudo losetup --find --show --partscan image/out/outpost-os-*.img   # --no-compress build
sudo mount /dev/loopXp2 /mnt/outpost && sudo mount /dev/loopXp1 /mnt/outpost/boot/firmware
sudo systemd-nspawn --boot --private-network -D /mnt/outpost
# in it: journalctl -fu outpost-firstboot, then cat /boot/firmware/outpost-setup.txt
```

The Wi-Fi parts (hotspot, country) do nothing there; everything else is
the first start as on a Pi.
