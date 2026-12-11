#!/usr/bin/env bash
#
# install-wifi.sh
#
# Installs the Wi-Fi helper of Outpost's Network module (see
# outpost-wifi.sh): the script, a path unit and service that apply the
# Network screen's requests (<NETWORK_DATA_DIR>/wifi.request), the boot
# service that opens the rescue hotspot when the Pi has no connection, and
# a NetworkManager dispatcher hook that keeps the screen's report current.
#
# Keeps its settings when re-run (also after moving NETWORK_DATA_DIR). The
# first run takes over the settings of the helpers it replaces
# (host/hotspot-pi's /etc/hotspot-fallback.env: the hotspot and the Wi-Fi
# joined become one profile per interface, the hotspot's name and password
# the rescue hotspot's) and removes them, with the block list's firewall
# table (host/network-guard).
#
# Usage: sudo ./install-wifi.sh [--data-dir DIR] [--rescue-ssid NAME]
#                                [--rescue-password PASSWORD]
#
#   --data-dir DIR        the Network module's data folder (default:
#                         NETWORK_DATA_DIR from the outpost .env, else
#                         <Outpost>/data/network)
#   --rescue-ssid NAME    the rescue hotspot's name (default: kept, else
#                         Outpost)
#   --rescue-password PW  its password, 8 to 63 characters (default: kept,
#                         else a random one, printed and in
#                         /etc/outpost-wifi.env)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUTPOST_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"

BIN_PATH="/usr/local/bin/outpost-wifi.sh"
ENV_PATH="/etc/outpost-wifi.env"
UNIT_DIR="/etc/systemd/system"
DISPATCHER_PATH="/etc/NetworkManager/dispatcher.d/90-outpost-wifi"
STATE_DIR="/var/lib/outpost-wifi"

usage() { echo "Usage: sudo $0 [--data-dir DIR] [--rescue-ssid NAME] [--rescue-password PASSWORD]"; }

DATA_DIR="" SSID_ARG="" PASSWORD_ARG=""
while [[ $# -gt 0 ]]; do
    case "$1" in
        --data-dir | --rescue-ssid | --rescue-password)
            [[ $# -ge 2 ]] || { usage >&2; exit 1; }
            case "$1" in
                --data-dir) DATA_DIR="$2" ;;
                --rescue-ssid) SSID_ARG="$2" ;;
                --rescue-password) PASSWORD_ARG="$2" ;;
            esac
            shift 2 ;;
        --data-dir=*) DATA_DIR="${1#--data-dir=}"; shift ;;
        -h | --help) usage; exit 0 ;;
        *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
    esac
done

if [[ $EUID -ne 0 ]]; then
    echo "Please run this installer as root (e.g. sudo $0)" >&2
    exit 1
fi
command -v systemctl >/dev/null 2>&1 || { echo "ERROR: systemd not found (Raspberry Pi OS needed)." >&2; exit 1; }
command -v nmcli >/dev/null 2>&1 || { echo "ERROR: nmcli not found: the Wi-Fi needs NetworkManager (Raspberry Pi OS Bookworm or newer)." >&2; exit 1; }

if [[ -z "$DATA_DIR" && -f "$OUTPOST_DIR/.env" ]]; then
    DATA_DIR="$(sed -n 's/^NETWORK_DATA_DIR=//p' "$OUTPOST_DIR/.env" | tail -n 1)"
    DATA_DIR="${DATA_DIR%\"}"; DATA_DIR="${DATA_DIR#\"}"
fi
DATA_DIR="${DATA_DIR:-./data/network}"
case "$DATA_DIR" in
    /*) ;;
    *) DATA_DIR="$OUTPOST_DIR/${DATA_DIR#./}" ;;
esac
[[ -d "$DATA_DIR" ]] || { echo "ERROR: $DATA_DIR does not exist. Run ./install.sh with the Network module first." >&2; exit 1; }
DATA_DIR="$(cd "$DATA_DIR" && pwd -P)"
# systemd unit paths: no spaces or specials (they would need escaping)
if [[ ! "$DATA_DIR" =~ ^/[A-Za-z0-9._/@+-]+$ ]]; then
    echo "ERROR: the data folder path '$DATA_DIR' contains spaces or special characters." >&2
    echo "Move NETWORK_DATA_DIR to a plain path (./install.sh) and try again." >&2
    exit 1
fi

# ascii_password VALUE - 8 to 63 printable ASCII characters (in the C locale:
# under en_GB.UTF-8 the range [ -~] follows collation)
ascii_password() {
    local LC_ALL=C
    [[ ${#1} -ge 8 && ${#1} -le 63 && "$1" =~ ^[\ -~]+$ ]]
}

# old_value KEY - a value of host/hotspot-pi's /etc/hotspot-fallback.env
old_value() {
    [[ -f /etc/hotspot-fallback.env && ! -L /etc/hotspot-fallback.env ]] || return 0
    local v
    v="$(sed -n "s/^[[:space:]]*$1=//p" /etc/hotspot-fallback.env | tail -n 1)"
    v="${v%$'\r'}"
    if [[ "$v" =~ ^\"(.*)\"[[:space:]]*$ || "$v" =~ ^\'(.*)\'[[:space:]]*$ ]]; then v="${BASH_REMATCH[1]}"; fi
    printf '%s' "$v"
}

# current KEY - a value of this helper's settings, if any
current() {
    [[ -f "$ENV_PATH" && ! -L "$ENV_PATH" ]] || return 0
    sed -n "s/^$1=//p" "$ENV_PATH" | head -n 1
}

# the rescue hotspot's name and password: as asked, else kept, else the old
# hotspot's, else Outpost and a random password
RESCUE_SSID="${SSID_ARG:-$(current RESCUE_SSID)}"
RESCUE_SSID="${RESCUE_SSID:-$(old_value HOTSPOT_SSID)}"
RESCUE_SSID="${RESCUE_SSID:-Outpost}"
RESCUE_PASSWORD="${PASSWORD_ARG:-$(current RESCUE_PASSWORD)}"
RESCUE_PASSWORD="${RESCUE_PASSWORD:-$(old_value HOTSPOT_PASSWORD)}"
GENERATED=false
if [[ -z "$RESCUE_PASSWORD" ]]; then
    RESCUE_PASSWORD="$(LC_ALL=C tr -dc 'A-HJ-NP-Za-km-z2-9' </dev/urandom | head -c 12 || true)"
    (( ${#RESCUE_PASSWORD} == 12 )) || { echo "ERROR: could not make a password for the rescue hotspot." >&2; exit 1; }
    GENERATED=true
fi
if (( ${#RESCUE_SSID} > 32 )) || [[ "$RESCUE_SSID" == *$'\n'* ]]; then
    echo "ERROR: the rescue hotspot's name must be 1 to 32 characters." >&2
    exit 1
fi
ascii_password "$RESCUE_PASSWORD" || { echo "ERROR: the rescue hotspot's password must be 8 to 63 characters (letters, digits, punctuation)." >&2; exit 1; }

echo "Installing outpost-wifi.sh to $BIN_PATH"
install -m 755 "$SCRIPT_DIR/outpost-wifi.sh" "$BIN_PATH"

echo "Writing $ENV_PATH (data folder $DATA_DIR, rescue hotspot $RESCUE_SSID)"
tmp="$(mktemp "$ENV_PATH.XXXXXX")"
printf '# Written by install-wifi.sh; re-run it to change.\nDATA_DIR=%s\nRESCUE_SSID=%s\nRESCUE_PASSWORD=%s\n' \
    "$DATA_DIR" "$RESCUE_SSID" "$RESCUE_PASSWORD" >"$tmp"
chmod 600 "$tmp"
sync "$tmp"
mv -f "$tmp" "$ENV_PATH"
mkdir -p "$STATE_DIR"
chmod 700 "$STATE_DIR"

# ----------------------------------------------- the helpers it replaces --

# migrate - host/hotspot-pi's settings as profiles of this helper, once (no
# profile of Outpost's yet): HOTSPOT_MODE=always kept the hotspot on
# WIFI_IFACE and joined the preferred Wi-Fi on CLIENT_IFACE; fallback (and
# off) joined it on WIFI_IFACE (the rescue hotspot takes the fallback's part)
migrate() {
    local names mode iface client ssid password hssid hpassword
    [[ -f /etc/hotspot-fallback.env ]] || return 0
    names="$(nmcli -t -f NAME connection show 2>/dev/null || true)"
    grep -Eq '^outpost-(wifi|hotspot)-' <<< "$names" && return 0
    mode="$(old_value HOTSPOT_MODE)"; mode="${mode:-fallback}"
    iface="$(old_value WIFI_IFACE)"; iface="${iface:-wlan0}"
    client="$(old_value CLIENT_IFACE)"
    ssid="$(old_value PREFERRED_SSID)"; password="$(old_value PREFERRED_PASSWORD)"
    hssid="$(old_value HOTSPOT_SSID)"; hssid="${hssid:-Outpost}"; hpassword="$(old_value HOTSPOT_PASSWORD)"
    local -a sec=()
    if [[ "$mode" == always ]]; then
        [[ -n "$hpassword" ]] && sec=(wifi-sec.key-mgmt wpa-psk wifi-sec.psk "$hpassword")
        echo "Taking over the hotspot '$hssid' on $iface"
        nmcli connection add type wifi ifname "$iface" con-name "outpost-hotspot-$iface" ssid "$hssid" \
            802-11-wireless.mode ap 802-11-wireless.band bg ipv4.method shared ipv6.method ignore \
            ${sec[@]+"${sec[@]}"} connection.autoconnect yes connection.autoconnect-priority 100 >/dev/null || true
        iface="$client"
    else
        [[ -n "$client" ]] && iface="$client"
    fi
    if [[ -n "$ssid" && -n "$iface" ]]; then
        sec=()
        [[ -n "$password" ]] && sec=(wifi-sec.key-mgmt wpa-psk wifi-sec.psk "$password")
        echo "Taking over joining '$ssid' on $iface"
        nmcli connection add type wifi ifname "$iface" con-name "outpost-wifi-$iface" ssid "$ssid" \
            ${sec[@]+"${sec[@]}"} connection.autoconnect yes connection.autoconnect-priority 100 >/dev/null || true
    fi
}

# retire - host/hotspot-pi and host/network-guard, which this helper
# replaces: their units, scripts and settings (the old hotspot settings kept
# root-only in STATE_DIR), the block list's firewall table, their profiles
retire() {
    local unit f active=false
    for unit in hotspot-fallback.service outpost-network-hotspot.path outpost-network-hotspot.service \
        outpost-network-guard.path outpost-network-guard.service; do
        if [[ -f "$UNIT_DIR/$unit" ]]; then
            echo "Removing $unit (replaced by the Wi-Fi helper)"
            systemctl disable --now "$unit" >/dev/null 2>&1 || true
            rm -f "$UNIT_DIR/$unit"
        fi
    done
    rm -rf "$UNIT_DIR/hotspot-fallback.service.d"
    if command -v nft >/dev/null 2>&1 && nft list table inet outpost_network >/dev/null 2>&1; then
        echo "Removing the firewall table inet outpost_network (blocking devices is gone)"
        nft delete table inet outpost_network || true
    fi
    for f in /usr/local/bin/hotspot-fallback.sh /usr/local/bin/outpost-network-hotspot.sh \
        /usr/local/bin/outpost-network-guard.sh /etc/outpost-network-guard.env; do
        [[ -f "$f" ]] && { echo "Removing $f"; rm -f "$f"; }
    done
    if [[ -f /etc/hotspot-fallback.env ]]; then
        echo "Moving /etc/hotspot-fallback.env to $STATE_DIR/hotspot-fallback.env.retired"
        mv -f /etc/hotspot-fallback.env "$STATE_DIR/hotspot-fallback.env.retired"
        chmod 600 "$STATE_DIR/hotspot-fallback.env.retired"
    fi
    rm -rf /var/lib/outpost-network
    for f in enforcer.json hotspot.json hotspot-wifi.json hotspot.request wifi-setup.request blocked.macs; do
        [[ -f "$DATA_DIR/$f" && ! -L "$DATA_DIR/$f" ]] && rm -f "$DATA_DIR/$f"
    done
    # the old profiles last: their replacements come up in their place
    local names running
    # captured first: `nmcli | grep -q` fails at random under pipefail
    names="$(nmcli -t -f NAME connection show 2>/dev/null || true)"
    running="$(nmcli -t -f NAME connection show --active 2>/dev/null || true)"
    for f in pi-hotspot preferred-wifi; do
        if grep -Fxq -- "$f" <<< "$names"; then
            grep -Fxq -- "$f" <<< "$running" && active=true
            echo "Removing the old profile $f"
            nmcli connection delete "$f" >/dev/null 2>&1 || true
        fi
    done
    if $active; then
        names="$(nmcli -t -f NAME connection show 2>/dev/null || true)"
        for f in $(grep -E '^outpost-(wifi|hotspot)-' <<< "$names" || true); do
            nmcli --wait 30 connection up "$f" >/dev/null 2>&1 || echo "WARNING: $f did not come up yet (it retries by itself)." >&2
        done
    fi
}

migrate
retire

echo "Installing systemd units and the NetworkManager hook"
install -m 644 "$SCRIPT_DIR/outpost-wifi.service" "$UNIT_DIR/outpost-wifi.service"
install -m 644 "$SCRIPT_DIR/outpost-wifi-boot.service" "$UNIT_DIR/outpost-wifi-boot.service"
sed "s|@REQUEST@|$DATA_DIR/wifi.request|" "$SCRIPT_DIR/outpost-wifi.path.in" >"$UNIT_DIR/outpost-wifi.path"
chmod 644 "$UNIT_DIR/outpost-wifi.path"
mkdir -p "$(dirname "$DISPATCHER_PATH")"
install -m 755 "$SCRIPT_DIR/90-outpost-wifi" "$DISPATCHER_PATH"
systemctl daemon-reload
systemctl enable outpost-wifi.path outpost-wifi-boot.service >/dev/null
systemctl restart outpost-wifi.path
# tell the module the helper is there (does not apply an old request)
"$BIN_PATH" --report >/dev/null || echo "WARNING: could not write wifi.json" >&2

cat <<EOT

Wi-Fi helper installed. On the Network screen each Wi-Fi interface now
joins a network or runs a hotspot, also after reboots. When the Pi has no
connection at boot, it opens the rescue hotspot:

    Name:       $RESCUE_SSID
    Password:   $( $GENERATED && echo "$RESCUE_PASSWORD (made up now; also in $ENV_PATH)" || echo "as before (in $ENV_PATH)")

    Log:        journalctl -u outpost-wifi.service -u outpost-wifi-boot.service
    Uninstall:  sudo $SCRIPT_DIR/uninstall-wifi.sh

EOT
