#!/usr/bin/env bash
#
# outpost-wifi.sh
#
# The Wi-Fi of Outpost's Network module, run as root. Core (rootless) can't
# drive NetworkManager, so it writes a request and this script applies it.
#
# Each Wi-Fi interface does one job, chosen per interface on the Network
# screen, kept as one NetworkManager profile that NetworkManager itself
# brings up at every boot:
#
#   join:     outpost-wifi-<iface>     joins a Wi-Fi network (name, password)
#   hotspot:  outpost-hotspot-<iface>  runs a hotspot (name, password or open)
#   off:      no profile of Outpost's  (the interface is left alone)
#
# so one interface can run the hotspot while another joins a Wi-Fi.
#
# The rescue hotspot (outpost-rescue, RESCUE_SSID / RESCUE_PASSWORD in
# /etc/outpost-wifi.env): at boot (--boot, outpost-wifi-boot.service), when
# the Pi has no connection at all after a minute (no cable, no Wi-Fi
# joined, no hotspot of its own), it opens on the first interface that can
# run one, so the Pi can always be reached. It runs until that interface is
# set on the Network screen, or the next boot.
#
#   --request  outpost-wifi.service, started by outpost-wifi.path whenever
#              core writes <DATA_DIR>/wifi.request (KEY=VALUE lines, mode
#              600, removed once read; only the keys below are taken):
#                ACTION=set      IFACE, MODE=join|hotspot|off, SSID, PASSWORD
#                ACTION=scan     look for Wi-Fi networks nearby
#                ACTION=country  COUNTRY=<two letters>
#              Every value is checked again. A change that fails (a Wi-Fi
#              that can't be joined, a hotspot that doesn't start) or that
#              would leave the Pi with no connection at all is undone: the
#              interface's previous profile comes back.
#   --boot     the rescue check, then the report.
#   --report   only the report (also NetworkManager's dispatcher,
#              90-outpost-wifi, on every connection up and down).
#
# Reports: <DATA_DIR>/wifi.json (644: every interface, Wi-Fi and cable, its
# state, address and job; the networks nearby; the country; the last
# request's error; no passwords) and <DATA_DIR>/wifi-secrets.json (600,
# owned like the folder: the hotspots' names and passwords, for the Network
# and Connect screens).
#
# Config: /etc/outpost-wifi.env (DATA_DIR, RESCUE_SSID, RESCUE_PASSWORD),
# written by install-wifi.sh, read here (never sourced).
#
# Usage: sudo outpost-wifi.sh --request | --boot | --report

set -euo pipefail

ENV_FILE="/etc/outpost-wifi.env"
STATE_DIR="/var/lib/outpost-wifi"
NETWORKS_CACHE="$STATE_DIR/networks"
LOCK_FILE="/run/outpost-wifi.lock"
LOG_TAG="outpost-wifi"
RESCUE_CON="outpost-rescue"
JOIN_PREFIX="outpost-wifi-"
HOTSPOT_PREFIX="outpost-hotspot-"

log() {
    logger -t "$LOG_TAG" "$*" 2>/dev/null || true
    echo "[$LOG_TAG] $*"
}

if [[ $EUID -ne 0 ]]; then
    echo "This script must be run as root." >&2
    exit 1
fi

RUN=""
case "${1:-}" in
    --request | --boot | --report) RUN="${1#--}" ;;
    *) echo "Usage: sudo $0 --request | --boot | --report" >&2; exit 1 ;;
esac

# env_value KEY - a value of /etc/outpost-wifi.env, read literally
env_value() {
    [[ -f "$ENV_FILE" && ! -L "$ENV_FILE" ]] || return 0
    sed -n "s/^$1=//p" "$ENV_FILE" | head -n 1
}

DATA_DIR="$(env_value DATA_DIR)"
RESCUE_SSID="$(env_value RESCUE_SSID)"
RESCUE_SSID="${RESCUE_SSID:-Outpost}"
RESCUE_PASSWORD="$(env_value RESCUE_PASSWORD)"
[[ -n "$DATA_DIR" && -d "$DATA_DIR" ]] || { log "ERROR: data folder '$DATA_DIR' not found (drive not mounted?)."; exit 1; }
command -v nmcli >/dev/null 2>&1 || { log "ERROR: nmcli not found: the Wi-Fi needs NetworkManager."; exit 1; }

REQUEST_FILE="$DATA_DIR/wifi.request"
STATUS="$DATA_DIR/wifi.json"
SECRETS="$DATA_DIR/wifi-secrets.json"

# one run at a time (the dispatcher may report while a request applies)
exec 9>"$LOCK_FILE"
flock 9
# root's own: the networks seen, a request while it is read
mkdir -p "$STATE_DIR"
chmod 700 "$STATE_DIR"

# ------------------------------------------------------------------ helpers --

# json_exact VALUE - VALUE as a JSON string (control characters dropped,
# every other character kept); null when empty
json_exact() {
    if [[ -z "$1" ]]; then printf 'null'; return; fi
    printf '"%s"' "$(printf '%s' "$1" | LC_ALL=C tr -d '\000-\037' | sed 's/\\/\\\\/g; s/"/\\"/g')"
}

# write_owned FILE 644|600 - stdin into FILE in the data folder, owned like
# the folder. The folder belongs to Outpost's account, which could swap any
# name in it for a symlink at any time, so nothing here follows one: the
# temporary file is created exclusively (noclobber: O_EXCL, fails on an
# existing name or symlink) with its mode from the umask, chown -h changes
# a link itself, and the rename replaces a link, never its target.
write_owned() {
    local tmp mask=022
    [[ "$2" == 600 ]] && mask=077
    tmp="$DATA_DIR/.$(basename "$1").$$.$RANDOM$RANDOM"
    ( umask "$mask"; set -C; cat >"$tmp" ) || { rm -f "$tmp"; return 1; }
    chown -h "$(stat -c %u:%g "$DATA_DIR")" "$tmp" 2>/dev/null || true
    mv -f "$tmp" "$1"
}

# devices - "device:type:state:connection" of every Wi-Fi and cable interface
devices() {
    local out dev type state con
    out="$(nmcli -t -e no -f DEVICE,TYPE,STATE,CONNECTION device status 2>/dev/null || true)"
    while IFS=: read -r dev type state con; do
        case "$type" in wifi | ethernet) ;; *) continue ;; esac
        # p2p-dev-wlan0 and the like are not radios of their own
        [[ "$dev" == p2p-* ]] && continue
        printf '%s:%s:%s:%s\n' "$dev" "$type" "$state" "$con"
    done <<< "$out"
}

wifi_devices() { devices | awk -F: '$2=="wifi" {print $1}'; }

# is_wifi_device IFACE - a plain name of one of this Pi's Wi-Fi interfaces
is_wifi_device() {
    [[ "$1" =~ ^[A-Za-z0-9._-]{1,15}$ ]] || return 1
    local devs
    devs="$(wifi_devices)"
    grep -Fxq -- "$1" <<< "$devs"
}

# ap_mode IFACE - yes, no, or empty when NetworkManager doesn't say (many
# USB Wi-Fi sticks can't run a hotspot)
ap_mode() {
    local v
    v="$(nmcli -g WIFI-PROPERTIES.AP device show "$1" 2>/dev/null || true)"
    case "$v" in yes | no) printf '%s\n' "$v" ;; esac
}

# address IFACE - its first IPv4 address, without the prefix length
address() {
    local v
    v="$(nmcli -g IP4.ADDRESS device show "$1" 2>/dev/null | head -n 1 || true)"
    v="${v%% |*}"
    printf '%s' "${v%%/*}"
}

# has_con NAME [--active] - NetworkManager has (or runs) that profile
has_con() {
    local names
    names="$(nmcli -t -f NAME connection show ${2:+"$2"} 2>/dev/null || true)"
    grep -Fxq -- "$1" <<< "$names"
}

# con_value NAME FIELD - one setting of a profile (secrets included)
con_value() { nmcli -s -e no -g "$2" connection show "$1" 2>/dev/null || true; }

# active_device NAME - the interface a profile runs on now, or nothing
active_device() {
    nmcli -t -f NAME,DEVICE connection show --active 2>/dev/null | awk -F: -v c="$1" '$1==c && !d {d=$2} END {print d}' || true
}

# job IFACE - join, hotspot or nothing: the interface's profile of Outpost's
job() {
    if has_con "$HOTSPOT_PREFIX$1"; then echo hotspot
    elif has_con "$JOIN_PREFIX$1"; then echo join
    fi
}

# connected - the Pi has a way in: a cable, a joined Wi-Fi or a hotspot of
# its own (bridges such as Podman's don't count)
connected() {
    local dev type state con
    while IFS=: read -r dev type state con; do
        [[ "$state" == connected* ]] && return 0
    done <<< "$(devices)"
    return 1
}

# valid_ssid VALUE - 1 to 32 bytes, no control characters
valid_ssid() {
    local LC_ALL=C
    [[ -n "$1" && ${#1} -le 32 && ! "$1" =~ [[:cntrl:]] ]]
}

# valid_password MODE VALUE - empty (an open network), 8 to 63 printable
# ASCII characters, or (to join) 64 hex digits
valid_password() {
    local LC_ALL=C
    [[ -z "$2" ]] && return 0
    [[ "$1" == join && "$2" =~ ^[0-9A-Fa-f]{64}$ ]] && return 0
    [[ ${#2} -ge 8 && ${#2} -le 63 && "$2" =~ ^[\ -~]+$ ]]
}

# wifi_country - the Wi-Fi country set on this Pi (two letters), or nothing
wifi_country() {
    local code=""
    if command -v raspi-config >/dev/null 2>&1; then
        code="$(raspi-config nonint get_wifi_country 2>/dev/null || true)"
    fi
    if [[ -z "$code" ]] && command -v iw >/dev/null 2>&1; then
        code="$(iw reg get 2>/dev/null | sed -n 's/^country \([A-Z0-9]\{2\}\):.*/\1/p' | head -n 1 || true)"
    fi
    [[ "$code" =~ ^[A-Z]{2}$ && "$code" != 00 ]] && printf '%s' "$code"
    return 0
}

# set_wifi_country CODE - kept across starts (raspi-config); without it for
# this start only (iw)
set_wifi_country() {
    [[ "$1" =~ ^[A-Z]{2}$ && "$1" != 00 ]] || return 1
    [[ "$1" == "$(wifi_country)" ]] && return 0
    if command -v raspi-config >/dev/null 2>&1; then
        raspi-config nonint do_wifi_country "$1" >/dev/null 2>&1 || return 1
    elif command -v iw >/dev/null 2>&1; then
        iw reg set "$1" || return 1
    else
        return 1
    fi
    log "Wi-Fi country set to $1."
}

# radio_on - NetworkManager's Wi-Fi switch on (Raspberry Pi OS ships it off
# until a country is set: every Wi-Fi interface is "unavailable" then)
radio_on() {
    command -v rfkill >/dev/null 2>&1 && rfkill unblock wifi 2>/dev/null || true
    if [[ "$(nmcli radio wifi 2>/dev/null || true)" != enabled ]]; then
        nmcli radio wifi on 2>/dev/null || log "WARNING: could not switch the Wi-Fi on (nmcli radio wifi on)."
    fi
}

# networks - "signal:security:ssid" of the networks seen nearby, strongest
# first, one per name; the last list seen when none is at hand now (a radio
# that runs a hotspot does not scan)
networks() {
    local out
    out="$(nmcli -t -e no -f SIGNAL,SECURITY,SSID device wifi list --rescan no 2>/dev/null || true)"
    out="$(awk -F: 'NF >= 3 { ssid = $0; sub(/^[^:]*:[^:]*:/, "", ssid); if (ssid != "" && !(ssid in seen)) { seen[ssid] = 1; print } }' <<< "$(sort -t: -k1,1nr <<< "$out")" | head -n 40 || true)"
    if [[ -n "$out" ]]; then
        mkdir -p "$STATE_DIR" && chmod 700 "$STATE_DIR"
        printf '%s\n' "$out" >"$NETWORKS_CACHE"
        printf '%s\n' "$out"
    elif [[ -f "$NETWORKS_CACHE" ]]; then
        cat "$NETWORKS_CACHE"
    fi
}

# ------------------------------------------------------------------- report --

# report [REQUEST IFACE ERROR] - wifi.json and wifi-secrets.json
report() {
    local request="${1:-}" iface="${2:-}" error="${3:-}"
    local devs="" nets="" hots="" sep="" dev type state con ap j ssid line sig sec rescue_dev
    rescue_dev="$(active_device "$RESCUE_CON")"
    while IFS=: read -r dev type state con; do
        [[ -n "$dev" ]] || continue
        ap=null j="" ssid=""
        if [[ "$type" == wifi ]]; then
            case "$(ap_mode "$dev")" in yes) ap=true ;; no) ap=false ;; esac
            j="$(job "$dev")"
            case "$j" in
                hotspot) ssid="$(con_value "$HOTSPOT_PREFIX$dev" 802-11-wireless.ssid)" ;;
                join) ssid="$(con_value "$JOIN_PREFIX$dev" 802-11-wireless.ssid)" ;;
            esac
        fi
        devs+="$sep{\"device\": $(json_exact "$dev"), \"type\": $(json_exact "$type"), \"state\": $(json_exact "$state"), \"connection\": $(json_exact "$con"), \"address\": $(json_exact "$(address "$dev")"), \"ap\": $ap, \"job\": $(json_exact "$j"), \"ssid\": $(json_exact "$ssid"), \"rescue\": $([[ "$dev" == "$rescue_dev" ]] && echo true || echo false)}"
        sep=", "
    done <<< "$(devices)"
    sep=""
    while IFS= read -r line; do
        [[ -n "$line" ]] || continue
        IFS=: read -r sig sec ssid <<< "$line"
        [[ "$sig" =~ ^[0-9]+$ ]] || sig=0
        nets+="$sep{\"ssid\": $(json_exact "$ssid"), \"signal\": $sig, \"secure\": $([[ -n "$sec" && "$sec" != "--" ]] && echo true || echo false)}"
        sep=", "
    done <<< "$(networks)"
    printf '{"applied_at": %s, "request": %s, "iface": %s, "error": %s, "hostname": %s, "country": %s, "rescue": {"ssid": %s, "device": %s}, "interfaces": [%s], "networks": [%s]}\n' \
        "$(date +%s)" "$(json_exact "$request")" "$(json_exact "$iface")" "$(json_exact "$error")" \
        "$(json_exact "$(hostname)")" "$(json_exact "$(wifi_country)")" \
        "$(json_exact "$RESCUE_SSID")" "$(json_exact "$rescue_dev")" "$devs" "$nets" | write_owned "$STATUS" 644
    # the hotspots' names and passwords (the join QR codes): 600
    sep=""
    while IFS= read -r dev; do
        [[ -n "$dev" ]] || continue
        has_con "$HOTSPOT_PREFIX$dev" || continue
        hots+="$sep{\"device\": $(json_exact "$dev"), \"ssid\": $(json_exact "$(con_value "$HOTSPOT_PREFIX$dev" 802-11-wireless.ssid)"), \"password\": $(json_exact "$(con_value "$HOTSPOT_PREFIX$dev" 802-11-wireless-security.psk)"), \"active\": $([[ -n "$(active_device "$HOTSPOT_PREFIX$dev")" ]] && echo true || echo false)}"
        sep=", "
    done <<< "$(wifi_devices)"
    printf '{"hotspots": [%s], "rescue": {"ssid": %s, "password": %s}}\n' "$hots" \
        "$(json_exact "$RESCUE_SSID")" "$(json_exact "$RESCUE_PASSWORD")" | write_owned "$SECRETS" 600
    # the Outpost OS image's console note (the hotspot's QR code): written again
    if [[ "$RUN" != report && -f /etc/systemd/system/outpost-banner.service ]]; then
        systemctl start --no-block outpost-banner.service >/dev/null 2>&1 || true
    fi
}

fail() {
    log "ERROR: $3"
    report "$1" "$2" "$3"
    exit 1
}

# --------------------------------------------------------------- set a job --

# security MODE PASSWORD - nmcli's arguments for the password (none: open)
security() {
    [[ -n "$2" ]] && printf '%s\n' wifi-sec.key-mgmt wpa-psk wifi-sec.psk "$2"
    return 0
}

# set_job IFACE MODE SSID PASSWORD - the interface's profile: the old one
# goes, the new one is made (autoconnect, so it returns at every boot) and
# brought up; 1 when it didn't come up
set_job() {
    local iface="$1" mode="$2" ssid="$3" password="$4" con=""
    local -a sec=()
    while IFS= read -r line; do [[ -n "$line" ]] && sec+=("$line"); done <<< "$(security "$mode" "$password")"
    for con in "$HOTSPOT_PREFIX$iface" "$JOIN_PREFIX$iface"; do
        has_con "$con" && nmcli connection delete "$con" >/dev/null 2>&1 || true
    done
    # the rescue hotspot gives the interface back
    [[ "$(active_device "$RESCUE_CON")" == "$iface" ]] && nmcli connection down "$RESCUE_CON" >/dev/null 2>&1 || true
    case "$mode" in
        join)
            con="$JOIN_PREFIX$iface"
            nmcli connection add type wifi ifname "$iface" con-name "$con" ssid "$ssid" \
                ${sec[@]+"${sec[@]}"} connection.autoconnect yes connection.autoconnect-priority 100 >/dev/null || return 1
            ;;
        hotspot)
            con="$HOTSPOT_PREFIX$iface"
            nmcli connection add type wifi ifname "$iface" con-name "$con" ssid "$ssid" \
                802-11-wireless.mode ap 802-11-wireless.band bg ipv4.method shared ipv6.method ignore \
                ${sec[@]+"${sec[@]}"} connection.autoconnect yes connection.autoconnect-priority 100 >/dev/null || return 1
            ;;
        off)
            nmcli device disconnect "$iface" >/dev/null 2>&1 || true
            return 0
            ;;
    esac
    nmcli --wait 45 connection up "$con" ifname "$iface" >/dev/null 2>&1
}

apply_set() {
    local iface="$1" mode="$2" ssid="$3" password="$4" old old_ssid="" old_password="" what
    is_wifi_device "$iface" || fail set "$iface" "'$iface' is not a Wi-Fi interface of this Pi."
    case "$mode" in join | hotspot | off) ;; *) fail set "$iface" "Unknown job '$mode' (join, hotspot or off)." ;; esac
    if [[ "$mode" != off ]]; then
        valid_ssid "$ssid" || fail set "$iface" "The network name must be 1 to 32 bytes, without control characters."
        valid_password "$mode" "$password" || fail set "$iface" "The password must be 8 to 63 characters (letters, digits, punctuation), or empty for an open network."
    fi
    [[ "$mode" == hotspot && "$(ap_mode "$iface")" == no ]] && fail set "$iface" "'$iface' can't run a hotspot (no access-point mode)."
    old="$(job "$iface")"
    case "$old" in
        hotspot) old_ssid="$(con_value "$HOTSPOT_PREFIX$iface" 802-11-wireless.ssid)"; old_password="$(con_value "$HOTSPOT_PREFIX$iface" 802-11-wireless-security.psk)" ;;
        join) old_ssid="$(con_value "$JOIN_PREFIX$iface" 802-11-wireless.ssid)"; old_password="$(con_value "$JOIN_PREFIX$iface" 802-11-wireless-security.psk)" ;;
    esac
    what="$mode${ssid:+ '$ssid'}"
    [[ "$mode" == off ]] && what="off"
    log "$iface: $what (was ${old:-off})."
    # the browser that asked may be on this interface: let its answer out first
    sleep 3
    if set_job "$iface" "$mode" "$ssid" "$password"; then
        sleep 2
        if connected; then
            report set "$iface" ""
            log "$iface: $what applied."
            exit 0
        fi
        log "WARNING: $iface: $what would leave the Pi without any connection: undoing it."
        set_job "$iface" "${old:-off}" "$old_ssid" "$old_password" || true
        fail set "$iface" "This would leave the Pi without any connection (no cable, no Wi-Fi, no hotspot), so $iface is back as it was."
    fi
    set_job "$iface" "${old:-off}" "$old_ssid" "$old_password" || true
    case "$mode" in
        join) fail set "$iface" "Could not join '$ssid' on $iface (wrong password, or out of range?). $iface is back as it was." ;;
        *) fail set "$iface" "Could not start the hotspot '$ssid' on $iface. $iface is back as it was." ;;
    esac
}

# scan - a fresh look on every Wi-Fi interface that doesn't run a hotspot
scan() {
    local dev
    while IFS= read -r dev; do
        [[ -n "$dev" ]] || continue
        [[ "$(con_value "$(nmcli -g GENERAL.CONNECTION device show "$dev" 2>/dev/null || true)" 802-11-wireless.mode)" == ap ]] && continue
        nmcli device wifi rescan ifname "$dev" >/dev/null 2>&1 || true
    done <<< "$(wifi_devices)"
    sleep 5
    report scan "" ""
    exit 0
}

# rescue - at boot: the rescue hotspot when the Pi has no connection at all
rescue() {
    local i dev
    radio_on
    for i in $(seq 1 60); do
        connected && return 0
        sleep 1
    done
    for dev in $(wifi_devices); do
        [[ "$(ap_mode "$dev")" == no ]] && continue
        log "No connection after a minute (no cable, no Wi-Fi, no hotspot): opening the rescue hotspot '$RESCUE_SSID' on $dev."
        local -a sec=()
        [[ -n "$RESCUE_PASSWORD" ]] && sec=(wifi-sec.key-mgmt wpa-psk wifi-sec.psk "$RESCUE_PASSWORD")
        has_con "$RESCUE_CON" && nmcli connection delete "$RESCUE_CON" >/dev/null 2>&1 || true
        nmcli connection add type wifi ifname "$dev" con-name "$RESCUE_CON" ssid "$RESCUE_SSID" \
            802-11-wireless.mode ap 802-11-wireless.band bg ipv4.method shared ipv6.method ignore \
            ${sec[@]+"${sec[@]}"} connection.autoconnect no >/dev/null || continue
        if nmcli --wait 30 connection up "$RESCUE_CON" ifname "$dev" >/dev/null 2>&1; then
            log "Rescue hotspot '$RESCUE_SSID' runs on $dev."
            return 0
        fi
        log "WARNING: the rescue hotspot did not start on $dev."
    done
    log "WARNING: no Wi-Fi interface could open the rescue hotspot."
}

# ------------------------------------------------------------------- main --

case "$RUN" in
    report) report "" "" ""; exit 0 ;;
    boot) rescue; report "" "" ""; exit 0 ;;
esac

# --request: the file is written by an unprivileged user; read it once,
# strictly, and remove it
# moved out of the account's folder first (a rename moves a symlink itself),
# then checked where only root writes: no swap between check and read
[[ -e "$REQUEST_FILE" || -L "$REQUEST_FILE" ]] || { report "" "" ""; exit 0; }
TAKEN="$STATE_DIR/request"
rm -f "$TAKEN"
mv -f "$REQUEST_FILE" "$TAKEN" 2>/dev/null || { report "" "" ""; exit 0; }
if [[ -L "$TAKEN" || ! -f "$TAKEN" ]]; then
    rm -f "$TAKEN"
    fail "" "" "Ignored a request that was not a plain file."
fi
ACTION="" IFACE="" MODE="" SSID="" PASSWORD="" COUNTRY=""
while IFS= read -r line || [[ -n "$line" ]]; do
    [[ "$line" =~ ^(ACTION|IFACE|MODE|SSID|PASSWORD|COUNTRY)=(.*)$ ]] || continue
    printf -v "${BASH_REMATCH[1]}" '%s' "${BASH_REMATCH[2]}"
done < <(head -c 4096 "$TAKEN")
rm -f "$TAKEN"

case "$ACTION" in
    set) apply_set "$IFACE" "$MODE" "$SSID" "$PASSWORD" ;;
    scan) scan ;;
    country)
        set_wifi_country "$COUNTRY" || fail country "" "'$COUNTRY' is not a Wi-Fi country (two letters, e.g. CH)."
        report country "" ""
        ;;
    *) fail "" "" "Ignored an invalid request (expected ACTION=set, scan or country)." ;;
esac
