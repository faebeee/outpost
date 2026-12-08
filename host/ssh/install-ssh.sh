#!/usr/bin/env bash
#
# install-ssh.sh
#
# Installs the host helper that lets an Outpost admin switch SSH on and off
# from the web app or the TUI (outpost-ssh.sh): the script, a oneshot
# service (also run at boot, to report the server's state) and a path unit
# that runs it whenever core changes <CORE_DATA_DIR>/ssh/ssh.request.
# Installs the OpenSSH server (openssh-server, apt or dnf) when it is
# missing. Installing the helper does not switch SSH on or off.
#
# Re-run it after moving CORE_DATA_DIR (./manage.sh ssh setup).
#
# Usage: sudo ./install-ssh.sh [--data-dir DIR]
#
#   --data-dir DIR   core's data folder (default: CORE_DATA_DIR from the
#                    outpost .env, else <Outpost>/data/core); the helper
#                    uses its ssh/ subfolder

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUTPOST_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"

BIN_PATH="/usr/local/bin/outpost-ssh.sh"
ENV_PATH="/etc/outpost-ssh.env"
SERVICE_PATH="/etc/systemd/system/outpost-ssh.service"
PATH_UNIT_PATH="/etc/systemd/system/outpost-ssh.path"

usage() { echo "Usage: sudo $0 [--data-dir DIR]"; }

CORE_DIR=""
while [[ $# -gt 0 ]]; do
    case "$1" in
        --data-dir)
            [[ $# -ge 2 && -n "$2" ]] || { usage >&2; exit 1; }
            CORE_DIR="$2"; shift 2 ;;
        --data-dir=*) CORE_DIR="${1#--data-dir=}"; shift ;;
        -h|--help) usage; exit 0 ;;
        *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
    esac
done

if [[ $EUID -ne 0 ]]; then
    echo "Please run this installer as root (e.g. sudo $0)" >&2
    exit 1
fi

if ! command -v systemctl >/dev/null 2>&1; then
    echo "ERROR: systemd not found. The SSH switch needs a systemd Linux host (Raspberry Pi OS)." >&2
    exit 1
fi

if [[ -z "$CORE_DIR" && -f "$OUTPOST_DIR/.env" ]]; then
    CORE_DIR="$(sed -n 's/^CORE_DATA_DIR=//p' "$OUTPOST_DIR/.env" | tail -n 1)"
    CORE_DIR="${CORE_DIR%\"}"; CORE_DIR="${CORE_DIR#\"}"
fi
CORE_DIR="${CORE_DIR:-./data/core}"
case "$CORE_DIR" in
    /*) ;;
    *) CORE_DIR="$OUTPOST_DIR/${CORE_DIR#./}" ;;
esac
if [[ ! -d "$CORE_DIR" ]]; then
    echo "ERROR: $CORE_DIR does not exist. Run ./install.sh first." >&2
    exit 1
fi
CORE_DIR="$(cd "$CORE_DIR" && pwd -P)"
DATA_DIR="$CORE_DIR/ssh"
# systemd unit paths: no spaces or specials (they would need escaping)
if [[ ! "$DATA_DIR" =~ ^/[A-Za-z0-9._/@+-]+$ ]]; then
    echo "ERROR: the data folder path '$DATA_DIR' contains spaces or special characters." >&2
    echo "Move CORE_DATA_DIR to a plain path (./install.sh) and try again." >&2
    exit 1
fi
if [[ -L "$DATA_DIR" ]]; then
    echo "ERROR: $DATA_DIR is a symlink." >&2
    exit 1
fi
# owned like core's folder: core writes the request there
if [[ ! -d "$DATA_DIR" ]]; then
    install -d -m 755 -o "$(stat -c %u "$CORE_DIR")" -g "$(stat -c %g "$CORE_DIR")" "$DATA_DIR"
fi

server=false
for u in ssh.service sshd.service; do
    out="$(systemctl list-unit-files "$u" 2>/dev/null || true)"
    grep -q "^$u" <<<"$out" && server=true
done
if ! $server; then
    if command -v apt-get >/dev/null 2>&1; then
        echo "Installing openssh-server (apt)"
        apt-get install -y --no-install-recommends openssh-server || echo "WARNING: could not install openssh-server (no internet?)." >&2
    elif command -v dnf >/dev/null 2>&1; then
        echo "Installing openssh-server (dnf)"
        dnf install -y openssh-server || echo "WARNING: could not install openssh-server (no internet?)." >&2
    else
        echo "WARNING: please install the OpenSSH server (openssh-server)." >&2
    fi
fi

echo "Installing outpost-ssh.sh to $BIN_PATH"
install -m 755 "$SCRIPT_DIR/outpost-ssh.sh" "$BIN_PATH"

echo "Writing $ENV_PATH (DATA_DIR=$DATA_DIR)"
printf '# written by install-ssh.sh\nDATA_DIR=%s\n' "$DATA_DIR" > "$ENV_PATH"
chmod 644 "$ENV_PATH"

echo "Installing systemd units"
install -m 644 "$SCRIPT_DIR/outpost-ssh.service" "$SERVICE_PATH"
sed "s|@REQUEST@|$DATA_DIR/ssh.request|" "$SCRIPT_DIR/outpost-ssh.path.in" > "$PATH_UNIT_PATH"
chmod 644 "$PATH_UNIT_PATH"

systemctl daemon-reload
systemctl enable outpost-ssh.service outpost-ssh.path >/dev/null
systemctl restart outpost-ssh.path
# tell core the switch is there (an old request is dropped, not applied)
rm -f "$DATA_DIR/ssh.request"
"$BIN_PATH" --report >/dev/null || echo "WARNING: could not write ssh.json" >&2

cat <<EOT

SSH switch installed. Admins can now turn SSH on and off on the Config
screen of the web app and in the TUI (Admin > System).

    Switch:     ./manage.sh ssh on|off|status
    Log:        journalctl -u outpost-ssh.service
    Uninstall:  sudo $SCRIPT_DIR/uninstall-ssh.sh

EOT
