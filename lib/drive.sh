#!/usr/bin/env bash
# lib/drive.sh - maps, books and shared files on a USB drive, chosen by an
# admin in the web app (the first run's storage question, Backup >
# Storage). The mount and the move are a root host helper's (host/storage:
# outpost-storage.sh and a path unit; core writes
# CORE_DATA_DIR/storage/storage.request); it runs ./install.sh
# --large-data-dir=... as this account. install.sh offers the helper on a
# first run, ./manage.sh storage setup|status later; both ask for the sudo
# password. Linux with systemd only. uninstall.sh leaves the helper and the
# drive's mount alone (sudo host/storage/uninstall-storage.sh).

DRIVE_HELPER_BIN=/usr/local/bin/outpost-storage.sh

drive_supported() {
  ! is_macos && has_cmd systemctl && has_cmd lsblk
}

# drive_helper_installed - the helper the app uses is there.
drive_helper_installed() {
  [[ -x "$DRIVE_HELPER_BIN" && -f /etc/outpost-storage.env ]]
}

# drive_setup - install (or update) the helper; no drive is touched.
drive_setup() {
  local out
  if ! drive_supported; then
    log_info "Storage: choosing a drive in the app needs Linux with systemd; use ./install.sh to move the data."
    return 0
  fi
  log_info "Storage: setting up the drive choice (asks for your sudo password) ..."
  if ! out="$(sudo "$ROOT_DIR/host/storage/install-storage.sh" --user "$(id -un)" 2>&1)"; then
    printf '%s\n' "$out" >&2
    log_error "Storage: could not set up the helper."
    return 1
  fi
  log_ok "Storage: admins can put maps, books and files on a USB drive (Backup > Storage)"
}

# drive_status - where the data that grows is, and whether admins can choose a drive.
drive_status() {
  local large
  large="$(get_env OUTPOST_LARGE_DATA_DIR)"
  if [[ -n "$large" ]]; then
    log_info "Maps, books and shared files: $large"
  else
    log_info "Maps, books and shared files: in the data folder ($(get_env OUTPOST_DATA_DIR))"
  fi
  if ! drive_supported; then
    log_info "Choosing a drive in the app: not on this system (./install.sh --large-data-dir=DIR)."
  elif drive_helper_installed; then
    log_info "Admins can choose a USB drive on the Backup screen."
  else
    log_info "Not choosable in the app (./manage.sh storage setup)."
  fi
}

# install_drive FRESH - install.sh: offer the helper on a first run (and
# with --advanced), never unattended (--yes; the OS image installs it
# itself); update it when it is from another version. After the data
# folder is set: the helper watches CORE_DATA_DIR/storage/.
install_drive() {
  local fresh="${1:-false}"
  drive_supported || return 0
  if drive_helper_installed; then
    if ! cmp -s "$ROOT_DIR/host/storage/outpost-storage.sh" "$DRIVE_HELPER_BIN"; then
      if [[ "${OUTPOST_HOST_HELPERS:-}" == external ]]; then
        :
      elif [[ "${UI_ASSUME_YES:-}" != true ]] && ui_confirm "Storage: update the drive helper to this version (asks for your sudo password)?" y; then
        drive_setup || true
      else
        log_warn "Storage: the drive helper is from an older version; update it with ./manage.sh storage setup."
      fi
    fi
    return 0
  fi
  if [[ "${UI_ASSUME_YES:-}" == true || "${OUTPOST_HOST_HELPERS:-}" == external ]] \
    || [[ "$fresh" != true && "${INSTALL_ADVANCED:-}" != true ]]; then
    return 0
  fi
  if ui_confirm "Storage: let admins put maps, books and files on a USB drive from the web app (sudo)?" y; then
    drive_setup || log_warn "Set it up later with ./manage.sh storage setup."
  else
    ui_note "Later: ./manage.sh storage setup."
  fi
}
