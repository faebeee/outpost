#!/usr/bin/env bash
#
# install-storage.sh
#
# Installs the host helper that lets an Outpost admin put maps, books and
# shared files on a USB drive from the web app (the first run's storage
# question, Backup > Storage): outpost-storage.sh, root's own copy of
# host/usb-storage (it mounts the drive; root never runs the checkout's
# scripts), a oneshot service (also run at boot, to report the drives) and
# a path unit that runs it whenever core changes
# <CORE_DATA_DIR>/storage/storage.request. Installing it changes no drive
# and moves no data. Undo it with uninstall-storage.sh.
#
# Re-run it after moving CORE_DATA_DIR or updating Outpost
# (./manage.sh storage setup; devices of the former OS image after every update).
#
# Usage: sudo ./install-storage.sh [--data-dir DIR] [--user NAME]
#
#   --data-dir DIR   core's data folder (default: CORE_DATA_DIR from the
#                    outpost .env, else <Outpost>/data/core); the helper
#                    uses its storage/ subfolder
#   --user NAME      the account Outpost runs as (default: the owner of
#                    Outpost's folder); the data is moved as that account

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUTPOST_DIR="$(cd "$SCRIPT_DIR/../.." && pwd -P)"

BIN_PATH="/usr/local/bin/outpost-storage.sh"
LIB_DIR="/usr/local/lib/outpost-storage"
ENV_PATH="/etc/outpost-storage.env"
SERVICE_PATH="/etc/systemd/system/outpost-storage.service"
PATH_UNIT_PATH="/etc/systemd/system/outpost-storage.path"

usage() { echo "Usage: sudo $0 [--data-dir DIR] [--user NAME]"; }

CORE_DIR=""
OWNER=""
while [[ $# -gt 0 ]]; do
    case "$1" in
        --data-dir)
            [[ $# -ge 2 && -n "$2" ]] || { usage >&2; exit 1; }
            CORE_DIR="$2"; shift 2 ;;
        --data-dir=*) CORE_DIR="${1#--data-dir=}"; shift ;;
        --user)
            [[ $# -ge 2 && -n "$2" ]] || { usage >&2; exit 1; }
            OWNER="$2"; shift 2 ;;
        --user=*) OWNER="${1#--user=}"; shift ;;
        -h|--help) usage; exit 0 ;;
        *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
    esac
done

if [[ $EUID -ne 0 ]]; then
    echo "Please run this installer as root (e.g. sudo $0)" >&2
    exit 1
fi
if [[ "$(uname -s)" != Linux ]] || ! command -v systemctl >/dev/null 2>&1; then
    echo "ERROR: the storage helper needs a systemd Linux host (Raspberry Pi OS)." >&2
    exit 1
fi
for tool in lsblk findmnt blkid runuser udevadm; do
    command -v "$tool" >/dev/null 2>&1 || { echo "ERROR: $tool is missing (util-linux, udev)." >&2; exit 1; }
done

OWNER="${OWNER:-$(stat -c %U "$OUTPOST_DIR")}"
if [[ ! "$OWNER" =~ ^[a-z_][a-z0-9_-]{0,31}$ ]] || ! id -u "$OWNER" >/dev/null 2>&1 || [[ "$(id -u "$OWNER")" -eq 0 ]]; then
    echo "ERROR: '$OWNER' is not an account Outpost can run as (not root). Pass --user NAME." >&2
    exit 1
fi

if [[ -z "$CORE_DIR" && -f "$OUTPOST_DIR/.env" ]]; then
    CORE_DIR="$(sed -n 's/^CORE_DATA_DIR=//p' "$OUTPOST_DIR/.env" | tail -n 1)"
    CORE_DIR="${CORE_DIR%\"}"; CORE_DIR="${CORE_DIR#\"}"
fi
CORE_DIR="${CORE_DIR:-./data/core}"
case "$CORE_DIR" in
    /*) ;;
    *) CORE_DIR="$OUTPOST_DIR/${CORE_DIR#./}" ;;
esac
if [[ ! -d "$CORE_DIR" ]]; then
    echo "ERROR: $CORE_DIR does not exist. Run ./install.sh first." >&2
    exit 1
fi
CORE_DIR="$(cd "$CORE_DIR" && pwd -P)"
DATA_DIR="$CORE_DIR/storage"
# systemd unit paths: no spaces or specials (they would need escaping)
for p in "$DATA_DIR" "$OUTPOST_DIR"; do
    if [[ ! "$p" =~ ^/[A-Za-z0-9._/@+-]+$ ]]; then
        echo "ERROR: the path '$p' contains spaces or special characters." >&2
        exit 1
    fi
done
if [[ -L "$DATA_DIR" ]]; then
    echo "ERROR: $DATA_DIR is a symlink." >&2
    exit 1
fi
# owned like core's folder: core writes the request there
if [[ ! -d "$DATA_DIR" ]]; then
    install -d -m 755 -o "$(stat -c %u "$CORE_DIR")" -g "$(stat -c %g "$CORE_DIR")" "$DATA_DIR"
fi

echo "Installing outpost-storage.sh to $BIN_PATH and the mount helper to $LIB_DIR"
install -m 755 "$SCRIPT_DIR/outpost-storage.sh" "$BIN_PATH"
install -d -m 755 "$LIB_DIR"
install -m 644 "$OUTPOST_DIR/host/usb-storage/usb-storage.sh" "$LIB_DIR/usb-storage.sh"
install -m 755 "$OUTPOST_DIR/host/usb-storage/install-usb-storage.sh" "$LIB_DIR/install-usb-storage.sh"

echo "Writing $ENV_PATH (DATA_DIR=$DATA_DIR, OUTPOST_USER=$OWNER)"
printf '# written by install-storage.sh\nDATA_DIR=%s\nOUTPOST_USER=%s\nOUTPOST_DIR=%s\n' "$DATA_DIR" "$OWNER" "$OUTPOST_DIR" > "$ENV_PATH"
chmod 644 "$ENV_PATH"

echo "Installing systemd units"
install -m 644 "$SCRIPT_DIR/outpost-storage.service" "$SERVICE_PATH"
sed "s|@REQUEST@|$DATA_DIR/storage.request|" "$SCRIPT_DIR/outpost-storage.path.in" > "$PATH_UNIT_PATH"
chmod 644 "$PATH_UNIT_PATH"

systemctl daemon-reload
systemctl enable outpost-storage.service outpost-storage.path >/dev/null
systemctl restart outpost-storage.path
# tell core the helper is there (an old request is dropped, not applied)
rm -f "$DATA_DIR/storage.request"
"$BIN_PATH" --report >/dev/null || echo "WARNING: could not write storage.json" >&2

cat <<EOT

Storage helper installed. Admins can now put maps, books and shared files
on a USB drive in the web app (Backup > Storage).

    Status:     ./manage.sh storage status
    Log:        journalctl -u outpost-storage.service
    Uninstall:  sudo $SCRIPT_DIR/uninstall-storage.sh

EOT
