#!/usr/bin/env bash
# lib/modules/network.sh - the Pi's interfaces and its Wi-Fi (apps/network).
#
# Core (rootless, domain network; no container of its own) shows every
# interface and lets admins give each Wi-Fi interface its job: join a Wi-Fi
# network or run a hotspot. Root's Wi-Fi helper host/wifi (systemd) applies
# that, keeps it at every boot and opens the rescue hotspot when the Pi has
# no connection. The configure hook queues installing or re-pointing that
# helper (it needs the absolute NETWORK_DATA_DIR and root: root_task,
# lib/install.sh), and the hotspot name and captive portal (host/hotspot-name).

# network_helpers_external - the host helpers are installed by whoever runs
# install.sh, as root, afterwards (OUTPOST_HOST_HELPERS=external: root's
# host/storage helper, and devices flashed with the former Outpost OS image),
# so no sudo prompt here.
network_helpers_external() { [[ "${OUTPOST_HOST_HELPERS:-}" == external ]]; }

network_configure() {
  if is_macos; then
    ui_note "Network: on macOS there is no Wi-Fi to manage (the screen lists nothing)."
    return 0
  fi
  if ! has_cmd nmcli; then
    log_warn "Network: NetworkManager (nmcli) not found; the Wi-Fi helper needs it (Raspberry Pi OS Bookworm or newer)."
    return 0
  fi
  # set by install.sh's storage step (lib/storage.sh)
  network_ensure_helper "$(get_env NETWORK_DATA_DIR)"
  network_ensure_hotspot_name
}

# network_helper_current - the helper installed on the host is this version's.
network_helper_current() {
  cmp -s "$ROOT_DIR/host/wifi/outpost-wifi.sh" /usr/local/bin/outpost-wifi.sh \
    && cmp -s "$ROOT_DIR/host/wifi/90-outpost-wifi" /etc/NetworkManager/dispatcher.d/90-outpost-wifi
}

# network_ensure_helper DATA_DIR - the Wi-Fi helper: offer to install it,
# re-point it to DATA_DIR or update it to this version (also replaces the
# helpers of older versions, host/hotspot-pi and host/network-guard).
network_ensure_helper() {
  local new="$1" current_dir=""
  network_helpers_external && return 0
  # its settings are root's (600): the data folder is read from the path unit
  [[ -r /etc/systemd/system/outpost-wifi.path ]] \
    && current_dir="$(sed -n 's|^PathChanged=\(.*\)/wifi.request$|\1|p' /etc/systemd/system/outpost-wifi.path | head -n 1)"
  if [[ -n "$current_dir" && "$current_dir" == "$(cd "$new" && pwd -P)" ]]; then
    network_helper_current && return 0
    ui_note "Network: the Wi-Fi helper on the host is from an older version of Outpost."
  elif [[ -n "$current_dir" ]]; then
    ui_note "Network: the Wi-Fi helper still watches $current_dir."
  fi
  # unattended (--yes, e.g. update.sh): no sudo password prompt
  if [[ "${UI_ASSUME_YES:-}" == true ]]; then
    log_warn "Install it later: ./manage.sh network install-helper"
    return 0
  fi
  root_task network_install_helper "Network: the Wi-Fi helper (each interface joins a network or runs a hotspot)" \
    "./manage.sh network install-helper"
}

# network_install_helper - root_task: the helper, watching NETWORK_DATA_DIR.
network_install_helper() {
  if ! sudo "$ROOT_DIR/host/wifi/install-wifi.sh" --data-dir "$(get_env NETWORK_DATA_DIR)"; then
    log_warn "Network: the Wi-Fi helper was not installed; the Network screen can't change the Wi-Fi."
    return 1
  fi
}

# The hotspot name (host/hotspot-name, root): devices on a hotspot open
# Outpost at http://<name>.local:<PORT>, and its captive portal (phones that
# join show the welcome page; popup by default). Offered like the helper:
# install, or update it to this version or to a new PORT; the name and the
# portal are asked only with --advanced. The installed name: hotspot_name,
# its other settings: hotspot_setting (lib/platform.sh).
valid_hotspot_name() {
  if [[ ! "$1" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$ ]]; then
    echo "Use letters a-z, digits and '-' (no '.local'), at most 63 characters."
    return 1
  fi
}

valid_portal_mode() {
  case "$1" in
    popup | quiet | off) ;;
    *) echo "Use popup, quiet or off."; return 1 ;;
  esac
}

network_ensure_hotspot_name() {
  local name port portal current=false
  network_helpers_external && return 0
  port="$(get_env PORT)"; port="${port:-8080}"
  name="$(hotspot_name)"
  portal="$(hotspot_setting PORTAL)"
  if [[ -n "$name" ]]; then
    cmp -s "$ROOT_DIR/host/hotspot-name/outpost-hotspot-name.sh" /usr/local/bin/outpost-hotspot-name.sh \
      && cmp -s "$ROOT_DIR/host/hotspot-name/portal-hosts" /usr/local/share/outpost-hotspot-name/portal-hosts \
      && [[ "$(hotspot_setting PORT)" == "$port" ]] && current=true
    [[ "$current" == true && "${INSTALL_ADVANCED:-}" != true ]] && return 0
    [[ "$current" == true ]] || ui_note "Network: the hotspot name ($name.local) on the host is from an older version of Outpost or for another port."
  fi
  # an older helper had no portal: it comes with this version
  portal="${portal:-popup}"
  # unattended (--yes, e.g. update.sh): no sudo password prompt
  if [[ "${UI_ASSUME_YES:-}" == true ]]; then
    log_warn "Install it later: ./manage.sh network hotspot-name"
    return 0
  fi
  name="${name:-outpost}"
  if [[ "${INSTALL_ADVANCED:-}" == true ]]; then
    ui_input "Network: the hotspot name (opened as <name>.local)" "$name" valid_hotspot_name
    name="$UI_REPLY"
    ui_select "Network: the captive portal on the hotspot" "$portal" \
      "popup|Popup|phones that join show Outpost's welcome page (while the Pi has no internet)" \
      "quiet|Quiet|phones are told they are online: no page, they stay connected" \
      "off|Off|nothing: people type the address"
    portal="$UI_REPLY"
    # nothing changed and up to date: no sudo
    [[ "$current" == true && "$name" == "$(hotspot_name)" && "$portal" == "$(hotspot_setting PORTAL)" ]] && return 0
  fi
  NETWORK_NAME_CHOICE="$name" NETWORK_PORTAL_CHOICE="$portal"
  root_task network_install_hotspot_name "Network: $name.local and the captive portal on the hotspot" \
    "./manage.sh network hotspot-name $name"
}

# network_install_hotspot_name - root_task: the name and portal chosen above.
NETWORK_NAME_CHOICE="" NETWORK_PORTAL_CHOICE=""
network_install_hotspot_name() {
  local port
  port="$(get_env PORT)"
  if ! sudo "$ROOT_DIR/host/hotspot-name/install-hotspot-name.sh" --name "$NETWORK_NAME_CHOICE" \
    --portal "$NETWORK_PORTAL_CHOICE" --port "${port:-8080}"; then
    log_warn "Network: the hotspot name was not set up."
    return 1
  fi
}

network_usage() {
  cat <<USAGE
  network status              every interface and its job, the rescue hotspot, the country
  network install-helper      (re)install the Wi-Fi helper (sudo); --rescue-ssid NAME and
                              --rescue-password PW change the rescue hotspot
  network cleanup [--purge]   remove what the old Network module left (old helpers, profiles,
                              device list and names; its data after a question; sudo)
  network hotspot-name [NAME] open Outpost at http://NAME.local on a hotspot (sudo; default outpost)
  network portal [popup|quiet|off]
                              the captive portal on a hotspot (sudo; no argument: show it)
USAGE
}

# network_api METHOD PATH [JSON] - core_api for the network commands: the
# response body on success; on an error core's message and exit 1.
network_api() {
  local out msg
  if out="$(core_api "$@" 2>&1)"; then
    printf '%s' "$out"
    return 0
  fi
  msg="$(sed -n 's/.*"message":"\([^"]*\)".*/\1/p' <<<"$out")"
  log_error "Network: ${msg:-${out:-core did not answer; is Outpost running? (./start.sh)}}"
  exit 1
}

network_manage() {
  case "${1:-}" in
    status)
      [[ -z "${2:-}" ]] || return 2
      network_api GET /api/network/cli/status
      ;;
    install-helper)
      shift
      load_env
      sudo "$ROOT_DIR/host/wifi/install-wifi.sh" --data-dir "${NETWORK_DATA_DIR:-./data/network}" "$@"
      ;;
    cleanup)
      [[ -z "${2:-}" || "$2" == --purge ]] && [[ -z "${3:-}" ]] || return 2
      load_env
      sudo "$ROOT_DIR/host/wifi/uninstall-old-network.sh" --data-dir "${NETWORK_DATA_DIR:-./data/network}" \
        --core-dir "${CORE_DATA_DIR:-./data/core}" ${2:+"$2"}
      ;;
    hotspot-name)
      if [[ -n "${2:-}" ]] && ! valid_hotspot_name "$2" >&2; then
        exit 1
      fi
      load_env
      sudo "$ROOT_DIR/host/hotspot-name/install-hotspot-name.sh" ${2:+--name "$2"} --port "${PORT:-8080}"
      ;;
    portal)
      if [[ -z "${2:-}" ]]; then
        if [[ -z "$(hotspot_name)" ]]; then
          log_info "The hotspot name is not set up: ./manage.sh network portal popup sets it up."
        else
          log_info "Captive portal: $(hotspot_setting PORTAL | grep . || echo off)"
        fi
        return 0
      fi
      valid_portal_mode "$2" >&2 || exit 1
      [[ -z "${3:-}" ]] || return 2
      load_env
      sudo "$ROOT_DIR/host/hotspot-name/install-hotspot-name.sh" --portal "$2" --port "${PORT:-8080}"
      ;;
    *) return 2 ;;
  esac
}
