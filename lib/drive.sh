#!/usr/bin/env bash
# lib/drive.sh - maps, books and shared files on a USB drive, chosen by an
# admin in the web app (the first run's storage question, Config >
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
  log_ok "Storage: admins can put maps, books and files on a USB drive (Config > Storage)"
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
    log_info "Admins can choose a USB drive on the Config screen."
  else
    log_info "Not choosable in the app (./manage.sh storage setup)."
  fi
}

# install_drive FRESH - install.sh: the helper on a first run (and with
# --advanced), queued without a question (root_task; the batch's one
# confirmation covers it), never unattended (--yes; with
# OUTPOST_HOST_HELPERS=external whoever runs install.sh installs it); updated when it is from another version. After the data folder
# is set: the helper watches CORE_DATA_DIR/storage/.
install_drive() {
  local fresh="${1:-false}"
  drive_supported || return 0
  if drive_helper_installed; then
    if ! cmp -s "$ROOT_DIR/host/storage/outpost-storage.sh" "$DRIVE_HELPER_BIN"; then
      if [[ "${OUTPOST_HOST_HELPERS:-}" == external ]]; then
        :
      elif [[ "${UI_ASSUME_YES:-}" != true ]]; then
        root_task drive_setup "Storage: update the drive helper to this version" "./manage.sh storage setup"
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
  root_task drive_setup "Storage: let admins move maps, books and files to a USB drive in the web app" \
    "./manage.sh storage setup"
}

# ------------------------------------------- an external drive at install --
# install.sh's step "Storage": on a first install (or --advanced), whether
# maps, books and shared files go on a USB drive; if so which one. The
# drive is mounted at every boot and when plugged in (host/usb-storage:
# an fstab entry by UUID and a udev rule, with sudo), and storage_configure
# puts the large folders in <mount point>/outpost (INSTALL_LARGE_DATA_DIR,
# as --large-data-dir=DIR would). Linux with systemd only.

# the file systems host/usb-storage mounts (mount_options there)
DRIVE_FILESYSTEMS=" exfat vfat ntfs ext2 ext3 ext4 xfs btrfs "

# drive_field LINE KEY - a value of an `lsblk -P` line
drive_field() {
  local re="(^| )$2=\"([^\"]*)\""
  [[ "$1" =~ $re ]] && printf '%s' "${BASH_REMATCH[2]}"
  return 0
}

# drive_list - the USB drives with a file system, one per line as
# DEVICE|UUID|FSTYPE|LABEL|SIZE|MOUNTPOINT; never the disk the system runs
# from (a Pi started from a USB SSD).
drive_list() {
  local out line name type fs disk uuid label root_src root_disk usb=" "
  out="$(lsblk -P -p -o NAME,TYPE,FSTYPE,LABEL,UUID,SIZE,TRAN,PKNAME,MOUNTPOINT 2>/dev/null || true)"
  [[ -n "$out" ]] || return 0
  root_src="$(findmnt -no SOURCE / 2>/dev/null || true)"
  root_disk=""
  [[ -b "$root_src" ]] && root_disk="$(lsblk -npo PKNAME "$root_src" 2>/dev/null | head -n 1)"
  while IFS= read -r line; do
    if [[ "$(drive_field "$line" TYPE)" == disk && "$(drive_field "$line" TRAN)" == usb ]]; then
      usb+="$(drive_field "$line" NAME) "
    fi
  done <<<"$out"
  while IFS= read -r line; do
    name="$(drive_field "$line" NAME)"
    type="$(drive_field "$line" TYPE)"
    fs="$(drive_field "$line" FSTYPE)"
    case "$type" in part|disk) ;; *) continue ;; esac
    [[ -n "$fs" && "$fs" != swap ]] || continue
    disk="$name"
    [[ "$type" == part ]] && disk="$(drive_field "$line" PKNAME)"
    [[ "$usb" == *" $disk "* ]] || continue
    [[ "$name" == "$root_src" || ( -n "$root_disk" && "$disk" == "$root_disk" ) ]] && continue
    uuid="$(drive_field "$line" UUID)"
    [[ "$uuid" =~ ^[A-Za-z0-9-]+$ ]] || continue
    # lsblk writes special characters as \xNN; | would split the line
    label="$(drive_field "$line" LABEL | sed 's/\\x20/ /g' | tr -d '|\\')"
    printf '%s|%s|%s|%s|%s|%s\n' "$name" "$uuid" "$fs" "$label" \
      "$(drive_field "$line" SIZE)" "$(drive_field "$line" MOUNTPOINT | sed 's/\\x20/ /g')"
  done <<<"$out"
  return 0
}

# install_usable_drives - the choices of DRIVES (read by
# install_choose_drive) into ITEMS; says why a drive can't be used.
install_usable_drives() {
  local line dev uuid fs label size mp
  items=()
  for line in ${drives[@]+"${drives[@]}"}; do
    IFS='|' read -r dev uuid fs label size mp <<<"$line"
    if [[ "$DRIVE_FILESYSTEMS" != *" $fs "* ]]; then
      ui_note "$dev (${label:-unnamed}, $fs) can't be used: format it as exFAT or ext4 first."
      continue
    fi
    items+=("$uuid|${label:-Unnamed drive} ($size, $fs)|$dev${mp:+, now at $mp}")
  done
}

# install_choose_drive FRESH - ask, choose, mount; sets INSTALL_LARGE_DATA_DIR.
# Not asked with --yes, --large-data-dir, with OUTPOST_HOST_HELPERS=external
# (host/storage's run: its admins chose in the web app) or when the data is
# on a drive already.
install_choose_drive() {
  local fresh="${1:-false}" line dev uuid fs label size mp out chosen=""
  local -a drives=() items=()
  drive_supported && has_cmd sudo && has_cmd findmnt || return 0
  [[ -z "${INSTALL_LARGE_DATA_DIR:-}" ]] || return 0
  [[ "${UI_ASSUME_YES:-}" != true && "${OUTPOST_HOST_HELPERS:-}" != external ]] || return 0
  [[ -z "$(get_env OUTPOST_LARGE_DATA_DIR)" ]] || return 0
  [[ "$fresh" == true || "${INSTALL_ADVANCED:-}" == true ]] || return 0

  # asked only when there is a drive to choose: a first install without one
  # goes on (an admin can move the data later, Config > Storage)
  read_lines drives drive_list
  install_usable_drives
  if [[ ${#items[@]} -eq 0 ]]; then
    ui_note "No USB drive plugged in: maps, books and files go into the data folder (an admin can move them to a drive later: Config > Storage)."
    return 0
  fi
  while true; do
    items+=("none|No, keep them in the data folder|everything on this machine's own disk" \
      "rescan|Look again|after plugging in another drive")
    ui_note "Maps and books can take hundreds of GB: on a USB drive (an SSD is best) they spare the SD card. Accounts and settings stay in the data folder."
    ui_select "Keep maps, books and shared files on a USB drive? (Enter: no)" none "${items[@]}"
    case "$UI_REPLY" in
      none) return 0 ;;
      rescan)
        read_lines drives drive_list
        install_usable_drives
        continue
        ;;
    esac
    chosen="$UI_REPLY"
    break
  done
  for line in ${drives[@]+"${drives[@]}"}; do
    IFS='|' read -r dev uuid fs label size mp <<<"$line"
    [[ "$uuid" == "$chosen" ]] && break
  done
  [[ "$uuid" == "$chosen" ]] || return 0

  if ! sudo_begin "Mounting ${label:-the drive} needs your sudo password (asked once for the whole install)."; then
    log_warn "No sudo: everything stays in the data folder (an admin can move it later: Config > Storage)."
    return 0
  fi
  log_info "Mounting ${label:-the drive} at every boot and when plugged in ..."
  if ! out="$(sudo "$ROOT_DIR/host/usb-storage/install-usb-storage.sh" --device "$dev" --user "$(id -un)" --yes </dev/null 2>&1)"; then
    printf '%s\n' "$out" >>"$UI_LOG"
    log_error "Could not mount the drive: $(printf '%s\n' "$out" | sed -n 's/^ERROR: //p' | tail -n 1)"
    ui_confirm "Continue with everything in the data folder?" y || exit 1
    return 0
  fi
  printf '%s\n' "$out" >>"$UI_LOG"
  mp="$(findmnt -rno TARGET "$dev" 2>/dev/null | head -n 1)"
  if [[ -z "$mp" || ! -d "$mp/outpost" || ! -w "$mp/outpost" ]]; then
    log_error "The drive is not mounted where expected (${mp:-nowhere}); see install.log."
    ui_confirm "Continue with everything in the data folder?" y || exit 1
    return 0
  fi
  log_ok "${label:-The drive} is mounted at $mp, at every boot and when plugged in (sudo host/usb-storage/uninstall-usb-storage.sh undoes it)"
  export INSTALL_LARGE_DATA_DIR="$mp/outpost"
}
