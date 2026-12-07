#!/usr/bin/env bash
#
# outpost-power-save.sh - saves power on a headless Pi (installed as
# /usr/local/bin/outpost-power-save.sh by install-power-save.sh, run as
# root by outpost-power-save.service at every boot).
#
#   outpost-power-save.sh apply        what /etc/outpost-power-save.env asks
#   outpost-power-save.sh restore      undo what apply did (the uninstaller)
#   outpost-power-save.sh disk DEVICE  the spin-down time of one disk (udev,
#                                      when a drive is plugged in)
#
# Everything is a runtime setting (systemctl, rfkill, sysfs, setterm,
# hdparm): nothing in config.txt, no reboot, and everything it changes is
# noted in /var/lib/outpost-power-save/ so restore puts back exactly that.
#
# Settings (/etc/outpost-power-save.env, read with an allow-list, never
# sourced):
#   BLUETOOTH=on|off       off: the Bluetooth radio blocked, its services
#                          stopped (Outpost doesn't use it)
#   SERVICES=on|off        off: ModemManager and triggerhappy stopped (a
#                          mobile modem's manager, hotkeys of a keyboard)
#   LEDS=on|off            off: the activity and power LEDs dark
#   SCREEN_BLANK=MINUTES   the console screen goes dark after this long
#                          without input (0: never)
#   DISK_SPINDOWN=MINUTES  a spinning disk (USB hard disk) stops after this
#                          long without access (0: never; SSDs don't spin)

set -euo pipefail

ENV_PATH="/etc/outpost-power-save.env"
STATE_DIR="/var/lib/outpost-power-save"
# what apply stopped (one unit per line) and what it changed
STOPPED="$STATE_DIR/stopped-units"
BT_BLOCKED="$STATE_DIR/bluetooth-blocked"
LED_STATE="$STATE_DIR/leds"
TTY="/dev/tty1"

BLUETOOTH_UNITS="bluetooth.service hciuart.service"
OTHER_UNITS="ModemManager.service triggerhappy.service triggerhappy.socket"
# the board's own LEDs (names differ between kernels and models)
LED_NAMES="ACT PWR led0 led1"

log() { printf 'outpost-power-save: %s\n' "$*"; }

# setting KEY DEFAULT - KEY's value in the env file (allow-listed keys only)
setting() {
    local value=""
    [[ -f "$ENV_PATH" ]] && value="$(sed -n "s/^$1=//p" "$ENV_PATH" | tail -n 1 | tr -d '"'"'"' \r')"
    printf '%s\n' "${value:-$2}"
}

minutes() { [[ "$1" =~ ^[0-9]{1,4}$ ]] && printf '%s\n' "$((10#$1))" || printf '0\n'; }

# stop_units UNIT... - stop and disable the units that are enabled or
# running, noting each (restore starts exactly these again)
stop_units() {
    local unit
    for unit in "$@"; do
        systemctl list-unit-files "$unit" >/dev/null 2>&1 || continue
        if systemctl is-enabled --quiet "$unit" 2>/dev/null || systemctl is-active --quiet "$unit" 2>/dev/null; then
            systemctl disable --now "$unit" >/dev/null 2>&1 || true
            grep -qxF "$unit" "$STOPPED" 2>/dev/null || printf '%s\n' "$unit" >>"$STOPPED"
            log "stopped $unit"
        fi
    done
}

# start_units UNIT... - the noted ones among them back on
start_units() {
    local unit
    [[ -f "$STOPPED" ]] || return 0
    for unit in "$@"; do
        grep -qxF "$unit" "$STOPPED" || continue
        systemctl enable --now "$unit" >/dev/null 2>&1 || true
        grep -vxF "$unit" "$STOPPED" >"$STOPPED.tmp" || true
        mv -f "$STOPPED.tmp" "$STOPPED"
        log "started $unit again"
    done
}

bluetooth_off() {
    # shellcheck disable=SC2086
    stop_units $BLUETOOTH_UNITS
    if command -v rfkill >/dev/null 2>&1 && [[ ! -f "$BT_BLOCKED" ]]; then
        local state
        state="$(rfkill list bluetooth 2>/dev/null || true)"
        # only a radio there and not blocked yet (so restore unblocks only ours)
        if [[ -n "$state" ]] && ! grep -q "Soft blocked: yes" <<<"$state"; then
            rfkill block bluetooth && : >"$BT_BLOCKED" && log "Bluetooth radio blocked"
        fi
    fi
}

bluetooth_on() {
    if [[ -f "$BT_BLOCKED" ]]; then
        rfkill unblock bluetooth 2>/dev/null || true
        rm -f "$BT_BLOCKED"
        log "Bluetooth radio unblocked"
    fi
    # shellcheck disable=SC2086
    start_units $BLUETOOTH_UNITS
}

leds_off() {
    local name dir trigger brightness
    for name in $LED_NAMES; do
        dir="/sys/class/leds/$name"
        [[ -w "$dir/trigger" && -w "$dir/brightness" ]] || continue
        if ! grep -q "^$name " "$LED_STATE" 2>/dev/null; then
            trigger="$(sed -n 's/.*\[\([^]]*\)\].*/\1/p' "$dir/trigger")"
            brightness="$(cat "$dir/brightness")"
            printf '%s %s %s\n' "$name" "${trigger:-none}" "${brightness:-0}" >>"$LED_STATE"
        fi
        echo none >"$dir/trigger"
        echo 0 >"$dir/brightness"
        log "LED $name off"
    done
}

leds_on() {
    local name trigger brightness dir
    [[ -f "$LED_STATE" ]] || return 0
    while read -r name trigger brightness; do
        dir="/sys/class/leds/$name"
        [[ "$name" =~ ^[A-Za-z0-9_:-]+$ && -w "$dir/trigger" ]] || continue
        echo "$trigger" >"$dir/trigger" 2>/dev/null || echo none >"$dir/trigger"
        [[ "$trigger" == none && "$brightness" =~ ^[0-9]+$ ]] && echo "$brightness" >"$dir/brightness"
        log "LED $name back to $trigger"
    done <"$LED_STATE"
    rm -f "$LED_STATE"
}

screen_blank() {
    local min="$1"
    [[ -c "$TTY" ]] && command -v setterm >/dev/null 2>&1 || return 0
    setterm --term linux --blank "$min" --powerdown "$min" <"$TTY" >"$TTY" 2>/dev/null || true
    (( min > 0 )) && log "screen goes dark after $min minutes without input"
    return 0
}

# hdparm_value MINUTES - hdparm -S's encoding: 1-240 are steps of 5 s (up
# to 20 min), 241-251 steps of 30 min
hdparm_value() {
    local min="$1"
    if (( min <= 0 )); then echo 0
    elif (( min <= 20 )); then echo $((min * 12))
    else
        local half=$(((min + 29) / 30))
        (( half > 11 )) && half=11
        echo $((240 + half))
    fi
}

# disk DEVICE - the spin-down time for DEVICE if it spins
disk() {
    local dev="$1" name min
    name="${dev#/dev/}"
    [[ "$name" =~ ^sd[a-z]+$ && -b "$dev" ]] || return 0
    [[ "$(cat "/sys/block/$name/queue/rotational" 2>/dev/null)" == 1 ]] || return 0
    command -v hdparm >/dev/null 2>&1 || return 0
    min="$(minutes "$(setting DISK_SPINDOWN 20)")"
    # many USB bridges don't pass it on: then the disk keeps its own timer
    if hdparm -S "$(hdparm_value "$min")" "$dev" >/dev/null 2>&1; then
        log "$dev spins down after $min minutes without access"
    fi
}

all_disks() {
    local dev
    for dev in /dev/sd[a-z]; do
        [[ -b "$dev" ]] && disk "$dev"
    done
    return 0
}

apply() {
    mkdir -p "$STATE_DIR"
    if [[ "$(setting BLUETOOTH off)" == off ]]; then bluetooth_off; else bluetooth_on; fi
    # shellcheck disable=SC2086
    if [[ "$(setting SERVICES off)" == off ]]; then stop_units $OTHER_UNITS; else start_units $OTHER_UNITS; fi
    if [[ "$(setting LEDS on)" == off ]]; then leds_off; else leds_on; fi
    screen_blank "$(minutes "$(setting SCREEN_BLANK 10)")"
    all_disks
}

restore() {
    bluetooth_on
    # shellcheck disable=SC2086
    start_units $OTHER_UNITS
    leds_on
    screen_blank 0
    # a disk's spin-down time stays until the disk is next powered off; its
    # own default then applies again (hdparm -S 0 would switch it off)
    rm -rf "$STATE_DIR"
}

[[ $EUID -eq 0 ]] || { echo "Run as root." >&2; exit 1; }
case "${1:-}" in
    apply) apply ;;
    restore) restore ;;
    disk) [[ $# -eq 2 ]] || { echo "Usage: $0 disk /dev/sdX" >&2; exit 1; }; disk "$2" ;;
    *) echo "Usage: $0 apply|restore|disk DEVICE" >&2; exit 1 ;;
esac
