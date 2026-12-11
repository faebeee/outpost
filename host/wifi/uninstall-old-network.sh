#!/usr/bin/env bash
#
# uninstall-old-network.sh
#
# Removes what the Network module of older versions left on the Pi, which
# host/wifi replaces:
#
#   - host/hotspot-pi: hotspot-fallback.service (and the Outpost OS image's
#     drop-in), /usr/local/bin/hotspot-fallback.sh, /etc/hotspot-fallback.env
#     (moved to /var/lib/outpost-wifi/hotspot-fallback.env.retired, root
#     only: it holds Wi-Fi passwords), the profiles pi-hotspot and
#     preferred-wifi
#   - host/network-guard: outpost-network-guard.path/.service,
#     outpost-network-hotspot.path/.service, their scripts,
#     /etc/outpost-network-guard.env, /var/lib/outpost-network and the
#     firewall table inet outpost_network (the device blocks)
#   - their files in the Network folder (enforcer.json, hotspot.json,
#     hotspot-wifi.json, hotspot.request, wifi-setup.request, blocked.macs)
#
# and, only after a confirmation (or with --purge), the old module's own
# data, which nothing reads any more: the device list and block list
# (seen.json, blocked.json in the Network folder), the device names
# (device-names.json in core's folder) and the retired hotspot settings.
#
# A profile that is the Pi's connection right now and has no replacement
# of host/wifi's is removed only after a question (never with --yes, nor
# from the installer): the Pi could lose its only way in. Kept, it does no
# harm (pi-hotspot never started by itself); run this again later.
#
# install-wifi.sh runs it with --from-installer (no questions, the data
# kept). Re-running it is harmless.
#
# Usage: sudo ./uninstall-old-network.sh [--data-dir DIR] [--core-dir DIR]
#                                        [--purge] [--yes]
#
#   --data-dir DIR  the Network folder (default: NETWORK_DATA_DIR of the
#                   outpost .env, else <Outpost>/data/network)
#   --core-dir DIR  core's folder (default: CORE_DATA_DIR of the .env, else
#                   <Outpost>/data/core)
#   --purge         also delete the old data, without asking
#   --yes           no questions: the old data and a profile in use stay

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUTPOST_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
UNIT_DIR="/etc/systemd/system"
STATE_DIR="/var/lib/outpost-wifi"
RETIRED="$STATE_DIR/hotspot-fallback.env.retired"

usage() { echo "Usage: sudo $0 [--data-dir DIR] [--core-dir DIR] [--purge] [--yes]"; }

DATA_DIR="" CORE_DIR="" PURGE=false YES=false FROM_INSTALLER=false
while [[ $# -gt 0 ]]; do
    case "$1" in
        --data-dir | --core-dir)
            [[ $# -ge 2 ]] || { usage >&2; exit 1; }
            if [[ "$1" == --data-dir ]]; then DATA_DIR="$2"; else CORE_DIR="$2"; fi
            shift 2 ;;
        --purge) PURGE=true; shift ;;
        --yes) YES=true; shift ;;
        --from-installer) FROM_INSTALLER=true; YES=true; shift ;;
        -h | --help) usage; exit 0 ;;
        *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
    esac
done

if [[ $EUID -ne 0 ]]; then
    echo "Please run it as root (e.g. sudo $0)" >&2
    exit 1
fi

# env_dir KEY DEFAULT - a folder of the outpost .env (read, never sourced), absolute
env_dir() {
    local v=""
    [[ -f "$OUTPOST_DIR/.env" ]] && v="$(sed -n "s/^$1=//p" "$OUTPOST_DIR/.env" | tail -n 1)"
    v="${v%\"}"; v="${v#\"}"; v="${v:-$2}"
    case "$v" in
        /*) printf '%s' "$v" ;;
        *) printf '%s' "$OUTPOST_DIR/${v#./}" ;;
    esac
}
# abs PATH - relative paths are the checkout's, like in .env
abs() { case "$1" in /*) printf '%s' "$1" ;; *) printf '%s' "$OUTPOST_DIR/${1#./}" ;; esac; }
DATA_DIR="$(abs "${DATA_DIR:-$(env_dir NETWORK_DATA_DIR ./data/network)}")"
CORE_DIR="$(abs "${CORE_DIR:-$(env_dir CORE_DATA_DIR ./data/core)}")"

# ask QUESTION - yes or no on the terminal; no with --yes or without one
ask() {
    local answer=""
    $YES && return 1
    read -r -p "$1 [y/N] " answer </dev/tty 2>/dev/null || return 1
    [[ "$answer" == [yY]* ]]
}

# plain FILE - a regular file, not a symlink (rm never follows one anyway)
plain() { [[ -f "$1" && ! -L "$1" ]]; }

removed=0

# ------------------------------------------------------------ the helpers --

for unit in hotspot-fallback.service outpost-network-hotspot.path outpost-network-hotspot.service \
    outpost-network-guard.path outpost-network-guard.service; do
    if [[ -f "$UNIT_DIR/$unit" ]]; then
        echo "Removing $unit"
        systemctl disable --now "$unit" >/dev/null 2>&1 || true
        rm -f "$UNIT_DIR/$unit"
        removed=$((removed + 1))
    fi
done
if [[ -d "$UNIT_DIR/hotspot-fallback.service.d" ]]; then
    rm -rf "$UNIT_DIR/hotspot-fallback.service.d"
    removed=$((removed + 1))
fi
systemctl daemon-reload 2>/dev/null || true

if command -v nft >/dev/null 2>&1 && nft list table inet outpost_network >/dev/null 2>&1; then
    echo "Removing the firewall table inet outpost_network (the old device blocks)"
    nft delete table inet outpost_network || true
    removed=$((removed + 1))
fi

for f in /usr/local/bin/hotspot-fallback.sh /usr/local/bin/outpost-network-hotspot.sh \
    /usr/local/bin/outpost-network-guard.sh /etc/outpost-network-guard.env; do
    if [[ -f "$f" ]]; then
        echo "Removing $f"
        rm -f "$f"
        removed=$((removed + 1))
    fi
done

if [[ -f /etc/hotspot-fallback.env ]]; then
    mkdir -p "$STATE_DIR"
    chmod 700 "$STATE_DIR"
    echo "Moving /etc/hotspot-fallback.env to $RETIRED (root only)"
    mv -f /etc/hotspot-fallback.env "$RETIRED"
    chmod 600 "$RETIRED"
    removed=$((removed + 1))
fi

if [[ -d /var/lib/outpost-network ]]; then
    rm -rf /var/lib/outpost-network
    removed=$((removed + 1))
fi

if [[ -d "$DATA_DIR" ]]; then
    for f in enforcer.json hotspot.json hotspot-wifi.json hotspot.request wifi-setup.request blocked.macs; do
        if plain "$DATA_DIR/$f"; then
            rm -f "$DATA_DIR/$f"
            removed=$((removed + 1))
        fi
    done
fi

# ----------------------------------------------------------- the profiles --

# captured first: `nmcli | grep -q` fails at random under pipefail
if command -v nmcli >/dev/null 2>&1; then
    names="$(nmcli -t -f NAME connection show 2>/dev/null || true)"
    running="$(nmcli -t -f NAME connection show --active 2>/dev/null || true)"
    replaced=false
    grep -Eq '^outpost-(wifi|hotspot)-' <<< "$names" && replaced=true
    brought_down=false
    for p in pi-hotspot preferred-wifi; do
        grep -Fxq -- "$p" <<< "$names" || continue
        if grep -Fxq -- "$p" <<< "$running"; then
            if ! $replaced; then
                echo "The old profile $p is in use now, and no profile of the Wi-Fi helper replaces it:"
                echo "removing it may cut the Pi off (and this session, if it runs over it)."
                if ! ask "Remove $p anyway?"; then
                    echo "Kept $p (remove it later: sudo nmcli connection delete $p)."
                    continue
                fi
            fi
            brought_down=true
        fi
        echo "Removing the old profile $p"
        nmcli connection delete "$p" >/dev/null 2>&1 || true
        removed=$((removed + 1))
    done
    # their replacements come up in their place
    if $brought_down && $replaced; then
        names="$(nmcli -t -f NAME connection show 2>/dev/null || true)"
        for p in $(grep -E '^outpost-(wifi|hotspot)-' <<< "$names" || true); do
            nmcli --wait 30 connection up "$p" >/dev/null 2>&1 || echo "WARNING: $p did not come up yet (it retries by itself)." >&2
        done
    fi
fi

# ------------------------------------------------------- the old data --

data=()
for f in "$DATA_DIR/seen.json" "$DATA_DIR/blocked.json" "$CORE_DIR/device-names.json" "$RETIRED"; do
    plain "$f" && data+=("$f")
done
if [[ ${#data[@]} -gt 0 ]] && ! $FROM_INSTALLER; then
    echo
    echo "The old Network module's data, which nothing reads any more:"
    for f in "${data[@]}"; do
        case "$f" in
            */seen.json) what="devices seen on the hotspot" ;;
            */blocked.json) what="the block list" ;;
            */device-names.json) what="the names given to devices" ;;
            *) what="the old hotspot settings, with Wi-Fi passwords" ;;
        esac
        printf '  %-60s %s\n' "$f" "($what)"
    done
    if $PURGE || ask "Delete these files?"; then
        rm -f "${data[@]}"
        removed=$((removed + ${#data[@]}))
        echo "Deleted."
    else
        echo "Kept (sudo $0 --purge deletes them)."
    fi
fi

if ! $FROM_INSTALLER; then
    echo
    if (( removed == 0 )); then
        echo "Nothing of the old Network module left to remove."
    else
        echo "The old Network module is cleaned up ($removed items)."
    fi
fi
