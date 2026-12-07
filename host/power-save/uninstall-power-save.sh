#!/usr/bin/env bash
#
# uninstall-power-save.sh
#
# Reverses install-power-save.sh: starts again what it stopped (Bluetooth,
# ModemManager, triggerhappy: only those it stopped), unblocks the
# Bluetooth radio if it blocked it, puts the LEDs back, stops screen
# blanking, and removes the script, the service, the udev rule and
# /etc/outpost-power-save.env. A disk keeps its spin-down time until it is
# next powered off. hdparm stays installed.
#
# Usage: sudo ./uninstall-power-save.sh

set -euo pipefail

BIN_PATH="/usr/local/bin/outpost-power-save.sh"
SERVICE_PATH="/etc/systemd/system/outpost-power-save.service"
RULES_PATH="/etc/udev/rules.d/90-outpost-power-save.rules"
ENV_PATH="/etc/outpost-power-save.env"

if [[ $# -gt 0 ]]; then
    echo "Usage: sudo $0" >&2
    exit 1
fi
if [[ $EUID -ne 0 ]]; then
    echo "Please run this uninstaller as root (e.g. sudo $0)" >&2
    exit 1
fi

# the rule first, so a drive plugged in meanwhile is left alone
if [[ -f "$RULES_PATH" ]]; then
    echo "Removing $RULES_PATH"
    rm -f "$RULES_PATH"
    command -v udevadm >/dev/null 2>&1 && udevadm control --reload 2>/dev/null || true
fi
if [[ -x "$BIN_PATH" ]]; then
    echo "Putting back what power saving changed"
    "$BIN_PATH" restore
fi
if [[ -f "$SERVICE_PATH" ]]; then
    systemctl disable outpost-power-save.service >/dev/null 2>&1 || true
    echo "Removing $SERVICE_PATH"
    rm -f "$SERVICE_PATH"
    systemctl daemon-reload
fi
for f in "$BIN_PATH" "$ENV_PATH"; do
    if [[ -f "$f" ]]; then
        echo "Removing $f"
        rm -f "$f"
    fi
done
echo "Power saving removed."
