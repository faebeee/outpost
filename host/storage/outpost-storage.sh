#!/usr/bin/env bash
#
# outpost-storage.sh
#
# Puts Outpost's maps, books and shared files on a USB drive an admin chose
# in the web app (the first run's storage question, Backup > Storage), or
# back on the SD card. Core runs without root and can't mount a drive, so it
# writes a request to <CORE_DATA_DIR>/storage/storage.request and this
# script, run as root by outpost-storage.service whenever that file changes
# (outpost-storage.path), applies it and removes it:
#
#   scan        only report (the drives plugged in now)
#   use UUID    mount the USB drive with that file system UUID at every
#               boot and when plugged in (host/usb-storage, installed with
#               this helper as root's own copy), then move the data to
#               <mount point>/outpost: ./install.sh --yes
#               --large-data-dir=<it>, run as Outpost's account
#   sd          move the data back to the data folder (install.sh
#               --large-data-dir=none); the drive stays mounted
#
# install.sh stops core while the data moves and starts it again. It runs
# as the account Outpost runs as, never as root: this script only mounts.
# When it fails, core is started again with the settings it had.
#
# Reports in <CORE_DATA_DIR>/storage/storage.json: the USB drives (UUID,
# label, file system, size, mount point, free space), where the data is,
# the free space of the data folder, and the last run (state, request,
# times, error); the run's output in /var/lib/outpost-storage/run.log.
#
# The request file is written by an unprivileged user: only "scan", "sd"
# and "use UUID" are accepted, UUID being the file system of a USB drive
# plugged in now. Root never writes into that folder itself: the request is
# read and the report written as Outpost's account (a symlink placed there
# can't make root touch another file).
#
# Config: /etc/outpost-storage.env (DATA_DIR, OUTPOST_USER, OUTPOST_DIR,
# written by install-storage.sh; an allow-list of keys, never sourced).
#
# Usage: sudo outpost-storage.sh [--report]
#   (none)     apply storage.request (outpost-storage.service)
#   --report   only write storage.json (at boot and by the installer)

set -euo pipefail
# lsblk, df and the checks below in plain ASCII
export LC_ALL=C

ENV_FILE="/etc/outpost-storage.env"
LIB_DIR="/usr/local/lib/outpost-storage"
STATE_DIR="/var/lib/outpost-storage"
LOG_TAG="outpost-storage"

log() {
    logger -t "$LOG_TAG" "$*" 2>/dev/null || true
    echo "[$LOG_TAG] $*"
}

if [[ $EUID -ne 0 ]]; then
    echo "This script must be run as root." >&2
    exit 1
fi

MODE=request
case "${1:-}" in
    "") ;;
    --report) MODE=report ;;
    *) echo "Usage: sudo $0 [--report]" >&2; exit 1 ;;
esac

# conf_value KEY - a value of the config (read, never sourced)
conf_value() {
    [[ -f "$ENV_FILE" && ! -L "$ENV_FILE" ]] || return 0
    sed -n "s/^$1=//p" "$ENV_FILE" | head -n 1
}
DATA_DIR="$(conf_value DATA_DIR)"
OUTPOST_USER="$(conf_value OUTPOST_USER)"
OUTPOST_DIR="$(conf_value OUTPOST_DIR)"
plain_path='^/[A-Za-z0-9._/@+-]+$'
if [[ ! "$DATA_DIR" =~ $plain_path || ! -d "$DATA_DIR" || -L "$DATA_DIR" ]]; then
    log "DATA_DIR in $ENV_FILE is missing or not a plain folder: re-run install-storage.sh."
    exit 1
fi
if [[ ! "$OUTPOST_DIR" =~ $plain_path || ! -f "$OUTPOST_DIR/install.sh" ]]; then
    log "OUTPOST_DIR in $ENV_FILE is not Outpost's folder: re-run install-storage.sh."
    exit 1
fi
if [[ ! "$OUTPOST_USER" =~ ^[a-z_][a-z0-9_-]{0,31}$ ]] || ! id -u "$OUTPOST_USER" >/dev/null 2>&1 || [[ "$(id -u "$OUTPOST_USER")" -eq 0 ]]; then
    log "OUTPOST_USER in $ENV_FILE is not an account (or is root): re-run install-storage.sh."
    exit 1
fi
# usb_partitions, die (root's copy of host/usb-storage)
# shellcheck source=host/usb-storage/usb-storage.sh
source "$LIB_DIR/usb-storage.sh"

REQUEST_FILE="$DATA_DIR/storage.request"
RUN_LOG="$STATE_DIR/run.log"
RUN_STATE="$STATE_DIR/run"
install -d -m 700 "$STATE_DIR"

# json_text TEXT - TEXT as a JSON string's content: no quotes, backslashes
# or control characters, at most 300 characters
json_text() {
    printf '%s' "$1" | tr -d '\000-\037"\\' | cut -c1-300
}
json_str() {
    if [[ -n "$1" ]]; then printf '"%s"' "$(json_text "$1")"; else printf 'null'; fi
}
json_num() {
    if [[ "$1" =~ ^[0-9]+$ ]]; then printf '%s' "$1"; else printf 'null'; fi
}

# env_value KEY - a value of Outpost's .env (read, never sourced)
env_value() {
    local v
    v="$(sed -n "s/^$1=//p" "$OUTPOST_DIR/.env" 2>/dev/null | tail -n 1)"
    v="${v%\"}"
    printf '%s' "${v#\"}"
}

# abs_dir PATH - PATH absolute against Outpost's folder
abs_dir() {
    case "$1" in
        "") ;;
        /*) printf '%s' "${1%/}" ;;
        *) printf '%s' "$OUTPOST_DIR/${1#./}" ;;
    esac
}

# free_bytes DIR - the space left on DIR's file system
free_bytes() {
    df -PB1 "$1" 2>/dev/null | awk 'NR == 2 { print $4 }'
}

supported_fs() {
    case "$1" in exfat|vfat|ntfs|ext2|ext3|ext4|xfs|btrfs) return 0 ;; esac
    return 1
}

# drives_json - the USB drives with a file system, as a JSON array
drives_json() {
    local dev uuid label fs size mnt free sep=""
    printf '['
    while IFS= read -r dev; do
        [[ -n "$dev" ]] || continue
        uuid="$(lsblk -dno UUID "$dev" 2>/dev/null || true)"
        [[ -n "$uuid" ]] || continue
        label="$(lsblk -dno LABEL "$dev" 2>/dev/null || true)"
        fs="$(lsblk -dno FSTYPE "$dev" 2>/dev/null || true)"
        size="$(lsblk -bdno SIZE "$dev" 2>/dev/null | tr -d ' ' || true)"
        mnt="$(findmnt -rno TARGET --source "$dev" 2>/dev/null | head -n 1 || true)"
        free=""
        [[ -n "$mnt" ]] && free="$(free_bytes "$mnt")"
        printf '%s{"uuid":%s,"label":%s,"fstype":%s,"size":%s,"mount":%s,"free":%s,"supported":%s}' \
            "$sep" "$(json_str "$uuid")" "$(json_str "$label")" "$(json_str "$fs")" "$(json_num "$size")" \
            "$(json_str "$mnt")" "$(json_num "$free")" "$(supported_fs "$fs" && echo true || echo false)"
        sep=","
    done <<<"$(usb_partitions 2>/dev/null || true)"
    printf ']'
}

# run_get KEY / run_set KEY VALUE - the last run, in root's own state file
run_get() {
    [[ -f "$RUN_STATE" ]] || return 0
    sed -n "s/^$1=//p" "$RUN_STATE" | head -n 1
}
run_set() {
    local tmp
    tmp="$(mktemp "$STATE_DIR/.run.XXXXXX")"
    if [[ -f "$RUN_STATE" ]]; then grep -v "^$1=" "$RUN_STATE" >"$tmp" || true; fi
    printf '%s=%s\n' "$1" "$(printf '%s' "$2" | tr -d '\000-\037')" >>"$tmp"
    mv -f "$tmp" "$RUN_STATE"
}

# as_user CMD... - CMD as Outpost's account (files in its folder)
as_user() {
    runuser -u "$OUTPOST_USER" -- "$@"
}

# report - storage.json, written as Outpost's account
report() {
    local data large large_uuid="" src
    data="$(abs_dir "$(env_value OUTPOST_DATA_DIR)")"
    data="${data:-$OUTPOST_DIR/data}"
    large="$(abs_dir "$(env_value OUTPOST_LARGE_DATA_DIR)")"
    if [[ -n "$large" && -d "$large" ]]; then
        src="$(findmnt -rno SOURCE -T "$large" 2>/dev/null | head -n 1 || true)"
        [[ "$src" == /dev/* ]] && large_uuid="$(lsblk -dno UUID "$src" 2>/dev/null || true)"
    fi
    printf '{"reported_at":%s,"data_dir":%s,"data_free":%s,"large_dir":%s,"large_present":%s,"large_uuid":%s,"drives":%s,"run":{"state":%s,"request":%s,"started_at":%s,"finished_at":%s,"error":%s}}\n' \
        "$(date +%s)" "$(json_str "$data")" "$(json_num "$(free_bytes "$data")")" \
        "$(json_str "$large")" "$([[ -n "$large" && -d "$large" ]] && echo true || echo false)" "$(json_str "$large_uuid")" \
        "$(drives_json)" \
        "$(json_str "$(run_get STATE)")" "$(json_str "$(run_get REQUEST)")" \
        "$(json_num "$(run_get STARTED)")" "$(json_num "$(run_get FINISHED)")" "$(json_str "$(run_get ERROR)")" \
        | as_user /bin/sh -c 'umask 022; t="$(mktemp "$1/.storage.json.XXXXXX")" && cat >"$t" && mv -f "$t" "$1/storage.json"' sh "$DATA_DIR" \
        || log "Could not write storage.json."
}

# finish STATE [ERROR] - the run's end, reported
finish() {
    run_set STATE "$1"
    run_set ERROR "${2:-}"
    run_set FINISHED "$(date +%s)"
    report
    if [[ "$1" == failed ]]; then log "ERROR: ${2:-}"; else log "Done: $(run_get REQUEST)."; fi
}

# as_outpost CMD... - CMD in Outpost's folder as its account, with its
# systemd user manager (like the image's `outpost` command); output to run.log
as_outpost() {
    local uid home
    uid="$(id -u "$OUTPOST_USER")"
    home="$(getent passwd "$OUTPOST_USER" | cut -d: -f6)"
    (
        cd "$OUTPOST_DIR"
        runuser -u "$OUTPOST_USER" -- /usr/bin/env -i HOME="$home" USER="$OUTPOST_USER" LOGNAME="$OUTPOST_USER" \
            PATH=/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin LANG=C.UTF-8 \
            XDG_RUNTIME_DIR="/run/user/$uid" DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$uid/bus" \
            OUTPOST_HOST_HELPERS=external UI_PLAIN=true UI_ASSUME_YES=true "$@"
    ) </dev/null >>"$RUN_LOG" 2>&1
}

# move_data TARGET - install.sh puts the large folders in TARGET (or back:
# none); on failure core is started again with the settings it had
move_data() {
    local err
    if as_outpost "$OUTPOST_DIR/install.sh" --yes --plain "--large-data-dir=$1"; then
        finish "done"
        return 0
    fi
    err="$(sed -n 's/^.*\[error\][^ ]* //p' "$RUN_LOG" | tail -n 1)"
    as_outpost "$OUTPOST_DIR/start.sh" || true
    finish failed "${err:-Moving the data stopped; see $RUN_LOG.}"
    return 0
}

# use_drive UUID - mount the drive (at boot and when plugged in), move the data there
use_drive() {
    local uuid="$1" dev="" d fs mnt target
    while IFS= read -r d; do
        [[ -n "$d" && "$(lsblk -dno UUID "$d" 2>/dev/null || true)" == "$uuid" ]] && dev="$d"
    done <<<"$(usb_partitions 2>/dev/null || true)"
    [[ -n "$dev" ]] || { finish failed "That drive is not plugged in (any more)."; return 0; }
    fs="$(lsblk -dno FSTYPE "$dev" 2>/dev/null || true)"
    supported_fs "$fs" || { finish failed "Outpost can't use a $fs drive: format it as exFAT or ext4 first."; return 0; }

    echo "== Mounting $dev ($fs)" >>"$RUN_LOG"
    if ! "$LIB_DIR/install-usb-storage.sh" --device "$dev" --user "$OUTPOST_USER" --yes </dev/null >>"$RUN_LOG" 2>&1; then
        finish failed "Could not mount the drive: $(grep '^ERROR' "$RUN_LOG" | tail -n 1 | sed 's/^ERROR: //')"
        return 0
    fi
    mnt="$(findmnt -rno TARGET --source "$dev" 2>/dev/null | head -n 1 || true)"
    [[ -n "$mnt" && "$mnt" =~ $plain_path ]] || { finish failed "The drive did not mount at a plain path."; return 0; }
    target="$mnt/outpost"
    if [[ ! -d "$target" ]]; then
        as_user mkdir -p "$target" || { finish failed "Could not make $target."; return 0; }
    fi
    echo "== Moving maps, books and files to $target" >>"$RUN_LOG"
    move_data "$target"
}

REQUEST=""
if [[ "$MODE" == request ]]; then
    if [[ -f "$REQUEST_FILE" && ! -L "$REQUEST_FILE" ]]; then
        REQUEST="$(as_user head -c 80 "$REQUEST_FILE" 2>/dev/null | head -n 1 | tr -s ' \t\r' ' ' || true)"
        REQUEST="${REQUEST% }"
    fi
    # removing it runs this once more: no request, only the report
    as_user rm -f "$REQUEST_FILE" 2>/dev/null || true
fi

# a run cut off (power, reboot) never finished: say so
pid="$(run_get PID)"
if [[ "$(run_get STATE)" == running ]] && { [[ ! "$pid" =~ ^[0-9]+$ ]] || ! kill -0 "$pid" 2>/dev/null; }; then
    run_set STATE failed
    run_set ERROR "The last move was interrupted (restart?). Choose the place again."
fi

case "$REQUEST" in
    "" | scan) report; exit 0 ;;
esac
if [[ "$(run_get STATE)" == running ]]; then
    log "A move is still running: ignored '$REQUEST'."
    report
    exit 0
fi
case "$REQUEST" in
    sd | "use "*) ;;
    *) log "Ignored an unknown request in storage.request."; report; exit 0 ;;
esac
if [[ "$REQUEST" == "use "* && ! "${REQUEST#use }" =~ ^[A-Za-z0-9-]{1,40}$ ]]; then
    log "Ignored a request with an invalid UUID."
    report
    exit 0
fi

(umask 077; : >"$RUN_LOG")
run_set PID "$$"
run_set STATE running
run_set REQUEST "$REQUEST"
run_set STARTED "$(date +%s)"
run_set FINISHED ""
run_set ERROR ""
report
log "Started: $REQUEST"
case "$REQUEST" in
    sd)
        echo "== Moving maps, books and files back to the data folder" >>"$RUN_LOG"
        move_data none
        ;;
    *) use_drive "${REQUEST#use }" ;;
esac
