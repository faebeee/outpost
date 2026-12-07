#!/usr/bin/env bash
#
# install-power-save.sh
#
# Saves power on a headless Raspberry Pi running Outpost: Bluetooth and
# services Outpost doesn't use off, optionally the LEDs dark, the console
# screen dark after a while, a USB hard disk spinning down when idle. See
# outpost-power-save.sh for what each does. Runtime settings only (nothing
# in config.txt, no reboot); applied now and at every boot.
#
# Re-run it to change a setting; it keeps the current ones otherwise.
#
# Usage: sudo ./install-power-save.sh [--bluetooth on|off] [--services on|off]
#                                     [--leds on|off] [--screen-blank MINUTES]
#                                     [--disk-spindown MINUTES]
#
#   --bluetooth on|off       default off (Outpost doesn't use Bluetooth)
#   --services on|off        ModemManager and triggerhappy; default off
#   --leds on|off            the activity and power LEDs; default on (they
#                            show the Pi is running)
#   --screen-blank MINUTES   console screen dark after this long; default
#                            10, 0: never
#   --disk-spindown MINUTES  a spinning USB disk stops after this long
#                            without access; default 20, 0: never. Needs
#                            hdparm (installed if missing)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

BIN_PATH="/usr/local/bin/outpost-power-save.sh"
SERVICE_PATH="/etc/systemd/system/outpost-power-save.service"
RULES_PATH="/etc/udev/rules.d/90-outpost-power-save.rules"
ENV_PATH="/etc/outpost-power-save.env"

usage() { echo "Usage: sudo $0 [--bluetooth on|off] [--services on|off] [--leds on|off] [--screen-blank MINUTES] [--disk-spindown MINUTES]"; }

BLUETOOTH="" SERVICES="" LEDS="" SCREEN_BLANK="" DISK_SPINDOWN=""
while [[ $# -gt 0 ]]; do
    [[ "$1" == -h || "$1" == --help ]] && { usage; exit 0; }
    [[ $# -ge 2 && -n "$2" ]] || { usage >&2; exit 1; }
    case "$1" in
        --bluetooth) BLUETOOTH="$2" ;;
        --services) SERVICES="$2" ;;
        --leds) LEDS="$2" ;;
        --screen-blank) SCREEN_BLANK="$2" ;;
        --disk-spindown) DISK_SPINDOWN="$2" ;;
        *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
    esac
    shift 2
done
if [[ $EUID -ne 0 ]]; then
    echo "Please run this installer as root (e.g. sudo $0)" >&2
    exit 1
fi
command -v systemctl >/dev/null 2>&1 || { echo "ERROR: power saving needs systemd." >&2; exit 1; }

# keep the current settings unless given
current() { [[ -f "$ENV_PATH" ]] && sed -n "s/^$1=//p" "$ENV_PATH" | tail -n 1; return 0; }
BLUETOOTH="${BLUETOOTH:-$(current BLUETOOTH)}"; BLUETOOTH="${BLUETOOTH:-off}"
SERVICES="${SERVICES:-$(current SERVICES)}"; SERVICES="${SERVICES:-off}"
LEDS="${LEDS:-$(current LEDS)}"; LEDS="${LEDS:-on}"
SCREEN_BLANK="${SCREEN_BLANK:-$(current SCREEN_BLANK)}"; SCREEN_BLANK="${SCREEN_BLANK:-10}"
DISK_SPINDOWN="${DISK_SPINDOWN:-$(current DISK_SPINDOWN)}"; DISK_SPINDOWN="${DISK_SPINDOWN:-20}"
for pair in "bluetooth:$BLUETOOTH" "services:$SERVICES" "leds:$LEDS"; do
    [[ "${pair#*:}" == on || "${pair#*:}" == off ]] || { echo "ERROR: --${pair%%:*} must be on or off." >&2; exit 1; }
done
for pair in "screen-blank:$SCREEN_BLANK" "disk-spindown:$DISK_SPINDOWN"; do
    [[ "${pair#*:}" =~ ^[0-9]{1,4}$ ]] || { echo "ERROR: --${pair%%:*} must be minutes (0: never)." >&2; exit 1; }
done

if [[ "$DISK_SPINDOWN" != 0 ]] && ! command -v hdparm >/dev/null 2>&1; then
    if [[ "${OUTPOST_OFFLINE_INSTALL:-false}" != true ]] && command -v apt-get >/dev/null 2>&1; then
        echo "Installing hdparm (disk spin-down)"
        apt-get install -y hdparm
    else
        echo "WARNING: hdparm is missing: no disk spin-down until it is installed."
    fi
fi

echo "Installing outpost-power-save.sh to $BIN_PATH"
install -m 755 "$SCRIPT_DIR/outpost-power-save.sh" "$BIN_PATH"
echo "Writing $ENV_PATH (Bluetooth: $BLUETOOTH, services: $SERVICES, LEDs: $LEDS, screen blank: $SCREEN_BLANK min, disk spin-down: $DISK_SPINDOWN min)"
printf '# Written by install-power-save.sh; re-run it to change.\nBLUETOOTH=%s\nSERVICES=%s\nLEDS=%s\nSCREEN_BLANK=%s\nDISK_SPINDOWN=%s\n' \
    "$BLUETOOTH" "$SERVICES" "$LEDS" "$SCREEN_BLANK" "$DISK_SPINDOWN" >"$ENV_PATH.tmp"
chmod 644 "$ENV_PATH.tmp"
mv -f "$ENV_PATH.tmp" "$ENV_PATH"
echo "Installing $SERVICE_PATH and $RULES_PATH"
install -m 644 "$SCRIPT_DIR/outpost-power-save.service" "$SERVICE_PATH"
install -d -m 755 "$(dirname "$RULES_PATH")"
install -m 644 "$SCRIPT_DIR/90-outpost-power-save.rules" "$RULES_PATH"
systemctl daemon-reload
command -v udevadm >/dev/null 2>&1 && udevadm control --reload 2>/dev/null || true
systemctl enable outpost-power-save.service >/dev/null
# now, not only at the next boot (a chroot, e.g. an image build, has no running systemd)
if [[ -d /run/systemd/system ]]; then
    "$BIN_PATH" apply
fi
echo "Power saving installed. Undo with: sudo $SCRIPT_DIR/uninstall-power-save.sh"
