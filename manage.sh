#!/usr/bin/env bash
# manage.sh - day-to-day commands: module state, start/stop, logs, and each
# module's own commands (lib/modules/<module>.sh, <name>_manage).
set -euo pipefail

# where it was called from: backup/restore paths are relative to it
CALLER_DIR="$PWD"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"
ROOT_DIR="$SCRIPT_DIR"

# shellcheck source=lib/common.sh
source "$ROOT_DIR/lib/common.sh"
# shellcheck source=lib/modules.sh
source "$ROOT_DIR/lib/modules.sh"
# shellcheck source=lib/autostart.sh
source "$ROOT_DIR/lib/autostart.sh"
# shellcheck source=lib/runtime.sh
source "$ROOT_DIR/lib/runtime.sh"
# shellcheck source=lib/ssh.sh
source "$ROOT_DIR/lib/ssh.sh"
# shellcheck source=lib/backup.sh
source "$ROOT_DIR/lib/backup.sh"
# shellcheck source=lib/drive.sh
source "$ROOT_DIR/lib/drive.sh"
load_module_hooks

usage() {
  cat <<USAGE
Usage: ./manage.sh <command> [args]

  status                      every module: installed, running, health
  start MODULE / stop MODULE  same as the dashboard's START / STOP
  logs [MODULE]               follow the logs (default: core)
  tui                         Outpost in this terminal: status, modules, board, chat,
                              supplies, missions, and for admins users, network,
                              sync, backup, logs (log in with your account)
  autostart on|off|status     start Outpost when this machine boots (on by default)
  ssh on|off|status           log in to this machine from another computer (sudo)
  ssh setup                   let admins switch SSH in the web app and the TUI (sudo)
  storage status              where maps, books and shared files are
  storage setup               let admins put them on a USB drive in the web app (sudo)
  users                       the accounts that can log in, and their role
  users reset-password NAME   set a new password (e.g. the admin's, when forgotten)
  backup [--files] [DEST]     back up accounts, notes, missions, ... (and the shared
                              files with --files) and copy the zip to DEST
  restore FILE                restore a backup (Outpost restarts; the replaced data
                              is kept in the data folder)

Module commands:
USAGE
  local m
  for m in $(all_modules); do
    run_hook "$m" usage || true
  done
  echo
  echo "Modules: $(all_modules | tr '\n' ' ')"
  echo "Add or remove modules by re-running ./install.sh."
}

require_env() {
  if [[ ! -f "$ENV_FILE" ]]; then
    log_error "Run ./install.sh first."
    exit 1
  fi
}

require_module() {
  if [[ -z "${1:-}" ]] || ! is_module "$1"; then
    log_error "Unknown module '${1:-}'. Modules: $(all_modules | tr '\n' ' ')"
    exit 1
  fi
  if ! is_installed "$1"; then
    log_error "$(module_label "$1") is not installed. Add it with ./install.sh."
    exit 1
  fi
}

# cmd_users [reset-password NAME] - the accounts, through core's API as the
# local admin (core_api), so it works when no admin can log in any more.
cmd_users() {
  local list id pw again out
  if ! list="$(core_api GET /api/users 2>&1)"; then
    log_error "Core did not answer: ${list:-is it running? (./start.sh)}"
    exit 1
  fi
  case "${1:-}" in
    "")
      if [[ "$list" == "[]" ]]; then
        log_info "No accounts yet: open the web app to create the admin account."
        return
      fi
      printf '%-34s %s\n' USER ROLE
      printf '%s\n' "$list" | grep -o '"username":"[^"]*","role":"[a-z]*"' \
        | sed 's/"username":"\([^"]*\)","role":"\([a-z]*\)"/\1 \2/' \
        | while read -r name role; do printf '%-34s %s\n' "$name" "$role"; done
      ;;
    reset-password)
      [[ -n "${2:-}" ]] || { usage; exit 1; }
      id="$(printf '%s\n' "$list" | grep -o "\"id\":\"[^\"]*\",\"username\":\"$(printf '%s' "$2" | tr 'A-Z' 'a-z')\"" | sed 's/"id":"\([^"]*\)".*/\1/' || true)"
      if [[ -z "$id" ]]; then
        log_error "No account '$2'. See ./manage.sh users"
        exit 1
      fi
      ui_secret "New password for $2 (at least 8 characters)" || exit 1
      pw="$UI_REPLY"
      ui_secret "The same password again" || exit 1
      again="$UI_REPLY"
      if [[ "$pw" != "$again" ]]; then
        log_error "The two passwords differ; nothing changed."
        exit 1
      fi
      # JSON string: escape backslashes and quotes
      pw="${pw//\\/\\\\}"; pw="${pw//\"/\\\"}"
      if out="$(core_api PATCH "/api/users/$id" "{\"password\":\"$pw\"}" 2>&1)"; then
        log_ok "New password set for $2; it is logged out everywhere."
      else
        log_error "Not changed: $out"
        exit 1
      fi
      ;;
    *) usage; exit 1 ;;
  esac
}

# cmd_tui - the terminal app (apps/tui), run next to core so it reaches it on
# loopback like the scripts' core_api, but over HTTPS, trusting only this
# outpost's certificate authority (CORE_DATA_DIR/tls/ca.crt): with .runtime's
# Node in process mode, inside core's container (its Node, its bundled copy)
# otherwise. It logs in with an account and talks only to core's API.
cmd_tui() {
  local port url ca dir app="apps/tui/dist/tui.mjs"
  if [[ ! -t 0 || ! -t 1 ]]; then
    log_error "The TUI needs a terminal (over SSH: ssh -t)."
    exit 1
  fi
  if [[ "$(get_env TLS)" == false ]]; then
    log_error "The TUI talks to core over HTTPS only, and HTTPS is switched off (TLS=false in .env)."
    exit 1
  fi
  port="$(get_env PORT)"
  url="https://127.0.0.1:${port:-8080}"
  if is_process_mode; then
    if ! runtime_running; then
      log_error "Outpost is not running. Start it with ./start.sh"
      exit 1
    fi
    if [[ ! -f "$ROOT_DIR/$app" || ! -x "$(runtime_node)" ]]; then
      log_error "The TUI is not built yet. Run ./start.sh (it builds Outpost), then try again."
      exit 1
    fi
    dir="$(get_env CORE_DATA_DIR)"
    ca="$(runtime_abs "${dir:-./data/core}")/tls/ca.crt"
    exec "$(runtime_node)" "$ROOT_DIR/$app" --url "$url" --ca "$ca"
  fi
  if [[ "$(podman inspect -f '{{.State.Running}}' outpost-core 2>/dev/null || true)" != true ]]; then
    log_error "Core is not running. Start Outpost with ./start.sh"
    exit 1
  fi
  if ! podman exec outpost-core test -f "/app/$app" 2>/dev/null; then
    log_error "This version of core's image has no TUI. Update with ./update.sh (or ./start.sh --build)."
    exit 1
  fi
  # CORE_DATA_DIR is core's /app/data
  exec podman exec -it -e "TERM=${TERM:-xterm-256color}" -e COLORTERM -e LANG outpost-core \
    node "/app/$app" --url "$url" --ca /app/data/tls/ca.crt
}

cmd_status() {
  local m state
  printf '%-12s %-10s %s\n' MODULE INSTALLED STATE
  for m in core $(all_modules); do
    if [[ "$m" == core ]] && is_process_mode; then
      if runtime_running; then state="running (without containers)"; else state="stopped (./start.sh)"; fi
      printf '%-12s %-10s %s\n' "$m" yes "$state"
    elif [[ "$m" != core ]] && is_installed "$m" && ! has_container "$m"; then
      printf '%-12s %-10s %s\n' "$m" yes "part of core"
    elif [[ "$m" == core ]] || is_installed "$m"; then
      state="$(podman ps -a --filter "name=^outpost-$m\$" --format '{{.Status}}' 2>/dev/null | head -n 1)"
      printf '%-12s %-10s %s\n' "$m" yes "${state:-no container (run ./start.sh)}"
    else
      printf '%-12s %-10s %s\n' "$m" no -
    fi
  done
  local latest
  latest="$(update_available)"
  if [[ -n "$latest" ]]; then
    echo
    log_info "Update available: Outpost $latest (install it with ./update.sh)"
  fi
}

case "${1:-}" in
  status) require_env; cmd_status ;;
  start|stop)
    require_env
    require_module "${2:-}"
    if out="$(core_api POST "/api/modules/$2/$1" 2>&1)"; then
      log_ok "$(module_label "$2"): ${1/stop/stopp}ed"
    else
      log_error "Core did not $1 $2: ${out:-is core running? (./start.sh)}"
      exit 1
    fi
    ;;
  logs)
    require_env
    target="${2:-core}"
    if is_process_mode; then
      [[ "$target" == core ]] || require_module "$target"
      runtime_logs
      exit 0
    fi
    if [[ "$target" != core ]]; then
      require_module "$target"
      # Maps, Library and Network log through core
      if ! has_container "$target"; then
        log_info "$(module_label "$target") is part of core: following core's log."
        target=core
      fi
    fi
    podman logs -f "outpost-$target"
    ;;
  users) require_env; shift; cmd_users "$@" ;;
  tui) require_env; cmd_tui ;;
  backup|restore)
    require_env
    cmd="$1"
    shift
    rc=0
    "cmd_$cmd" "$@" || rc=$?
    [[ $rc -ne 2 ]] || usage
    exit "$rc"
    ;;
  autostart)
    case "${2:-status}" in
      on) require_env; ensure_linger; autostart_enable ;;
      off) autostart_disable ;;
      status)
        if autostart_enabled; then log_ok "Outpost starts at boot"; else log_info "Outpost does not start at boot (./manage.sh autostart on)"; fi
        ;;
      *) usage; exit 1 ;;
    esac
    ;;
  ssh)
    case "${2:-status}" in
      on) require_env; ssh_enable ;;
      off) ssh_disable ;;
      setup) require_env; ssh_setup ;;
      status) ssh_status ;;
      *) usage; exit 1 ;;
    esac
    ;;
  storage)
    case "${2:-status}" in
      setup) require_env; drive_setup ;;
      status) require_env; drive_status ;;
      *) usage; exit 1 ;;
    esac
    ;;
  help|-h|--help) usage ;;
  *)
    m="${1:-}"
    if [[ -n "$m" ]] && is_module "$m"; then
      require_env
      require_module "$m"
      shift
      rc=0
      run_hook "$m" manage "$@" || rc=$?
      if [[ $rc -eq 2 || $rc -eq 127 ]]; then
        usage
        exit 1
      fi
      exit "$rc"
    fi
    usage
    exit 1
    ;;
esac
