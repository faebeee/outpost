# storage

Host-level helper (no container) for a Raspberry Pi: lets an Outpost admin
put the data that grows (maps, books, shared files) on a USB drive from the
web app: the question after the first admin is made, and Backup > Storage
later. Core runs without root and can't mount a drive, so it only asks.

```sh
sudo ./install-storage.sh [--data-dir CORE_DATA_DIR] [--user NAME]
sudo ./uninstall-storage.sh
```

`./manage.sh storage setup` runs the installer, `install.sh` offers it on a
first run (and a Pi set up with the former Outpost OS image installs it
after every update).

## How it works

Core writes one line to `<CORE_DATA_DIR>/storage/storage.request`; the
path unit `outpost-storage.path` starts `outpost-storage.service`, which
runs `/usr/local/bin/outpost-storage.sh` as root:

| Request | What it does |
|---|---|
| `scan` | Only reports. |
| `use <UUID>` | Mounts the USB drive with that file system UUID at every boot and whenever it is plugged in (root's copy of [`host/usb-storage`](../usb-storage/README.md): an `/etc/fstab` entry by UUID with `nofail`, a udev rule), then runs `./install.sh --yes --large-data-dir=<mount point>/outpost` as Outpost's account. |
| `sd` | Runs `./install.sh --yes --large-data-dir=none`: the data moves back into the data folder. The drive stays mounted. |

`install.sh` checks the free space, stops core, copies each folder, removes
the old copy, writes `.env` (`OUTPOST_LARGE_DATA_DIR` and the `*_DIR`s) and
starts core again. When it fails, both copies are kept, `.env` is unchanged
and the helper starts core again. Accounts, settings, keys and the Network
module's data stay in the data folder: Outpost still starts and logs in
without the drive.

It reports in `<CORE_DATA_DIR>/storage/storage.json`: the USB drives
(UUID, label, file system, size, mount point, free space), where the data
is, the data folder's free space and the last run (state, request, times,
error). The run's output is in `/var/lib/outpost-storage/run.log`.

## What it installs

| Where | What |
|---|---|
| `/usr/local/bin/outpost-storage.sh` | The helper. |
| `/usr/local/lib/outpost-storage/` | Root's copy of `usb-storage.sh` and `install-usb-storage.sh`: root never runs the checkout's scripts. |
| `/etc/outpost-storage.env` | `DATA_DIR` (core's `storage/` folder), `OUTPOST_USER`, `OUTPOST_DIR`. |
| `/etc/systemd/system/outpost-storage.{path,service}` | The units; the service also runs at boot, to report the drives. |
| `/var/lib/outpost-storage/` | The last run (state and output). |

## Security

The request comes from an unprivileged account: only `scan`, `sd` and
`use <UUID>` are accepted, the UUID must belong to a USB drive plugged in
now and only exFAT, FAT32, NTFS, ext2/3/4, XFS and Btrfs are mounted.
Root never writes in core's folder itself: it reads the request, removes
it and writes the report as Outpost's account, so a symlink placed there
can't make root touch another file. The data is moved as that account too.

`uninstall-storage.sh` removes everything above. The drive's fstab entry
and udev rule stay (`host/usb-storage/uninstall-usb-storage.sh`), and so
does the data.
