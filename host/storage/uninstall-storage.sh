#!/usr/bin/env bash
#
# uninstall-storage.sh
#
# Reverses install-storage.sh: stops and removes the storage helper's
# units, script, root's copy of the mount helper, its config and state.
# Leaves the drive alone: its fstab entry and udev rule stay
# (host/usb-storage/uninstall-usb-storage.sh removes them), and so does
# the data, wherever it is (./install.sh moves it).
#
# Usage: sudo ./uninstall-storage.sh

set -euo pipefail

if [[ $EUID -ne 0 ]]; then
    echo "Please run this as root (e.g. sudo $0)" >&2
    exit 1
fi
case "${1:-}" in
    "") ;;
    -h|--help) sed -n '3,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
esac

DATA_DIR=""
if [[ -f /etc/outpost-storage.env && ! -L /etc/outpost-storage.env ]]; then
    DATA_DIR="$(sed -n 's/^DATA_DIR=//p' /etc/outpost-storage.env | head -n 1)"
fi

systemctl disable --now outpost-storage.path outpost-storage.service >/dev/null 2>&1 || true
rm -f /etc/systemd/system/outpost-storage.path /etc/systemd/system/outpost-storage.service
systemctl daemon-reload
rm -f /usr/local/bin/outpost-storage.sh /etc/outpost-storage.env
rm -rf /usr/local/lib/outpost-storage /var/lib/outpost-storage
# core then shows the choice as not available (its report gone)
if [[ "$DATA_DIR" =~ ^/[A-Za-z0-9._/@+-]+$ && -d "$DATA_DIR" && ! -L "$DATA_DIR" ]]; then
    rm -f "$DATA_DIR/storage.json" "$DATA_DIR/storage.request"
fi

echo "Storage helper removed. The drive stays mounted at boot"
echo "(host/usb-storage/uninstall-usb-storage.sh undoes that); the data is where it was."
