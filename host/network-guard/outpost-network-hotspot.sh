#!/usr/bin/env bash
#
# outpost-network-hotspot.sh
#
# Switches the Pi's Wi-Fi hotspot on or off for Outpost's Network module.
# The module runs in a rootless container and can't control
# NetworkManager, so it writes "on" or "off" to
# <NETWORK_DATA_DIR>/hotspot.request and this script, run as root by
# outpost-network-hotspot.service whenever that file changes
# (outpost-network-hotspot.path):
#
#   on:   starts the hotspot. With host/hotspot-pi installed it also
#         makes it the boot setting (HOTSPOT_MODE=always on that interface
#         in /etc/hotspot-fallback.env, applied with hotspot-fallback.sh
#         --apply); otherwise it brings up the existing NetworkManager
#         profile, until the next boot.
#   off:  stops the hotspot. With host/hotspot-pi installed it stays off
#         at every start (HOTSPOT_MODE=off; it still opens at boot when the
#         Pi has no other connection) and is refused while the hotspot is
#         the Pi's only connection; otherwise the profile goes down until
#         the next boot. NetworkManager then joins the preferred Wi-Fi.
#
#   wifi: the Wi-Fi settings an admin chose on the Network screen (in the
#         browser or the terminal app): the Wi-Fi country, which interface runs
#         the hotspot and which joins a Wi-Fi, the hotspot's password
#         (required while the hotspot is open: the image's first start
#         opens it without one), from
#         <NETWORK_DATA_DIR>/wifi-setup.request
#         (KEY=VALUE, mode 600, removed once read). Written to
#         /etc/hotspot-fallback.env and applied with hotspot-fallback.sh
#         --apply; when the Wi-Fi can't be joined, the previous settings
#         are put back (the hotspot returns) and the error reported.
#   scan: looks for Wi-Fi networks nearby, for the same settings.
#
# and reports back in <NETWORK_DATA_DIR>/hotspot.json (with the Wi-Fi
# interfaces, the networks seen and the current Wi-Fi settings).
#
# The request file is written by an unprivileged user: only "on", "on
# IFACE", "off", "wifi" and "scan" are accepted, IFACE being a Wi-Fi device
# NetworkManager knows (install.sh lets the user pick it). "on IFACE"
# starts the hotspot on that interface (moving it there if it runs on
# another one). This script is not run at boot (hotspot-fallback.service
# applies the boot setting there); only a change of the file triggers it.
#
# Config: /etc/outpost-network-guard.env (DATA_DIR=..., optional
# HOTSPOT_CONNECTION=<NetworkManager profile>, default pi-hotspot).
#
# Usage: sudo outpost-network-hotspot.sh [--report]
#   --report   only write hotspot.json (used by the installer)

set -euo pipefail

ENV_FILE="/etc/outpost-network-guard.env"
FALLBACK_BIN="/usr/local/bin/hotspot-fallback.sh"
LOG_TAG="outpost-network-hotspot"

log() {
    logger -t "$LOG_TAG" "$*" 2>/dev/null || true
    echo "[$LOG_TAG] $*"
}

if [[ $EUID -ne 0 ]]; then
    echo "This script must be run as root." >&2
    exit 1
fi

REPORT_ONLY=false
case "${1:-}" in
    --report) REPORT_ONLY=true ;;
    "") ;;
    *) echo "Usage: sudo $0 [--report]" >&2; exit 1 ;;
esac

[[ -f "$ENV_FILE" ]] || { log "ERROR: $ENV_FILE not found."; exit 1; }
DATA_DIR="$(sed -n 's/^DATA_DIR=//p' "$ENV_FILE" | head -n 1)"
CON="$(sed -n 's/^HOTSPOT_CONNECTION=//p' "$ENV_FILE" | head -n 1)"
CON="${CON:-pi-hotspot}"
[[ -n "$DATA_DIR" && -d "$DATA_DIR" ]] || { log "ERROR: data folder '$DATA_DIR' not found (drive not mounted?)."; exit 1; }

REQUEST_FILE="$DATA_DIR/hotspot.request"
WIFI_REQUEST_FILE="$DATA_DIR/wifi-setup.request"
STATUS="$DATA_DIR/hotspot.json"
FALLBACK_ENV="/etc/hotspot-fallback.env"
# root's own: the last networks seen (setup.pending: left by older images'
# first start, removed once a choice applied)
STATE_DIR="/var/lib/outpost-network"
SETUP_PENDING="$STATE_DIR/setup.pending"
NETWORKS_CACHE="$STATE_DIR/networks"

json_str() {
    if [[ -n "$1" ]]; then
        printf '"%s"' "$(printf '%s' "$1" | tr -d '"\\\n' | head -c 300)"
    else
        printf 'null'
    fi
}

# write hotspot.json without following a symlink someone placed there
report() {
    local request="$1" error="$2" tmp json
    report_wifi || true
    json="{\"applied_at\": $(date +%s), \"request\": $(json_str "$request"), \"connection\": $(json_str "$CON"), \"error\": $(json_str "$error"), $(report_setup)}"
    tmp="$(mktemp "$DATA_DIR/.hotspot.json.XXXXXX")"
    printf '%s\n' "$json" > "$tmp"
    chmod 644 "$tmp"
    chown "$(stat -c %u:%g "$DATA_DIR")" "$tmp" 2>/dev/null || true
    mv -f "$tmp" "$STATUS"
    # the Outpost OS image's console note (the hotspot's QR code only while
    # it runs): written again, in the background; nothing elsewhere
    if [[ -n "$request" && "$request" != scan && -f /etc/systemd/system/outpost-banner.service ]]; then
        systemctl start --no-block outpost-banner.service >/dev/null 2>&1 || true
    fi
}

# json_exact VALUE - VALUE as a JSON string, every character kept (a Wi-Fi
# password may hold quotes or backslashes); null when empty
json_exact() {
    if [[ -z "$1" ]]; then printf 'null'; return; fi
    printf '"%s"' "$(printf '%s' "$1" | LC_ALL=C tr -d '\000-\037' | sed 's/\\/\\\\/g; s/"/\\"/g')"
}

# hotspot-wifi.json: the hotspot profile's network name and password, for
# the join QR code in the web app (core decides who sees it). Mode 600,
# owned like the data folder, so only Outpost's user (and its containers)
# can read it. Removed when there is no profile.
report_wifi() {
    local ssid psk tmp wifi="$DATA_DIR/hotspot-wifi.json"
    ssid="$(nmcli -s -g 802-11-wireless.ssid connection show "$CON" 2>/dev/null || true)"
    psk="$(nmcli -s -g 802-11-wireless-security.psk connection show "$CON" 2>/dev/null || true)"
    if [[ -z "$ssid" ]]; then
        [[ -L "$wifi" ]] || rm -f "$wifi"
        return 0
    fi
    tmp="$(mktemp "$DATA_DIR/.hotspot-wifi.json.XXXXXX")"
    chmod 600 "$tmp"
    printf '{"ssid": %s, "password": %s}\n' "$(json_exact "$ssid")" "$(json_exact "$psk")" > "$tmp"
    chown "$(stat -c %u:%g "$DATA_DIR")" "$tmp" 2>/dev/null || true
    mv -f "$tmp" "$wifi"
}

fail() {
    log "ERROR: $2"
    report "$1" "$2"
    exit 1
}

# fallback_value KEY - a value of /etc/hotspot-fallback.env (read, never sourced)
# replace_fallback TMP - TMP becomes hotspot-fallback's config, on disk
# before it takes the name: a power cut leaves the old or the new file,
# never an empty one (hotspot-fallback.sh refuses to start without settings)
replace_fallback() {
    chmod 600 "$1"
    sync "$1"
    mv -f "$1" "$FALLBACK_ENV"
    sync "$(dirname "$FALLBACK_ENV")"
}

fallback_value() {
    [[ -f "$FALLBACK_ENV" ]] || return 0
    sed -n "s/^[[:space:]]*$1=//p" "$FALLBACK_ENV" | tail -n 1 | sed 's/^"\(.*\)"[[:space:]]*$/\1/; s/^'"'"'\(.*\)'"'"'[[:space:]]*$/\1/'
}

# wifi_devices - "device:state:connection" of every Wi-Fi interface
wifi_devices() {
    local out dev type state con
    out="$(nmcli -t -e no -f DEVICE,TYPE,STATE,CONNECTION device status 2>/dev/null || true)"
    while IFS=: read -r dev type state con; do
        [[ "$type" == wifi ]] || continue
        # p2p-dev-wlan0 and the like are not radios of their own
        [[ "$dev" == p2p-* ]] && continue
        printf '%s:%s:%s\n' "$dev" "$state" "$con"
    done <<< "$out"
}

# ap_mode IFACE - whether IFACE can run a hotspot (access-point mode): yes,
# no, or empty when NetworkManager doesn't say (many USB Wi-Fi sticks can't)
ap_mode() {
    local v
    v="$(nmcli -g WIFI-PROPERTIES.AP device show "$1" 2>/dev/null || true)"
    case "$v" in
        yes | no) printf '%s\n' "$v" ;;
    esac
}

# networks - "signal:security:ssid" of the networks seen nearby, strongest
# first, one per name; the last list seen when none is at hand now (a radio
# that runs the hotspot does not scan)
networks() {
    local out
    out="$(nmcli -t -e no -f SIGNAL,SECURITY,SSID device wifi list --rescan no 2>/dev/null || true)"
    out="$(awk -F: 'NF >= 3 { ssid = $0; sub(/^[^:]*:[^:]*:/, "", ssid); if (ssid != "" && !(ssid in seen)) { seen[ssid] = 1; print } }' <<< "$(sort -t: -k1,1nr <<< "$out")" | head -n 40 || true)"
    if [[ -n "$out" ]]; then
        mkdir -p "$STATE_DIR" && chmod 700 "$STATE_DIR"
        printf '%s\n' "$out" > "$NETWORKS_CACHE"
        printf '%s\n' "$out"
    elif [[ -f "$NETWORKS_CACHE" ]]; then
        cat "$NETWORKS_CACHE"
    fi
}

# report_setup - the Wi-Fi part of hotspot.json: the
# interfaces, the networks nearby and the current settings (no password)
report_setup() {
    local devs="" nets="" line dev state con sig sec ssid sep="" ap
    while IFS=: read -r dev state con; do
        [[ -n "$dev" ]] || continue
        case "$(ap_mode "$dev")" in yes) ap=true ;; no) ap=false ;; *) ap=null ;; esac
        devs+="$sep{\"device\": $(json_exact "$dev"), \"state\": $(json_exact "$state"), \"connection\": $(json_exact "$con"), \"ap\": $ap}"
        sep=", "
    done <<< "$(wifi_devices)"
    sep=""
    while IFS= read -r line; do
        [[ -n "$line" ]] || continue
        IFS=: read -r sig sec ssid <<< "$line"
        [[ "$sig" =~ ^[0-9]+$ ]] || sig=0
        nets+="$sep{\"ssid\": $(json_exact "$ssid"), \"signal\": $sig, \"secure\": $([[ -n "$sec" && "$sec" != "--" ]] && echo true || echo false)}"
        sep=", "
    done <<< "$(networks)"
    local open=false
    [[ -f "$FALLBACK_ENV" && -z "$(fallback_value HOTSPOT_PASSWORD)" ]] && open=true
    printf '"hostname": %s, "wifi_devices": [%s], "networks": [%s], "wifi": {"hotspot_iface": %s, "hotspot_mode": %s, "client_iface": %s, "ssid": %s, "country": %s, "hotspot_open": %s}' \
        "$(json_exact "$(hostname)")" "$devs" "$nets" \
        "$(json_exact "$(fallback_value WIFI_IFACE)")" "$(json_exact "$(fallback_value HOTSPOT_MODE)")" \
        "$(json_exact "$(fallback_value CLIENT_IFACE)")" "$(json_exact "$(fallback_value PREFERRED_SSID)")" \
        "$(json_exact "$(wifi_country)")" "$open"
}

# wifi_country - the Wi-Fi country set on this Pi (two letters), or nothing
# (none set: "00", the channels allowed everywhere)
wifi_country() {
    local code=""
    if command -v raspi-config >/dev/null 2>&1; then
        code="$(raspi-config nonint get_wifi_country 2>/dev/null || true)"
    fi
    if [[ -z "$code" ]] && command -v iw >/dev/null 2>&1; then
        code="$(iw reg get 2>/dev/null | sed -n 's/^country \([A-Z0-9]\{2\}\):.*/\1/p' | head -n 1 || true)"
    fi
    [[ "$code" =~ ^[A-Z]{2}$ ]] && printf '%s' "$code"
    return 0
}

# set_wifi_country CODE - the Wi-Fi country (which channels and power the
# radios may use), kept across starts: raspi-config writes it to the
# kernel's command line; without it only for this start (iw)
set_wifi_country() {
    [[ "$1" =~ ^[A-Z]{2}$ ]] || return 1
    [[ "$1" == "$(wifi_country)" ]] && return 0
    if command -v raspi-config >/dev/null 2>&1; then
        raspi-config nonint do_wifi_country "$1" >/dev/null 2>&1 || return 1
    else
        iw reg set "$1" || return 1
    fi
    log "Wi-Fi country set to $1."
}

# ascii_printable VALUE - only printable ASCII (space to tilde). In the C
# locale: under the Pi's en_GB.UTF-8 the range [ -~] follows collation and
# leaves the letters out, so every password failed.
ascii_printable() {
    local LC_ALL=C
    [[ "$1" =~ ^[\ -~]+$ ]]
}

# is_wifi_device IFACE - a plain name of one of this Pi's Wi-Fi interfaces
is_wifi_device() {
    [[ "$1" =~ ^[A-Za-z0-9._-]{1,15}$ ]] || return 1
    local devs
    devs="$(wifi_devices | cut -d: -f1)"
    grep -Fxq -- "$1" <<< "$devs"
}

# set_fallback KEY VALUE - one setting of /etc/hotspot-fallback.env (600)
set_fallback() {
    local tmp
    tmp="$(mktemp "$FALLBACK_ENV.XXXXXX")"
    # through the environment: awk -v would turn backslashes in a password into escapes
    K="$1" V="$2" awk '
        BEGIN { k = ENVIRON["K"]; line = k "=\"" ENVIRON["V"] "\"" }
        $0 ~ "^[[:space:]]*" k "=" { if (!done) print line; done=1; next }
        { print }
        END { if (!done) print line }
    ' "$FALLBACK_ENV" > "$tmp"
    replace_fallback "$tmp"
}

# saved_password SSID - the password NetworkManager or the fallback config
# already has for SSID (e.g. from Raspberry Pi Imager or outpost.conf)
saved_password() {
    local name type psk out
    if [[ "$1" == "$(fallback_value PREFERRED_SSID)" ]]; then
        psk="$(fallback_value PREFERRED_PASSWORD)"
        [[ -n "$psk" ]] && { printf '%s' "$psk"; return 0; }
    fi
    out="$(nmcli -t -e no -f NAME,TYPE connection show 2>/dev/null || true)"
    while IFS=: read -r name type; do
        [[ "$type" == 802-11-wireless && "$name" != "$CON" ]] || continue
        [[ "$(nmcli -g 802-11-wireless.ssid connection show "$name" 2>/dev/null || true)" == "$1" ]] || continue
        psk="$(nmcli -s -g 802-11-wireless-security.psk connection show "$name" 2>/dev/null || true)"
        [[ -n "$psk" ]] && { printf '%s' "$psk"; return 0; }
    done <<< "$out"
    return 0
}

# apply_wifi_setup - the "wifi" request (see the top)
apply_wifi_setup() {
    local line key value hotspot_iface="" join_iface="" ssid="" password="" country="" hotspot_password="" backup rc out
    # read once, then gone, whatever comes next: it may hold a password
    out=""
    [[ -f "$WIFI_REQUEST_FILE" && ! -L "$WIFI_REQUEST_FILE" ]] && out="$(head -c 1024 "$WIFI_REQUEST_FILE")"
    rm -f "$WIFI_REQUEST_FILE"
    [[ -n "$out" ]] || fail wifi "No Wi-Fi settings to apply (wifi-setup.request is missing)."
    while IFS= read -r line; do
        [[ "$line" =~ ^([A-Z_]+)=(.*)$ ]] || continue
        key="${BASH_REMATCH[1]}"
        value="${BASH_REMATCH[2]}"
        case "$key" in
            HOTSPOT_IFACE) hotspot_iface="$value" ;;
            JOIN_IFACE) join_iface="$value" ;;
            JOIN_SSID) ssid="$value" ;;
            JOIN_PASSWORD) password="$value" ;;
            COUNTRY) country="$value" ;;
            HOTSPOT_PASSWORD) hotspot_password="$value" ;;
        esac
    done <<< "$out"

    [[ -n "$hotspot_iface" || -n "$join_iface" ]] || fail wifi "Choose an interface for the hotspot or for joining a Wi-Fi."
    [[ -z "$hotspot_iface" ]] || is_wifi_device "$hotspot_iface" || fail wifi "'$hotspot_iface' is not a Wi-Fi interface of this Pi."
    [[ -z "$join_iface" ]] || is_wifi_device "$join_iface" || fail wifi "'$join_iface' is not a Wi-Fi interface of this Pi."
    [[ -z "$hotspot_iface" || "$(ap_mode "$hotspot_iface")" != no ]] || fail wifi "'$hotspot_iface' can't run a hotspot (no access-point mode): choose another interface for it."
    [[ "$hotspot_iface" != "$join_iface" ]] || fail wifi "One interface can't run the hotspot and join a Wi-Fi."
    if [[ -n "$join_iface" ]]; then
        (( ${#ssid} >= 1 && ${#ssid} <= 32 )) || fail wifi "The Wi-Fi name must be 1 to 32 characters."
        [[ "$ssid$password" != *[[:cntrl:]]* && "$ssid$password" != *'"'* ]] || fail wifi "The Wi-Fi name and password must not contain control characters or double quotes."
        [[ -n "$password" ]] || password="$(saved_password "$ssid")"
        if [[ -n "$password" ]] && (( ${#password} < 8 || ${#password} > 63 )) && [[ ! "$password" =~ ^[0-9A-Fa-f]{64}$ ]]; then
            fail wifi "The Wi-Fi password must be 8 to 63 characters."
        fi
    else
        ssid="" password=""
    fi
    [[ -x "$FALLBACK_BIN" && -f "$FALLBACK_ENV" && ! -L "$FALLBACK_ENV" ]] || fail wifi "The hotspot fallback is not installed (host/hotspot-pi)."
    # the hotspot's password: required while it is open (the image's first
    # start); empty otherwise keeps the current one
    if [[ -n "$hotspot_password" ]]; then
        (( ${#hotspot_password} >= 8 && ${#hotspot_password} <= 63 )) || fail wifi "The hotspot password must be 8 to 63 characters."
        ascii_printable "$hotspot_password" && [[ "$hotspot_password" != *'"'* ]] || fail wifi "The hotspot password must be letters, digits and punctuation, without double quotes."
    elif [[ -z "$(fallback_value HOTSPOT_PASSWORD)" ]]; then
        fail wifi "The hotspot is open: choose a password for it (8 to 63 characters)."
    fi
    if [[ -n "$country" ]]; then
        set_wifi_country "$country" || fail wifi "'$country' is not a Wi-Fi country (two letters, e.g. CH)."
    fi

    backup="$(mktemp "$FALLBACK_ENV.before.XXXXXX")"
    cp -p "$FALLBACK_ENV" "$backup"
    if [[ -n "$hotspot_iface" ]]; then
        set_fallback WIFI_IFACE "$hotspot_iface"
        set_fallback HOTSPOT_MODE always
        set_fallback CLIENT_IFACE "$join_iface"
    else
        # no hotspot of its own: the joined interface opens it when its Wi-Fi is out of range
        set_fallback WIFI_IFACE "$join_iface"
        set_fallback HOTSPOT_MODE fallback
        set_fallback CLIENT_IFACE ""
    fi
    set_fallback PREFERRED_SSID "$ssid"
    set_fallback PREFERRED_PASSWORD "$password"
    if [[ -n "$hotspot_password" ]]; then
        set_fallback HOTSPOT_PASSWORD "$hotspot_password"
        set_fallback HOTSPOT_OPEN ""
    fi

    log "Wi-Fi setup: hotspot ${hotspot_iface:-only as fallback}, joining ${ssid:-nothing}${join_iface:+ on $join_iface}."
    # the browser that asked may be on the hotspot that is about to move: let its answer out first
    sleep 3
    rc=0
    out="$("$FALLBACK_BIN" --apply </dev/null 2>&1)" || rc=$?
    if (( rc == 0 )); then
        rm -f "$backup" "$SETUP_PENDING"
        report wifi ""
        log "Wi-Fi setup applied."
        exit 0
    fi
    # back to what worked before: the hotspot returns
    replace_fallback "$backup"
    "$FALLBACK_BIN" --apply </dev/null >/dev/null 2>&1 || true
    if (( rc == 3 )); then
        fail wifi "Could not join '$ssid' (wrong password, or out of range?). The previous settings are back: $(printf '%s' "$out" | grep -v '^\[hotspot-fallback\]' | tail -n 1)"
    fi
    fail wifi "Could not apply the Wi-Fi settings: $(printf '%s' "$out" | tail -n 1)"
}

# scan_networks - the "scan" request: a fresh look on every interface that
# is not the hotspot (a radio that runs it does not scan)
scan_networks() {
    local dev state con
    while IFS=: read -r dev state con; do
        [[ -n "$dev" && "$con" != "$CON" ]] || continue
        nmcli device wifi rescan ifname "$dev" >/dev/null 2>&1 || true
    done <<< "$(wifi_devices)"
    sleep 5
    report scan ""
    log "Scanned for Wi-Fi networks."
    exit 0
}

REQUEST="" IFACE=""
if [[ -f "$REQUEST_FILE" && ! -L "$REQUEST_FILE" ]]; then
    # "on", "off" or "on IFACE"; anything longer is invalid
    read -r REQUEST IFACE _rest < <(head -c 40 "$REQUEST_FILE" | tr -s '[:space:]' ' '; echo) || true
    [[ -z "${_rest:-}" ]] || REQUEST="invalid"
fi

if $REPORT_ONLY || [[ -z "$REQUEST" ]]; then
    report "" ""
    exit 0
fi

case "$REQUEST" in
    on | off) ;;
    wifi | scan) [[ -z "$IFACE" ]] || REQUEST="invalid" ;;
esac
case "$REQUEST" in
    on | off | wifi | scan) ;;
    *) fail "" "Ignored an invalid request (expected on, on IFACE, off, wifi or scan)." ;;
esac
[[ "$REQUEST" == off ]] && IFACE=""

command -v nmcli >/dev/null 2>&1 || fail "$REQUEST" "nmcli not found: the hotspot switch needs NetworkManager"
[[ "$REQUEST" == wifi ]] && apply_wifi_setup
[[ "$REQUEST" == scan ]] && scan_networks

# IFACE comes from an unprivileged file: a plain name of a Wi-Fi device only
if [[ -n "$IFACE" ]]; then
    [[ "$IFACE" =~ ^[A-Za-z0-9._-]{1,15}$ ]] || fail on "Ignored an invalid interface name."
    wifi_devices="$(nmcli -t -f DEVICE,TYPE device status 2>/dev/null | awk -F: '$2=="wifi" {print $1}')"
    grep -Fxq -- "$IFACE" <<< "$wifi_devices" || fail on "'$IFACE' is not a Wi-Fi interface of this Pi (see: nmcli device status)."
    [[ "$(ap_mode "$IFACE")" != no ]] || fail on "'$IFACE' can't run a hotspot (no access-point mode)."
fi

# other_connection - the Pi is connected some other way than the hotspot
# now: a cable, a joined Wi-Fi or a mobile modem (bridges such as Podman's
# don't count)
other_connection() {
    local out dev type state con
    out="$(nmcli -t -e no -f DEVICE,TYPE,STATE,CONNECTION device status 2>/dev/null || true)"
    while IFS=: read -r dev type state con; do
        case "$type" in ethernet | wifi | gsm) ;; *) continue ;; esac
        [[ "$state" == connected* && "$con" != "$CON" ]] && return 0
    done <<< "$out"
    return 1
}

# switch_with_fallback - "on [IFACE]" and "off" with host/hotspot-pi
# installed: the switch is the boot setting too (HOTSPOT_MODE in
# /etc/hotspot-fallback.env), applied with hotspot-fallback.sh --apply; the
# previous settings come back when that fails. on: the hotspot on IFACE (or
# the current WIFI_IFACE) at every start (always), the preferred Wi-Fi kept
# on another interface where there is one. off: no hotspot at any start
# (off), refused while the hotspot is the Pi's only way in; at boot it still
# opens when the Pi has no other connection.
switch_with_fallback() {
    local mode old_iface join_iface target backup rc=0 out modes
    mode="$(fallback_value HOTSPOT_MODE)"
    mode="${mode:-fallback}"
    old_iface="$(fallback_value WIFI_IFACE)"
    # the interface that joins the preferred Wi-Fi in the current mode
    case "$mode" in
        always) join_iface="$(fallback_value CLIENT_IFACE)" ;;
        off) join_iface="$(fallback_value CLIENT_IFACE)"; join_iface="${join_iface:-$old_iface}" ;;
        *) join_iface="$old_iface" ;;
    esac
    [[ -n "$(fallback_value PREFERRED_SSID)" ]] || join_iface=""

    if [[ "$REQUEST" == off ]]; then
        # an older hotspot-fallback.sh refuses to start with HOTSPOT_MODE=off
        modes="$("$FALLBACK_BIN" --modes </dev/null 2>/dev/null || true)"
        grep -qw off <<< "$modes" \
            || fail off "The hotspot fallback on the Pi is from an older version of Outpost and can't keep the hotspot off: update it with ./manage.sh network install-guard."
        if [[ -z "$join_iface" ]] && ! other_connection; then
            fail off "The hotspot is the Pi's only connection: connect a cable or join a Wi-Fi first (Wi-Fi settings), or the Pi could not be reached."
        fi
    else
        target="${IFACE:-$old_iface}"
        [[ -n "$target" ]] || fail on "No interface for the hotspot: choose one."
        if [[ "$join_iface" == "$target" ]]; then
            # the hotspot takes the joining interface: the old hotspot
            # interface joins instead (two radios), else nothing joins
            if [[ "$mode" == always && -n "$old_iface" && "$old_iface" != "$target" ]]; then
                join_iface="$old_iface"
            else
                join_iface=""
            fi
        fi
    fi

    backup="$(mktemp "$FALLBACK_ENV.before.XXXXXX")"
    cp -p "$FALLBACK_ENV" "$backup"
    if [[ "$REQUEST" == on ]]; then
        set_fallback WIFI_IFACE "$target"
        set_fallback CLIENT_IFACE "$join_iface"
        set_fallback HOTSPOT_MODE always
        log "Hotspot on $target at every start${join_iface:+; $join_iface joins the Wi-Fi}."
    else
        set_fallback HOTSPOT_MODE off
        log "Hotspot off at every start${join_iface:+; $join_iface joins the Wi-Fi}."
    fi
    # the browser that asked may be on the hotspot that is about to change: let its answer out first
    sleep 3
    out="$("$FALLBACK_BIN" --apply </dev/null 2>&1)" || rc=$?
    # on: 3 is the hotspot running without the Wi-Fi joined (out of range): still on
    if (( rc == 0 )) || [[ "$REQUEST" == on && rc -eq 3 ]]; then
        rm -f "$backup"
        report "$REQUEST" ""
        log "Hotspot switched $REQUEST${target:+ on $target}."
        exit 0
    fi
    replace_fallback "$backup"
    "$FALLBACK_BIN" --apply </dev/null >/dev/null 2>&1 || true
    if [[ "$REQUEST" == off ]] && (( rc == 4 )); then
        fail off "The Pi found no other connection (the Wi-Fi was not joined, no cable): the hotspot stays on."
    fi
    fail "$REQUEST" "Could not switch the hotspot $REQUEST: $(printf '%s' "$out" | tail -n 1)"
}

if [[ -x "$FALLBACK_BIN" && -f "$FALLBACK_ENV" && ! -L "$FALLBACK_ENV" ]]; then
    switch_with_fallback
fi

# captured first: `nmcli | grep -q` fails at random under pipefail
names="$(nmcli -t -f NAME connection show 2>/dev/null || true)"
active="$(nmcli -t -f NAME connection show --active 2>/dev/null || true)"
has_profile=false; grep -Fxq -- "$CON" <<< "$names" && has_profile=true
is_active=false; grep -Fxq -- "$CON" <<< "$active" && is_active=true

# the device the hotspot runs on now (empty when off)
active_dev="$(nmcli -t -f NAME,DEVICE connection show --active 2>/dev/null | awk -F: -v c="$CON" '$1==c && !d {d=$2} END {print d}' || true)"

# save_boot_iface IFACE - WIFI_IFACE in hotspot-fallback's config (root only, 600)
save_boot_iface() {
    [[ -f "$FALLBACK_ENV" && ! -L "$FALLBACK_ENV" ]] || return 0
    local tmp
    tmp="$(mktemp "$FALLBACK_ENV.XXXXXX")"
    awk -v v="$1" '
        /^[[:space:]]*WIFI_IFACE=/ { print "WIFI_IFACE=" v; done=1; next }
        { print }
        END { if (!done) print "WIFI_IFACE=" v }
    ' "$FALLBACK_ENV" > "$tmp"
    replace_fallback "$tmp"
    log "Boot default: WIFI_IFACE=$1 in $FALLBACK_ENV."
}

if [[ "$REQUEST" == on ]]; then
    if $is_active && [[ -n "$IFACE" && -n "$active_dev" && "$active_dev" != "$IFACE" ]]; then
        log "Moving hotspot '$CON' from $active_dev to $IFACE."
        nmcli connection down "$CON" >/dev/null 2>&1 || true
        is_active=false
    fi
    if $is_active; then
        log "Hotspot '$CON' is already on${active_dev:+ ($active_dev)}."
    elif [[ -x "$FALLBACK_BIN" ]]; then
        log "Starting the hotspot (hotspot-fallback.sh --hotspot${IFACE:+ --iface $IFACE})."
        if ! err="$("$FALLBACK_BIN" --hotspot ${IFACE:+--iface "$IFACE"} </dev/null 2>&1)"; then
            fail on "Could not start the hotspot: $(printf '%s' "$err" | tail -n 1)"
        fi
    elif $has_profile; then
        log "Starting hotspot profile '$CON'${IFACE:+ on $IFACE}."
        if ! err="$(nmcli connection up "$CON" ${IFACE:+ifname "$IFACE"} 2>&1)"; then
            fail on "Could not start the hotspot: $(printf '%s' "$err" | tail -n 1)"
        fi
    else
        fail on "No hotspot set up on the Pi: install host/hotspot-pi (sudo ./install-hotspot-fallback.sh)"
    fi
else
    if $is_active; then
        log "Stopping hotspot '$CON'."
        if ! err="$(nmcli connection down "$CON" 2>&1)"; then
            fail off "Could not stop the hotspot: $(printf '%s' "$err" | tail -n 1)"
        fi
    else
        log "Hotspot '$CON' is already off."
    fi
fi

[[ -n "$IFACE" ]] && save_boot_iface "$IFACE"
report "$REQUEST" ""
log "Hotspot switched $REQUEST${IFACE:+ on $IFACE}."
