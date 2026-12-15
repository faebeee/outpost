#!/usr/bin/env bash
# lib/modules/mesh.sh - Mesh (apps/mesh): a Meshtastic or MeshCore radio
# plugged in by USB. Core opens its serial port and keeps the messages
# (domain mesh); install.sh finds the radio and writes MESH_DEVICE, and
# these commands go through core's API (core_api in lib/modules.sh).

# mesh_radios - the serial devices a radio may be, one per line: the stable
# names under /dev/serial/by-id on Linux, the USB serial ports on macOS.
mesh_radios() {
  local f
  if is_macos; then
    for f in /dev/cu.usbmodem* /dev/cu.usbserial* /dev/cu.SLAB_USBtoUART* /dev/cu.wchusbserial*; do
      [[ -c "$f" ]] && printf '%s\n' "$f"
    done
  else
    for f in /dev/serial/by-id/*; do
      [[ -e "$f" ]] && printf '%s\n' "$f"
    done
  fi
  return 0
}

# mesh_join_group - the account into the serial device's group (queued by
# mesh_configure); applies from the next login, i.e. after a restart.
MESH_GROUP=""
mesh_join_group() {
  sudo usermod -aG "$MESH_GROUP" "$USER" || return 1
  log_ok "$USER is in the group $MESH_GROUP: the radio can be used after the next restart"
}

mesh_configure() {
  local current radios count dev group items=() line
  mkdir -p "$(get_env MESH_DATA_DIR)"
  if is_macos && [[ "$(get_env OUTPOST_RUNTIME)" != processes ]]; then
    set_env MESH_DEVICE /dev/null
    log_warn "Mesh: the Podman machine on a Mac can't reach USB devices; run Outpost with --processes to use a radio."
    return 0
  fi
  current="$(get_env MESH_DEVICE)"
  radios="$(mesh_radios)"
  count=0
  [[ -n "$radios" ]] && count="$(printf '%s\n' "$radios" | wc -l | tr -d ' ')"
  if [[ -n "$current" && "$current" != /dev/null && -e "$current" ]]; then
    dev="$current"
  elif [[ "$count" -eq 0 ]]; then
    set_env MESH_DEVICE /dev/null
    log_warn "Mesh: no radio found. Plug it in by USB and run ./install.sh again."
    return 0
  elif [[ "$count" -eq 1 ]]; then
    dev="$radios"
  else
    while IFS= read -r line; do
      items+=("$line|${line##*/}|")
    done <<<"$radios"
    ui_select "Mesh: which USB device is the radio?" "${items[0]%%|*}" "${items[@]}"
    dev="$UI_REPLY"
  fi
  set_env MESH_DEVICE "$dev"
  log_ok "Mesh radio: $dev"
  if [[ ! -r "$dev" || ! -w "$dev" ]]; then
    group="$(file_group "$dev")"
    if [[ "${UI_ASSUME_YES:-}" != true && -n "$group" && "$group" != root ]]; then
      MESH_GROUP="$group"
      root_task mesh_join_group "Mesh radio: add $USER to the group $group" \
        "sudo usermod -aG $group $USER (then restart the Pi)"
    else
      log_warn "$USER can't use $dev. Fix with: sudo usermod -aG ${group:-dialout} $USER (then restart the Pi)"
    fi
  fi
}

mesh_usage() {
  cat <<USAGE
  mesh status                 the radio: connected or not, its name and firmware
  mesh nodes                  the nodes heard on the mesh
  mesh send CONV TEXT         send TEXT to a conversation: ch:0 (a channel) or node:ID
USAGE
}

# mesh_api METHOD PATH [JSON] - core_api: the body on success; else core's message and exit 1.
mesh_api() {
  local out msg
  if out="$(core_api "$@" 2>&1)"; then
    printf '%s' "$out"
    return 0
  fi
  msg="$(sed -n 's/.*"message":"\([^"]*\)".*/\1/p' <<<"$out")"
  log_error "Mesh: ${msg:-${out:-core did not answer; is Outpost running? (./start.sh)}}"
  exit 1
}

# mesh_field JSON KEY - a string field of a flat JSON object ("" if null)
mesh_field() {
  printf '%s\n' "$1" | sed -n "s/.*\"$2\":\"\\([^\"]*\\)\".*/\\1/p" | head -n 1
}

mesh_status() {
  local json state radio
  json="$(mesh_api GET /api/mesh/status)" || exit 1
  state="$(mesh_field "$json" state)"
  radio="$(sed -n 's/.*"radio":{\([^}]*\)}.*/\1/p' <<<"$json")"
  printf 'State:    %s\n' "$state"
  printf 'Device:   %s\n' "$(mesh_field "$json" device)"
  if [[ -n "$radio" ]]; then
    printf 'Radio:    %s (%s)\n' "$(mesh_field "{$radio}" name)" "$(mesh_field "{$radio}" id)"
    printf 'Firmware: %s %s\n' "$(mesh_field "{$radio}" firmware)" "$(mesh_field "{$radio}" firmwareVersion)"
  fi
  if [[ -n "$(mesh_field "$json" error)" ]]; then printf 'Problem:  %s\n' "$(mesh_field "$json" error)"; fi
  return 0
}

mesh_nodes() {
  local json rows
  json="$(mesh_api GET /api/mesh/nodes)" || exit 1
  rows="$(grep -o '"id":"[^"]*","name":"[^"]*"' <<<"$json" || true)"
  if [[ -z "$rows" ]]; then
    log_warn "No nodes heard yet."
    return 0
  fi
  printf '%-14s %s\n' "ID" "NAME"
  sed 's/^"id":"\([^"]*\)","name":"\([^"]*\)"$/\1\t\2/' <<<"$rows" | while IFS="$(printf '\t')" read -r id name; do
    printf '%-14s %s\n' "$id" "$name"
  done
}

# mesh_json_text TEXT - TEXT as a JSON string's contents (quotes and
# backslashes escaped, tabs and line breaks as spaces)
mesh_json_text() {
  local s="$1"
  s="${s//\\/\\\\}"
  s="${s//\"/\\\"}"
  printf '%s' "$s" | tr '\t\r\n' '   '
}

mesh_send() {
  local conv="${1:-}" text="${2:-}" json
  if [[ -z "$conv" || -z "$text" ]]; then
    log_error "Usage: ./manage.sh mesh send CONV TEXT (CONV: ch:0 ... ch:7, or node:ID from ./manage.sh mesh nodes)"
    exit 1
  fi
  json="$(mesh_api POST /api/mesh/messages "{\"conversation\":\"$(mesh_json_text "$conv")\",\"text\":\"$(mesh_json_text "$text")\"}")" || exit 1
  log_ok "Queued for the radio (message $(sed -n 's/^{"id":\([0-9]*\).*/\1/p' <<<"$json"))."
}

mesh_manage() {
  local cmd="${1:-}"
  shift || true
  case "$cmd" in
    status) mesh_status ;;
    nodes) mesh_nodes ;;
    send) mesh_send "$@" ;;
    *) return 2 ;;
  esac
}
