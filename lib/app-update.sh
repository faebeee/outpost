#!/usr/bin/env bash
# lib/app-update.sh - lets admins install a new release from the web app and
# the TUI. Core can't run ./update.sh (it may run in a container, and it
# must not restart itself in the middle), so it writes "install" to
# CORE_DATA_DIR/update-run/request; a systemd *user* path unit
# (outpost-update.path) starts outpost-update.service, which runs
# lib/run-update.sh as this account: ./update.sh --yes, its progress in
# update-run/run.json and its output in update-run/run.log for the app.
# Nothing runs as root. CORE_UPDATE_INSTALL=false in .env turns it off
# (./install.sh then removes the units; core refuses the request).
# Needs a systemd user manager, like the start at boot (lib/autostart.sh,
# sourced by the caller). Without one, process mode still works: core runs
# as this account there and starts lib/run-update.sh itself, detached
# (lib/run-core.sh sets OUTPOST_UPDATE_SPAWN). Containers without systemd
# (macOS): ./update.sh only. Removed by ./uninstall.sh.

APP_UPDATE_PATH_UNIT="outpost-update.path"
APP_UPDATE_SERVICE="outpost-update.service"

app_update_unit_dir() {
  printf '%s\n' "${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
}

# app_update_dir - CORE_DATA_DIR/update-run, absolute.
app_update_dir() {
  local dir
  dir="$(get_env CORE_DATA_DIR)"; dir="${dir:-./data/core}"
  case "$dir" in
    /*) ;;
    *) dir="$ROOT_DIR/${dir#./}" ;;
  esac
  printf '%s/update-run\n' "${dir%/}"
}

# app_update_wanted - CORE_UPDATE_INSTALL is not switched off.
app_update_wanted() {
  case "$(get_env CORE_UPDATE_INSTALL)" in
    false|0|no|off) return 1 ;;
  esac
  return 0
}

# app_update_enable - write and start the units (every install.sh run, so
# they follow a moved data folder); without a systemd user manager or with
# CORE_UPDATE_INSTALL=false they are removed instead.
app_update_enable() {
  local units dir
  if ! autostart_supported; then
    if ! is_process_mode; then
      log_info "Updating from the web app needs systemd (not on macOS): run ./update.sh."
      return 0
    fi
    if ! app_update_wanted; then
      app_update_disable quiet
      log_info "Updates from the web app are off (CORE_UPDATE_INSTALL=false): run ./update.sh."
      return 0
    fi
    # core starts the runner itself; it only needs to know the runner is there
    mkdir -p "$(app_update_dir)"
    "$ROOT_DIR/lib/run-update.sh" --report || true
    log_ok "Admins can install updates from the web app"
    return 0
  fi
  if ! app_update_wanted; then
    app_update_disable quiet
    log_info "Updates from the web app are off (CORE_UPDATE_INSTALL=false): run ./update.sh."
    return 0
  fi
  dir="$(app_update_dir)"
  # a systemd unit path: no spaces or specials (they would need escaping)
  if [[ ! "$dir" =~ ^/[A-Za-z0-9._/@+-]+$ ]]; then
    log_warn "Updating from the web app needs a plain data folder path (no spaces): $dir. Use ./update.sh."
    return 0
  fi
  mkdir -p "$dir"
  units="$(app_update_unit_dir)"
  mkdir -p "$units"
  cat >"$units/$APP_UPDATE_PATH_UNIT" <<UNIT
# Written by Outpost's install.sh ($ROOT_DIR): an admin's "Install update"
# in the web app. Off: CORE_UPDATE_INSTALL=false in .env, then ./install.sh.
[Unit]
Description=outpost: watch for an update asked for in the web app

[Path]
PathChanged=$dir/request
Unit=$APP_UPDATE_SERVICE

[Install]
WantedBy=default.target
UNIT
  cat >"$units/$APP_UPDATE_SERVICE" <<UNIT
# Written by Outpost's install.sh ($ROOT_DIR); started by $APP_UPDATE_PATH_UNIT.
[Unit]
Description=outpost: install the newest release (asked for in the web app)

[Service]
Type=oneshot
ExecStart=$ROOT_DIR/lib/run-update.sh
TimeoutStartSec=3h
# what ./update.sh starts must outlive this run: the containers (conmon)
# and core; only the runner itself is stopped with the unit
KillMode=process
UNIT
  systemctl --user daemon-reload
  if systemctl --user enable --now "$APP_UPDATE_PATH_UNIT" >/dev/null 2>&1; then
    "$ROOT_DIR/lib/run-update.sh" --report || true
    log_ok "Admins can install updates from the web app"
  else
    log_warn "Could not enable $APP_UPDATE_PATH_UNIT: updates only with ./update.sh."
  fi
}

# app_update_disable [quiet] - stop and remove the units, and tell core
# (run.json gone); the last run's log stays.
app_update_disable() {
  local units dir
  units="$(app_update_unit_dir)"
  if autostart_supported && [[ -f "$units/$APP_UPDATE_PATH_UNIT" || -f "$units/$APP_UPDATE_SERVICE" ]]; then
    systemctl --user disable --now "$APP_UPDATE_PATH_UNIT" >/dev/null 2>&1 || true
    rm -f "$units/$APP_UPDATE_PATH_UNIT" "$units/$APP_UPDATE_SERVICE"
    systemctl --user daemon-reload 2>/dev/null || true
  fi
  dir="$(app_update_dir)"
  rm -f "$dir/run.json" "$dir/request"
  [[ "${1:-}" == quiet ]] || log_ok "Updates from the web app are off."
}
