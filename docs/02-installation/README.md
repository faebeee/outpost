# Installation

There are several ways to get Outpost onto a machine. They all end up
the same: one Outpost with its data in one folder, started at every boot,
managed with the same scripts (`install.sh`, `start.sh`, `manage.sh`,
`update.sh`). They differ in what the machine needs while you install:
internet, Podman, a terminal.

After the installation nothing needs the internet. You need it again only
to download map regions and books, and to update.

## Ways to install

| Way | For | Internet on the device | Runs as |
|---|---|---|---|
| [One command](#one-command) | A Raspberry Pi with Raspberry Pi OS, or any Linux machine | Yes | containers (Podman) |
| [Git clone by hand](#git-clone-by-hand) | The same, if you want to read the code first | Yes | containers (Podman) |
| [Without containers](#without-containers) | Where Podman can't be installed | Yes | a plain program |
| [Install package](#install-package-from-another-outpost) | Another device, copied from an Outpost that runs | No, with exceptions (see below) | as the source outpost |
| [macOS](#macos-development) | Development and trying it out on a Mac | Yes | containers in a Podman machine |

Not sure? Take the **one command**. On a new Raspberry Pi, first write
**Raspberry Pi OS Lite (64-bit)** to its card with Raspberry Pi Imager,
with SSH switched on: see [Prepare the Raspberry Pi](01-install.md#prepare-the-raspberry-pi).

### One command

On a Raspberry Pi with 64-bit Raspberry Pi OS (or any Linux machine), as
your normal user:

```sh
curl -fsSL https://raw.githubusercontent.com/faebeee/offline-pi/main/get.sh | bash
```

It installs git if needed, clones Outpost to `~/outpost` (or
`OUTPOST_HOME`) at the newest release and runs `install.sh`, which offers
to install Podman, asks which modules and where the data goes, downloads
the ready-made container images and starts Outpost. To check the script
first, download it from the newest release with its checksum.

Details: [Install](01-install.md#one-command).

### Git clone by hand

The same without `get.sh`:

```sh
git clone https://github.com/faebeee/offline-pi.git ~/outpost
cd ~/outpost
./install.sh
```

Every option of `install.sh` (`--advanced`, `--yes`, `--build`, ...) is
described in [Install](01-install.md#options).

### Without containers

`./install.sh --processes`: no Podman. Core runs as a plain program with
its own Node.js; the installer downloads Node.js and the modules' tools
(checked against their checksums) and builds Outpost on the machine. It
needs 64-bit Linux, `curl` and `tar`, and gives up the containers'
isolation.

Details: [Install](01-install.md#without-containers).

### Install package (from another outpost)

An Outpost that runs can make an **install package** for another device
(System screen, admins): a zip of the program with what installing would
download, but none of its data. Unpack it on the new device and run
`./install.sh`. Made without containers it needs no internet (the
Network module also needs the packages `iw` and `ieee-data`); made with
containers the new device needs Podman installed first. The new
device needs the same processor type (arm64 or amd64).

Details: [Install](01-install.md#from-an-install-package).

### macOS (development)

`install.sh` works on a Mac for development and trying Outpost out: it
installs Podman with Homebrew and runs Outpost in a Podman machine. There
is no hotspot and no start at boot.

Details: [macOS (development)](04-macos.md).

## After installing

Every way ends with the **admin account**: open Outpost in a browser right
away and create it ([First start](01-install.md#first-start)).
Then:

- [Storage and SSD](02-storage.md): put maps, books and files on an SSD.
- [Network and hotspot](03-network-and-hotspot.md): who can reach Outpost,
  the Wi-Fi hotspot.
- [Everyday commands](../04-operations/01-everyday-commands.md),
  [Updating](../04-operations/02-updating.md) and
  [Uninstall](../04-operations/04-uninstall.md).

Re-run `./install.sh` any time to add or remove modules or to move the data.

## Pages

- [Install](01-install.md): requirements, preparing the Raspberry Pi, the
  one-line install and what
  `install.sh` asks, options, without containers, install packages, the
  first start, re-running it.
- [Storage and SSD](02-storage.md): every data directory, what grows where,
  moving data to an SSD.
- [Network and hotspot](03-network-and-hotspot.md): port, who can reach
  Outpost, accounts, the Wi-Fi hotspot fallback.
- [macOS (development)](04-macos.md): what differs when you run Outpost
  on a Mac.
