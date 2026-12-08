#!/usr/bin/env bash
#
# outpost-ssh.sh
#
# Switches SSH (OpenSSH's server) on or off for Outpost. Core runs without
# root and can't, so an admin's switch (Config screen, the TUI's Admin)
# makes core write "on" or "off" to <CORE_DATA_DIR>/ssh/ssh.request and
# this script, run as root by outpost-ssh.service whenever that file
# changes (outpost-ssh.path), applies it and removes the request:
#
#   on:   the host keys it lacks (ssh-keygen -A), Debian's
#         /etc/ssh/sshd_not_to_be_run removed, the server enabled and
#         started (ssh.service or sshd.service).
#   off:  the server (and Ubuntu's ssh.socket) stopped and disabled.
#         Sessions that are open stay.
#
# and reports in <CORE_DATA_DIR>/ssh/ssh.json: whether the server is
# installed and running, the request applied, when, and an error. It never
# installs a package (that needs internet: install-ssh.sh does it).
#
# The request file is written by an unprivileged user: only "on" and "off"
# are accepted, a symlink is ignored, the report never follows one.
#
# Config: /etc/outpost-ssh.env (DATA_DIR=..., written by install-ssh.sh).
#
# Usage: sudo outpost-ssh.sh [--report | on | off]
#   (none)     apply ssh.request (outpost-ssh.service)
#   --report   only write ssh.json (at boot and by the installer)
#   on | off   switch now (./manage.sh ssh on|off)

set -euo pipefail

ENV_FILE="/etc/outpost-ssh.env"
LOG_TAG="outpost-ssh"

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
    on | off) MODE="$1" ;;
    *) echo "Usage: sudo $0 [--report | on | off]" >&2; exit 1 ;;
esac

# DATA_DIR only (an allow-list; the file is never sourced)
DATA_DIR=""
if [[ -f "$ENV_FILE" && ! -L "$ENV_FILE" ]]; then
    DATA_DIR="$(sed -n 's/^DATA_DIR=//p' "$ENV_FILE" | head -n 1)"
fi
if [[ ! "$DATA_DIR" =~ ^/[A-Za-z0-9._/@+-]+$ || ! -d "$DATA_DIR" || -L "$DATA_DIR" ]]; then
    log "DATA_DIR in $ENV_FILE is missing or not a plain folder: re-run install-ssh.sh."
    exit 1
fi
REQUEST_FILE="$DATA_DIR/ssh.request"
STATUS="$DATA_DIR/ssh.json"

# unit - the server's systemd unit (ssh.service on Debian, Raspberry Pi OS
# and Ubuntu, sshd.service on Fedora); empty when OpenSSH isn't installed.
unit() {
    local u out
    for u in ssh.service sshd.service; do
        out="$(systemctl list-unit-files "$u" 2>/dev/null || true)"
        if grep -q "^$u" <<<"$out"; then
            printf '%s\n' "$u"
            return 0
        fi
    done
}

running() {
    local u="$1"
    [[ -n "$u" ]] || return 1
    systemctl is-active --quiet "$u" 2>/dev/null || systemctl is-active --quiet ssh.socket 2>/dev/null
}

# report REQUEST ERROR - ssh.json, without following a symlink placed there
report() {
    local request="$1" error="$2" u server=false on=false tmp
    u="$(unit)"
    [[ -n "$u" ]] && server=true
    running "$u" && on=true
    tmp="$(mktemp "$DATA_DIR/.ssh.json.XXXXXX")"
    printf '{"server":%s,"on":%s,"unit":"%s","request":"%s","error":"%s","applied_at":%s}\n' \
        "$server" "$on" "${u:-}" "$request" "$error" "$(date +%s)" >"$tmp"
    chmod 644 "$tmp"
    chown "$(stat -c %u:%g "$DATA_DIR")" "$tmp" 2>/dev/null || true
    mv -f "$tmp" "$STATUS"
}

fail() {
    log "ERROR: $2"
    report "$1" "$2"
    exit 1
}

switch_on() {
    local u
    u="$(unit)"
    [[ -n "$u" ]] || fail on "The OpenSSH server is not installed: run ./manage.sh ssh on on the Pi (it needs internet once)."
    if [[ -e /etc/ssh/sshd_not_to_be_run ]]; then
        rm -f /etc/ssh/sshd_not_to_be_run
    fi
    ssh-keygen -A >/dev/null 2>&1 || fail on "Could not make the host keys (ssh-keygen -A)."
    systemctl enable --now "$u" >/dev/null 2>&1 || fail on "Could not start $u (journalctl -u $u)."
}

switch_off() {
    local u
    u="$(unit)"
    [[ -n "$u" ]] || return 0
    systemctl disable --now ssh.socket >/dev/null 2>&1 || true
    systemctl disable --now "$u" >/dev/null 2>&1 || fail off "Could not stop $u."
}

REQUEST="$MODE"
if [[ "$MODE" == request ]]; then
    REQUEST=""
    if [[ -f "$REQUEST_FILE" && ! -L "$REQUEST_FILE" ]]; then
        REQUEST="$(head -c 16 "$REQUEST_FILE" | tr -d '[:space:]')"
    fi
    # removing it runs this once more: no request, only the report
    rm -f "$REQUEST_FILE"
    [[ -n "$REQUEST" ]] || MODE=report
fi

case "$MODE" in
    report) report "" ""; exit 0 ;;
esac
case "$REQUEST" in
    on) switch_on ;;
    off) switch_off ;;
    *) fail "" "Ignored an unknown request in ssh.request." ;;
esac
report "$REQUEST" ""
log "SSH switched $REQUEST."
