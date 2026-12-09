# Backup

Backup keeps what this outpost can't download again, copies Outpost
itself to another device, and decides where maps, books and files are
kept. Open it with Backup in the module nav
(`/backup`). Only admins can open it (see
[Users and login](14-users.md#admins-and-users)).

## Backup

MAKE BACKUP writes a zip of everything Outpost keeps that you can't
download again: accounts, notes, missions, places, the board, supplies,
sync pairings, the HTTPS certificate authority and the other settings in
`CORE_DATA_DIR`. With *Include the shared files* it also holds the Files
folder (its size is shown next to the box). DOWNLOAD BACKUP saves it; keep
it on another disk. The zip is made next to the data
(`CORE_DATA_DIR/backup/`); MAKE A NEW BACKUP replaces it, DELETE frees the
space. Map regions and books are not inside.

Keep the file private: it holds the password hashes, the pairing secrets
of other outposts, the Wi-Fi password of Connect and the certificate
authority's key.

RESTORE A BACKUP takes such a zip (CHOOSE A BACKUP, then hold RESTORE).
Outpost checks it first: a file that is not an Outpost backup, is damaged,
or comes from a newer Outpost is refused and nothing changes. Then Outpost
restarts and replaces its data with the backup's; the page loads again by
itself, and you log in with an account from the backup. The data it
replaced stays in the data folder (`before-restore-<time>/`, the last two
are kept). Shared files in the backup are written over; other shared files
stay. *Last restore* shows when that happened. Where Outpost runs without
a service manager that would start it again, the card says so: run
`./start.sh` on the device to finish. More in
[Backup and restore](../04-operations/03-backup-and-restore.md). Admins
only; both are listed in the activity log.

## Install on another device

MAKE THE PACKAGE writes a zip of this Outpost: the project files without
any data (no accounts, notes, maps, books, files, settings or
certificates), together with what installing would otherwise download.
DOWNLOAD saves it; copy it to the new device (USB stick, network) and
install from it, see
[Install](../02-installation/01-install.md#from-an-install-package).

| Row | Meaning |
|---|---|
| Contents | What is inside besides the project files. In containers: the core image (the new device needs Podman). Without containers: Node.js, the tools and the built app (the new device needs nothing else). In a development checkout: nothing more (the new device needs internet). |
| For | The processor type: the new device must have the same (a Raspberry Pi 4 or 5 with 64-bit OS, or a 64-bit PC). |
| Map fonts | Whether the map fonts and sprites are inside. Maps downloads them at its first start with internet; until then, maps on the new device show no labels until it is online once. |
| Size | About 0.5 GB with the core image, more without containers; a few tens of MB for project files only. |

The zip is made on this device's disk, next to the data
(`CORE_DATA_DIR/package/`), and takes a few minutes; there must be room for
it. MAKE IT AGAIN replaces it, DELETE frees the space. Map regions and books
are not inside: bring them over with [Sync](15-sync.md). Admins only; it is
listed in the activity log.

## Storage

The Storage card shows where maps, map fonts, books and the shared files
are (on the Pi, in its data folder, or on a USB drive) and how much space
is free there. It lists the Pi's SD card and every USB drive plugged in;
LOOK AGAIN finds a drive plugged in since. Pick one and MOVE HERE: after a
confirmation Outpost mounts the drive (at every boot too), stops, moves
the data, and starts again; the page follows by itself and says when it
is done. A drive Outpost can't use (another file system than exFAT, FAT32,
NTFS, ext4, XFS or Btrfs) can't be picked. If the move fails, the card
shows why and nothing changed. A red banner says when the chosen drive is
not plugged in.

Accounts and settings always stay on the Pi. The same question comes
right after the first admin is made. It needs a small root helper; where
it is missing, the card says to run `./manage.sh storage setup` on the
Pi. Admins only; each choice is in the activity log. More in
[Storage and SSD](../02-installation/02-storage.md#choosing-a-drive-in-the-web-app).
