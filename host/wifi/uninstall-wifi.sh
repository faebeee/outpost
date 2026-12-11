#!/usr/bin/env bash
#
# uninstall-wifi.sh
#
# Reverses install-wifi.sh: the units, the NetworkManager hook and the
# script go, so the Network screen can no longer change the Wi-Fi and no
# rescue hotspot opens at boot. The interfaces' profiles (outpost-wifi-*,
# outpost-hotspot-*) and /etc/outpost-wifi.env (the rescue hotspot's
# password) stay, so the Wi-Fi keeps working as it was; --purge removes
# them too (after a confirmation, unless --yes).
#
# Usage: sudo ./uninstall-wifi.sh [--purge] [--yes]

set -euo pipefail

ENV_PATH="/etc/outpost-wifi.env"
UNIT_DIR="/etc/systemd/system"

PURGE=false YES=false
for arg in "$@"; do
    case "$arg" in
        --purge) PURGE=true ;;
        --yes) YES=true ;;
        *) echo "Usage: sudo $0 [--purge] [--yes]" >&2; exit 1 ;;
    esac
done

if [[ $EUID -ne 0 ]]; then
    echo "Please run this uninstaller as root (e.g. sudo $0)" >&2
    exit 1
fi

DATA_DIR=""
[[ -f "$ENV_PATH" && ! -L "$ENV_PATH" ]] && DATA_DIR="$(sed -n 's/^DATA_DIR=//p' "$ENV_PATH" | head -n 1)"

for unit in outpost-wifi.path outpost-wifi.service outpost-wifi-boot.service; do
    if [[ -f "$UNIT_DIR/$unit" ]]; then
        echo "Stopping and removing $unit"
        systemctl disable --now "$unit" >/dev/null 2>&1 || true
        rm -f "$UNIT_DIR/$unit"
    fi
done
systemctl daemon-reload
for f in /etc/NetworkManager/dispatcher.d/90-outpost-wifi /usr/local/bin/outpost-wifi.sh; do
    [[ -f "$f" ]] && { echo "Removing $f"; rm -f "$f"; }
done
for f in wifi.json wifi-secrets.json wifi.request; do
    [[ -n "$DATA_DIR" && -f "$DATA_DIR/$f" && ! -L "$DATA_DIR/$f" ]] && rm -f "$DATA_DIR/$f"
done
rm -f /var/lib/outpost-wifi/networks

if $PURGE; then
    names="$(nmcli -t -f NAME connection show 2>/dev/null || true)"
    profiles="$(grep -E '^outpost-(wifi|hotspot|rescue)' <<< "$names" || true)"
    if ! $YES; then
        echo "This removes the Wi-Fi profiles below (the Pi stops joining those networks"
        echo "and running those hotspots) and $ENV_PATH:"
        printf '  %s\n' $profiles
        read -r -p "Remove them? [y/N] " answer </dev/tty || answer=""
        [[ "$answer" == [yY]* ]] || { echo "Kept."; exit 0; }
    fi
    for p in $profiles; do
        echo "Removing the profile $p"
        nmcli connection delete "$p" >/dev/null 2>&1 || true
    done
    rm -f "$ENV_PATH"
    rm -rf /var/lib/outpost-wifi
fi

echo
echo "Wi-Fi helper uninstalled.$($PURGE || echo " The Wi-Fi keeps its profiles (sudo $0 --purge removes them).")"
