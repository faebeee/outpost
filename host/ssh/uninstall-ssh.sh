#!/usr/bin/env bash
#
# uninstall-ssh.sh
#
# Reverses install-ssh.sh: stops and disables outpost-ssh.path and
# outpost-ssh.service, removes the script, the units, /etc/outpost-ssh.env
# and the helper's files in the data folder (ssh.json, ssh.request). SSH
# itself stays as it is, on or off (switching it off here could cut the
# connection this runs over: ./manage.sh ssh off first), and so does the
# openssh-server package.
#
# Usage: sudo ./uninstall-ssh.sh

set -euo pipefail

BIN_PATH="/usr/local/bin/outpost-ssh.sh"
ENV_PATH="/etc/outpost-ssh.env"
SERVICE_PATH="/etc/systemd/system/outpost-ssh.service"
PATH_UNIT_PATH="/etc/systemd/system/outpost-ssh.path"

if [[ $# -gt 0 ]]; then
    echo "Usage: sudo $0" >&2
    exit 1
fi

if [[ $EUID -ne 0 ]]; then
    echo "Please run this uninstaller as root (e.g. sudo $0)" >&2
    exit 1
fi

for unit in outpost-ssh.path outpost-ssh.service; do
    if systemctl is-enabled --quiet "$unit" 2>/dev/null || systemctl is-active --quiet "$unit" 2>/dev/null; then
        echo "Stopping and disabling $unit"
        systemctl disable --now "$unit" >/dev/null 2>&1 || true
    fi
done

DATA_DIR=""
[[ -f "$ENV_PATH" ]] && DATA_DIR="$(sed -n 's/^DATA_DIR=//p' "$ENV_PATH" | head -n 1)"
for f in ssh.json ssh.request; do
    if [[ -n "$DATA_DIR" && -f "$DATA_DIR/$f" && ! -L "$DATA_DIR/$f" ]]; then
        echo "Removing $DATA_DIR/$f"
        rm -f "$DATA_DIR/$f"
    fi
done
if [[ -n "$DATA_DIR" && -d "$DATA_DIR" && ! -L "$DATA_DIR" ]]; then
    rmdir "$DATA_DIR" 2>/dev/null || true
fi

for f in "$PATH_UNIT_PATH" "$SERVICE_PATH" "$BIN_PATH" "$ENV_PATH"; do
    if [[ -e "$f" ]]; then
        echo "Removing $f"
        rm -f "$f"
    fi
done
systemctl daemon-reload

echo
echo "SSH switch removed. SSH itself is as it was (on or off); the app can no longer change it."
