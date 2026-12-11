#!/usr/bin/env bash
#
# hotspot-fallback.sh
#
# Tries to connect this Pi to a preferred WLAN. If that WLAN is not in
# range, falls back to broadcasting a WiFi hotspot on the same interface
# (HOTSPOT_MODE=fallback, the default). With HOTSPOT_MODE=always the
# hotspot runs on WIFI_IFACE at every boot, and the preferred WLAN, if
# any, is joined on a second interface, CLIENT_IFACE (the Outpost OS image
# starts this way, until its setup in the browser chose otherwise). With
# HOTSPOT_MODE=off (an admin stopped the hotspot on the Network screen) the
# preferred WLAN is joined (on CLIENT_IFACE, else WIFI_IFACE) and the
# hotspot stays off, unless the Pi has no other connection at all (no
# cable, no Wi-Fi joined): then it opens on WIFI_IFACE anyway, so the Pi
# can always be reached again.
#
# Configuration is read from /etc/hotspot-fallback.env (see
# hotspot-fallback.env.example for the expected variables).
#
# Intended to be run once at boot via the hotspot-fallback.service
# systemd unit. Started by hand in a terminal, it first asks which WiFi
# interface to use (default: WIFI_IFACE from the config file).
#
# Usage: sudo hotspot-fallback.sh [--iface IFACE] [--hotspot | --apply]
#        hotspot-fallback.sh --modes
#
#   --iface IFACE   use IFACE without asking (also overrides WIFI_IFACE)
#   --hotspot       skip the preferred WLAN and start the hotspot right
#                   away (the hotspot switch of Outpost's Network module)
#   --apply         apply the config now, as at boot, without asking: the
#                   preferred WLAN is joined without scanning first (the
#                   radio may be busy as the hotspot). Exits 3 when it could
#                   not be joined (in fallback mode the hotspot runs then).
#                   Used by the Wi-Fi setup of Outpost's Network module.
#                   In off mode it exits 4 when the hotspot had to open
#                   because the Pi has no other connection.
#   --modes         print the HOTSPOT_MODE values this version knows (the
#                   Network module's helper checks for "off" before it
#                   writes it: an older copy would refuse to start)

set -euo pipefail

ENV_FILE="/etc/hotspot-fallback.env"
LOG_TAG="hotspot-fallback"
PREFERRED_CON_NAME="preferred-wifi"
HOTSPOT_CON_NAME="pi-hotspot"
DEFAULT_HOTSPOT_SSID="Outpost"

log() {
    logger -t "$LOG_TAG" "$*"
    echo "[$LOG_TAG] $*"
}

die() {
    log "ERROR: $*"
    exit 1
}

usage() {
    echo "Usage: sudo $0 [--iface IFACE] [--hotspot | --apply]"
}

IFACE_ARG=""
FORCE_HOTSPOT=false
APPLY=false
while [[ $# -gt 0 ]]; do
    case "$1" in
        --iface)
            [[ $# -ge 2 && -n "$2" ]] || { usage >&2; exit 1; }
            IFACE_ARG="$2"
            shift 2
            ;;
        --iface=*)
            IFACE_ARG="${1#--iface=}"
            shift
            ;;
        --hotspot)
            FORCE_HOTSPOT=true
            shift
            ;;
        --apply)
            APPLY=true
            shift
            ;;
        --modes)
            echo "fallback always off"
            exit 0
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            echo "Unknown option: $1" >&2
            usage >&2
            exit 1
            ;;
    esac
done

if [[ $EUID -ne 0 ]]; then
    die "This script must be run as root."
fi

if [[ ! -f "$ENV_FILE" ]]; then
    die "Config file $ENV_FILE not found. Copy hotspot-fallback.env.example there and edit it."
fi

# read_config FILE - the known KEY=VALUE lines of FILE, never run as a
# script (it is root's, but an edit with $(...) in it must not run code).
# A value may be quoted with "..." or '...' (the quotes are removed).
read_config() {
    local line key value
    while IFS= read -r line || [[ -n "$line" ]]; do
        line="${line%$'\r'}"
        [[ "$line" =~ ^[[:space:]]*(#|$) ]] && continue
        [[ "$line" =~ ^[[:space:]]*([A-Z_]+)=(.*)$ ]] || { log "WARNING: ignoring a line in $1 that is not KEY=VALUE"; continue; }
        key="${BASH_REMATCH[1]}"
        value="${BASH_REMATCH[2]}"
        if [[ "$value" =~ ^\"(.*)\"[[:space:]]*$ || "$value" =~ ^\'(.*)\'[[:space:]]*$ ]]; then
            value="${BASH_REMATCH[1]}"
        fi
        case "$key" in
            WIFI_IFACE|CLIENT_IFACE|HOTSPOT_MODE|PREFERRED_SSID|PREFERRED_PASSWORD|HOTSPOT_SSID|HOTSPOT_PASSWORD|HOTSPOT_OPEN)
                printf -v "$key" '%s' "$value" ;;
            *) log "WARNING: unknown setting $key in $1 (ignored)" ;;
        esac
    done < "$1"
}

WIFI_IFACE="" CLIENT_IFACE="" HOTSPOT_MODE="" PREFERRED_SSID="" PREFERRED_PASSWORD="" HOTSPOT_SSID="" HOTSPOT_PASSWORD="" HOTSPOT_OPEN=""
read_config "$ENV_FILE"

HOTSPOT_SSID="${HOTSPOT_SSID:-$DEFAULT_HOTSPOT_SSID}"
HOTSPOT_MODE="${HOTSPOT_MODE:-fallback}"
case "$HOTSPOT_MODE" in
    fallback|always|off) ;;
    *) die "HOTSPOT_MODE in $ENV_FILE must be fallback, always or off." ;;
esac

# PREFERRED_SSID may be empty: no Wi-Fi of its own to look for. A Wi-Fi
# connection NetworkManager makes by itself (e.g. one set in Raspberry Pi
# Imager) is then kept, and the hotspot opens only without one.
# PREFERRED_PASSWORD may be empty too: an open network.
if [[ -n "$PREFERRED_PASSWORD" ]] && (( ${#PREFERRED_PASSWORD} < 8 || ${#PREFERRED_PASSWORD} > 64 )); then
    die "PREFERRED_PASSWORD in $ENV_FILE must be 8 to 63 characters (or 64 hex digits), or empty for an open network."
fi
# An open hotspot (no password) only when asked for in so many words
# (HOTSPOT_OPEN=yes: the Outpost OS image's first start, until its setup in
# the browser chose a password); an empty password alone is a mistake.
if [[ -z "$HOTSPOT_PASSWORD" ]]; then
    [[ "$HOTSPOT_OPEN" == yes ]] || die "HOTSPOT_PASSWORD not set in $ENV_FILE (8 to 63 characters; HOTSPOT_OPEN=yes for an open hotspot)."
    log "WARNING: the hotspot is open (no password, HOTSPOT_OPEN=yes in $ENV_FILE)."
else
    # the old example value is public: a hotspot with it is open to anyone nearby
    if [[ "$HOTSPOT_PASSWORD" == "hotspotpassword" ]]; then
        die "HOTSPOT_PASSWORD in $ENV_FILE is still the example value. Set your own (8 to 63 characters)."
    fi
    if (( ${#HOTSPOT_PASSWORD} < 8 || ${#HOTSPOT_PASSWORD} > 63 )); then
        die "HOTSPOT_PASSWORD in $ENV_FILE must be 8 to 63 characters (WPA2)."
    fi
fi

command -v nmcli >/dev/null 2>&1 || die "nmcli not found. Is NetworkManager installed?"

# NetworkManager's Wi-Fi switch: off, every Wi-Fi interface is
# "unavailable" (Raspberry Pi OS ships it off until a Wi-Fi country is set)
if [[ "$(nmcli radio wifi 2>/dev/null || true)" != enabled ]]; then
    log "Wi-Fi is switched off in NetworkManager: switching it on."
    command -v rfkill >/dev/null 2>&1 && rfkill unblock wifi 2>/dev/null || true
    nmcli radio wifi on || log "WARNING: could not switch the Wi-Fi on (nmcli radio wifi on)."
fi

# WiFi interfaces as "device<TAB>state<TAB>connection", one per line.
list_wifi_ifaces() {
    nmcli -t -f DEVICE,TYPE,STATE,CONNECTION device status 2>/dev/null \
        | awk -F: '$2=="wifi" {printf "%s\t%s\t%s\n", $1, $3, $4}'
}

iface_exists() {
    nmcli -t -f DEVICE device status 2>/dev/null | awk -v d="$1" '$0==d {f=1} END {exit !f}'
}

# Writes WIFI_IFACE=<iface> into ENV_FILE (replacing or appending it).
save_iface() {
    local tmp
    tmp=$(mktemp "${ENV_FILE}.XXXXXX")
    awk -v v="$1" '
        /^[[:space:]]*WIFI_IFACE=/ { print "WIFI_IFACE=" v; done=1; next }
        { print }
        END { if (!done) print "WIFI_IFACE=" v }
    ' "$ENV_FILE" > "$tmp"
    chmod 600 "$tmp"
    # on disk before it replaces the file: a power cut leaves the old or the new one, never an empty one
    sync "$tmp"
    mv "$tmp" "$ENV_FILE"
    sync "$(dirname "$ENV_FILE")"
}

# Asks which WiFi interface to use. Sets WIFI_IFACE.
choose_iface() {
    local lines=() line default_idx=1 i=1 answer dev state con
    while IFS= read -r line; do
        [[ -n "$line" ]] && lines+=("$line")
    done < <(list_wifi_ifaces)

    if [[ ${#lines[@]} -eq 0 ]]; then
        die "No WiFi interface found (see: nmcli device status)."
    fi

    echo "WiFi interfaces:"
    for line in "${lines[@]}"; do
        IFS=$'\t' read -r dev state con <<< "$line"
        [[ "$dev" == "${WIFI_IFACE:-}" ]] && default_idx=$i
        printf '  %d) %-12s %-14s %s\n' "$i" "$dev" "$state" "${con:+($con)}"
        i=$((i + 1))
    done

    while true; do
        printf 'Start the hotspot on which interface? [%d] ' "$default_idx"
        read -r answer </dev/tty || answer=""
        answer="${answer:-$default_idx}"
        if [[ "$answer" =~ ^[0-9]+$ ]] && (( answer >= 1 && answer <= ${#lines[@]} )); then
            IFS=$'\t' read -r dev state con <<< "${lines[answer-1]}"
            break
        fi
        echo "Please enter a number between 1 and ${#lines[@]}."
    done

    if [[ "$dev" != "${WIFI_IFACE:-}" ]]; then
        printf 'Use %s at boot too (save it in %s)? [y/N] ' "$dev" "$ENV_FILE"
        read -r answer </dev/tty || answer=""
        case "$answer" in
            [yY]*) save_iface "$dev"; log "Saved WIFI_IFACE=$dev in $ENV_FILE." ;;
        esac
    fi
    WIFI_IFACE="$dev"
}

if [[ -n "$IFACE_ARG" ]]; then
    WIFI_IFACE="$IFACE_ARG"
elif [[ -t 0 && -t 1 ]] && ! $APPLY; then
    choose_iface
fi

: "${WIFI_IFACE:?WIFI_IFACE not set in $ENV_FILE}"

if ! iface_exists "$WIFI_IFACE"; then
    die "WiFi interface '$WIFI_IFACE' not found. Check WIFI_IFACE in $ENV_FILE (see: nmcli device status)."
fi

wait_for_wifi_device() {
    local tries=10
    while (( tries > 0 )); do
        local state
        state=$(nmcli -t -f DEVICE,STATE device status | awk -F: -v d="$WIFI_IFACE" '$1==d {print $2}')
        if [[ "$state" != "unavailable" && "$state" != "unmanaged" ]]; then
            return 0
        fi
        sleep 1
        ((tries--))
    done
    return 1
}

wait_for_wifi_device || log "WARNING: WiFi device '$WIFI_IFACE' did not reach a ready state in time; continuing anyway."

scan_for_preferred_ssid() {
    nmcli device wifi rescan ifname "$WIFI_IFACE" >/dev/null 2>&1 || true
    # Give the adapter a moment to collect scan results.
    sleep 5
    local ssids
    # captured first: `nmcli | grep -q` fails at random under pipefail
    ssids="$(nmcli -t -f SSID device wifi list ifname "$WIFI_IFACE" 2>/dev/null || true)"
    grep -Fxq -- "$PREFERRED_SSID" <<< "$ssids"
}

# has_connection NAME [--active] - whether NetworkManager has (or runs) that profile
has_connection() {
    local names
    names="$(nmcli -t -f NAME connection show ${2:+"$2"} 2>/dev/null || true)"
    grep -Fxq -- "$1" <<< "$names"
}

# ensure_preferred_profile IFACE - the profile for PREFERRED_SSID, bound to
# IFACE; made anew each time, so a change between a secured and an open
# network leaves nothing of the old one behind.
ensure_preferred_profile() {
    local -a security=()
    [[ -n "$PREFERRED_PASSWORD" ]] && security=(wifi-sec.key-mgmt wpa-psk wifi-sec.psk "$PREFERRED_PASSWORD")
    if has_connection "$PREFERRED_CON_NAME"; then
        nmcli connection delete "$PREFERRED_CON_NAME" >/dev/null 2>&1 || true
    fi
    nmcli connection add \
        type wifi \
        ifname "$1" \
        con-name "$PREFERRED_CON_NAME" \
        ssid "$PREFERRED_SSID" \
        ${security[@]+"${security[@]}"} \
        connection.autoconnect yes \
        connection.autoconnect-priority 100 >/dev/null
}

# join_preferred IFACE - connects IFACE to PREFERRED_SSID now (up to 45 s)
join_preferred() {
    ensure_preferred_profile "$1"
    nmcli --wait 45 connection up "$PREFERRED_CON_NAME" ifname "$1"
}

# hotspot_on - starts the hotspot on WIFI_IFACE (left alone when it runs
# there already with the configured name and password; started again when
# they changed, e.g. the first password chosen for an open hotspot)
hotspot_on() {
    local dev
    dev="$(nmcli -t -f NAME,DEVICE connection show --active 2>/dev/null | awk -F: -v c="$HOTSPOT_CON_NAME" '$1==c {print $2; exit}' || true)"
    if [[ "$dev" == "$WIFI_IFACE" ]] && hotspot_profile_current; then
        ensure_hotspot_profile
        log "Hotspot '$HOTSPOT_SSID' already runs on $WIFI_IFACE."
        return 0
    fi
    [[ -n "$dev" ]] && deactivate_connection "$HOTSPOT_CON_NAME"
    local kind="WPA2"
    [[ -n "$HOTSPOT_PASSWORD" ]] || kind="open, no password"
    log "Starting hotspot '$HOTSPOT_SSID' on $WIFI_IFACE ($kind) ..."
    ensure_hotspot_profile
    nmcli connection up "$HOTSPOT_CON_NAME" ifname "$WIFI_IFACE" \
        || die "Failed to start hotspot '$HOTSPOT_SSID'."
    log "Hotspot '$HOTSPOT_SSID' is active."
}

# hotspot_profile_current - the hotspot profile exists with the configured
# name and security (WPA2 with HOTSPOT_PASSWORD, or none for an open one)
hotspot_profile_current() {
    local ssid mgmt psk
    has_connection "$HOTSPOT_CON_NAME" || return 1
    ssid="$(nmcli -e no -g 802-11-wireless.ssid connection show "$HOTSPOT_CON_NAME" 2>/dev/null || true)"
    mgmt="$(nmcli -e no -g 802-11-wireless-security.key-mgmt connection show "$HOTSPOT_CON_NAME" 2>/dev/null || true)"
    psk="$(nmcli -s -e no -g 802-11-wireless-security.psk connection show "$HOTSPOT_CON_NAME" 2>/dev/null || true)"
    [[ "$ssid" == "$HOTSPOT_SSID" ]] || return 1
    if [[ -n "$HOTSPOT_PASSWORD" ]]; then
        [[ "$mgmt" == wpa-psk && "$psk" == "$HOTSPOT_PASSWORD" ]]
    else
        [[ -z "$mgmt" ]]
    fi
}

# ensure_hotspot_profile - the hotspot profile as configured: kept when its
# name and security are current, else made anew (a change between an open
# and a secured hotspot leaves nothing of the old one behind)
ensure_hotspot_profile() {
    local -a security=()
    [[ -n "$HOTSPOT_PASSWORD" ]] && security=(wifi-sec.key-mgmt wpa-psk wifi-sec.psk "$HOTSPOT_PASSWORD")
    if hotspot_profile_current; then
        nmcli connection modify "$HOTSPOT_CON_NAME" \
            connection.interface-name "$WIFI_IFACE" \
            connection.autoconnect no
        return 0
    fi
    if has_connection "$HOTSPOT_CON_NAME"; then
        nmcli connection delete "$HOTSPOT_CON_NAME" >/dev/null 2>&1 || true
    fi
    nmcli connection add \
        type wifi \
        ifname "$WIFI_IFACE" \
        con-name "$HOTSPOT_CON_NAME" \
        ssid "$HOTSPOT_SSID" \
        802-11-wireless.mode ap \
        802-11-wireless.band bg \
        ipv4.method shared \
        ipv6.method ignore \
        ${security[@]+"${security[@]}"} \
        connection.autoconnect no >/dev/null
}

deactivate_connection() {
    local name="$1"
    if has_connection "$name" --active; then
        log "Deactivating connection '$name'"
        nmcli connection down "$name" >/dev/null 2>&1 || true
    fi
}

# own_wifi_profiles - Wi-Fi profiles NetworkManager connects by itself,
# other than ours (e.g. the one Raspberry Pi Imager writes), one per line.
own_wifi_profiles() {
    local out name type auto
    out="$(nmcli -t -f NAME,TYPE,AUTOCONNECT connection show 2>/dev/null || true)"
    while IFS=: read -r name type auto; do
        [[ "$type" == 802-11-wireless && "$auto" == yes ]] || continue
        [[ "$name" == "$HOTSPOT_CON_NAME" || "$name" == "$PREFERRED_CON_NAME" ]] && continue
        printf '%s\n' "$name"
    done <<< "$out"
}

# client_connected - WIFI_IFACE is connected as a client by a profile of
# NetworkManager's own; waits up to 30 s for it at boot, not at all
# without such a profile.
client_connected() {
    local tries=30 line
    [[ -n "$(own_wifi_profiles)" ]] || return 1
    while (( tries > 0 )); do
        line="$(nmcli -t -f DEVICE,STATE,CONNECTION device status 2>/dev/null | awk -F: -v d="$WIFI_IFACE" '$1==d {print $2 ":" $3}')"
        if [[ "${line%%:*}" == connected && "${line#*:}" != "$HOTSPOT_CON_NAME" ]]; then
            log "$WIFI_IFACE is connected to '${line#*:}': keeping it."
            return 0
        fi
        sleep 1
        ((tries--))
    done
    return 1
}

# other_connection SECONDS - the Pi is connected some other way than the
# hotspot: a cable, a joined Wi-Fi or a mobile modem; waits up to SECONDS.
# Bridges (Podman's) and other virtual devices don't count.
other_connection() {
    local tries="$1" out dev type state con
    while :; do
        out="$(nmcli -t -e no -f DEVICE,TYPE,STATE,CONNECTION device status 2>/dev/null || true)"
        while IFS=: read -r dev type state con; do
            case "$type" in ethernet | wifi | gsm) ;; *) continue ;; esac
            [[ "$state" == connected* && "$con" != "$HOTSPOT_CON_NAME" ]] || continue
            log "Connected on $dev ('$con')."
            return 0
        done <<< "$out"
        (( tries > 0 )) || return 1
        sleep 1
        ((tries--))
    done
}

# HOTSPOT_MODE=always: the hotspot on WIFI_IFACE, a preferred WLAN only on
# another interface (CLIENT_IFACE)
if [[ "$HOTSPOT_MODE" == always && $FORCE_HOTSPOT == false ]]; then
    joined=0
    # the preferred profile must not hold the hotspot's interface
    preferred_dev="$(nmcli -t -f NAME,DEVICE connection show --active 2>/dev/null | awk -F: -v c="$PREFERRED_CON_NAME" '$1==c {print $2; exit}' || true)"
    [[ "$preferred_dev" == "$WIFI_IFACE" ]] && deactivate_connection "$PREFERRED_CON_NAME"
    # nothing to join on a second interface: our client profile goes, so
    # NetworkManager doesn't bring it up on the hotspot's interface at boot
    if [[ -z "$PREFERRED_SSID" || -z "$CLIENT_IFACE" || "$CLIENT_IFACE" == "$WIFI_IFACE" ]] && has_connection "$PREFERRED_CON_NAME"; then
        log "No Wi-Fi to join on a second interface: removing the '$PREFERRED_CON_NAME' profile."
        nmcli connection delete "$PREFERRED_CON_NAME" >/dev/null 2>&1 || true
    fi
    if [[ -n "$PREFERRED_SSID" && -n "$CLIENT_IFACE" && "$CLIENT_IFACE" != "$WIFI_IFACE" ]]; then
        if iface_exists "$CLIENT_IFACE"; then
            log "Joining '$PREFERRED_SSID' on $CLIENT_IFACE ..."
            if join_preferred "$CLIENT_IFACE"; then
                log "Connected to '$PREFERRED_SSID' on $CLIENT_IFACE."
            else
                log "WARNING: Failed to connect to '$PREFERRED_SSID' on $CLIENT_IFACE."
                joined=3
            fi
        else
            log "WARNING: CLIENT_IFACE '$CLIENT_IFACE' not found: not joining '$PREFERRED_SSID'."
            joined=3
        fi
    fi
    hotspot_on
    exit "$joined"
fi

# HOTSPOT_MODE=off: no hotspot, the preferred WLAN joined if there is one
# (on CLIENT_IFACE, else WIFI_IFACE); the hotspot opens anyway on
# WIFI_IFACE when the Pi has no other connection, so it stays reachable
if [[ "$HOTSPOT_MODE" == off && $FORCE_HOTSPOT == false ]]; then
    join_iface="${CLIENT_IFACE:-$WIFI_IFACE}"
    deactivate_connection "$HOTSPOT_CON_NAME"
    if [[ -n "$PREFERRED_SSID" ]]; then
        if iface_exists "$join_iface"; then
            log "Joining '$PREFERRED_SSID' on $join_iface ..."
            if join_preferred "$join_iface"; then
                log "Connected to '$PREFERRED_SSID' on $join_iface."
            else
                log "WARNING: Failed to connect to '$PREFERRED_SSID' on $join_iface."
            fi
        else
            log "WARNING: interface '$join_iface' not found: not joining '$PREFERRED_SSID'."
        fi
    fi
    # at boot a cable's address may take a while; after --apply it is there
    wait_s=30
    $APPLY && wait_s=10
    if other_connection "$wait_s"; then
        log "Hotspot off (HOTSPOT_MODE=off)."
        exit 0
    fi
    log "WARNING: the hotspot is off (HOTSPOT_MODE=off), but the Pi has no other connection: opening it so the Pi can be reached."
    hotspot_on
    exit 4
fi

# --apply in fallback mode: join the preferred WLAN without scanning (the
# hotspot may hold the radio), else the hotspot again
if $APPLY && ! $FORCE_HOTSPOT && [[ -n "$PREFERRED_SSID" ]]; then
    log "Joining '$PREFERRED_SSID' on $WIFI_IFACE ..."
    deactivate_connection "$HOTSPOT_CON_NAME"
    if join_preferred "$WIFI_IFACE"; then
        log "Connected to '$PREFERRED_SSID'."
        exit 0
    fi
    log "WARNING: Failed to connect to '$PREFERRED_SSID'. Falling back to hotspot."
    hotspot_on
    exit 3
fi

if ! $FORCE_HOTSPOT && [[ -z "$PREFERRED_SSID" ]]; then
    if client_connected; then
        exit 0
    fi
    log "No preferred SSID set and no Wi-Fi connection."
    FORCE_HOTSPOT=true
elif $FORCE_HOTSPOT; then
    log "Hotspot requested: not looking for '$PREFERRED_SSID'."
else
    log "Scanning for preferred SSID '$PREFERRED_SSID' on $WIFI_IFACE ..."
fi

if ! $FORCE_HOTSPOT && scan_for_preferred_ssid; then
    log "Preferred SSID '$PREFERRED_SSID' found. Connecting as client."
    deactivate_connection "$HOTSPOT_CON_NAME"
    if join_preferred "$WIFI_IFACE"; then
        log "Connected to '$PREFERRED_SSID'."
        exit 0
    else
        log "WARNING: Failed to connect to '$PREFERRED_SSID'. Falling back to hotspot."
    fi
elif ! $FORCE_HOTSPOT; then
    log "Preferred SSID '$PREFERRED_SSID' not found."
fi

deactivate_connection "$PREFERRED_CON_NAME"
hotspot_on
