#!/usr/bin/env bash
# lib/storage.sh - prompt for and relocate the persistent data directory.

# dir_usable DIR - create DIR if needed and check it is writable; prints
# why not (ui_input validator).
dir_usable() {
  if [[ -z "$1" ]]; then
    echo "Enter a directory."
    return 1
  fi
  if ! mkdir -p "$1" 2>/dev/null; then
    echo "Cannot create '$1'. Is the drive mounted?"
    return 1
  fi
  if [[ ! -w "$1" ]]; then
    echo "'$1' is not writable. Fix permissions or mount it, or choose another."
    return 1
  fi
}

# prompt_dir PROMPT CURRENT - ask for a directory, create it and print its
# absolute path. Asks again while it cannot be created or written (e.g. the
# SSD is not mounted); fails when answering without asking (--yes).
prompt_dir() {
  local prompt_text="$1" current="$2" answer err free
  ui_input "$prompt_text" "$current" dir_usable
  answer="$UI_REPLY"
  if ! err="$(dir_usable "$answer")"; then
    log_error "$err"
    exit 1
  fi
  answer="$(cd "$answer" && pwd)"
  free="$(free_space "$answer")"
  [[ -n "$free" ]] && ui_note "$free free there"
  if is_macos && ! macos_shared_path "$answer"; then
    log_warn "The Podman machine can't see '$answer' (it shares /Users by default); containers would get an empty directory." >&2
  fi
  printf '%s\n' "$answer"
}

# resync_dir OLD NEW LABEL - when the location changed and OLD has content,
# confirm and move it to NEW (copy, then remove the source). Aborts without
# touching .env if the copy fails, so no data is lost.
resync_dir() {
  local old="$1" new="$2" label="$3"
  if [[ -z "$old" ]]; then
    return
  fi
  if [[ -d "$old" ]]; then
    old="$(cd "$old" && pwd)"
  fi
  if [[ "$old" == "$new" ]] || [[ ! -d "$old" ]] || [[ -z "$(ls -A "$old" 2>/dev/null)" ]]; then
    return
  fi

  log_warn "$label location changed: $old -> $new"
  if ! ui_confirm "Move the $label ($(du -sh "$old" 2>/dev/null | cut -f1)) from '$old' to '$new' now?" y; then
    log_warn "Skipped moving $label; it stays at '$old' until you move it yourself."
    return
  fi
  enough_space "$old" "$new" "$label" || exit 1
  storage_stop_core

  if ! ui_run "Copying $label to '$new'" copy_dir "$old" "$new"; then
    log_error "Failed to copy $label to '$new'. Both copies were kept and .env is unchanged; fix the issue and re-run ./install.sh."
    exit 1
  fi
  rm -rf "$old"
  log_ok "$label moved to '$new'"
}

# enough_space FROM TO LABEL - TO's drive has room for FROM's contents
# (with 100 MB to spare); says so and fails when not, before anything is
# copied (a full SD card would take the Pi down with it).
enough_space() {
  local need have
  need="$(du -sk "$1" 2>/dev/null | cut -f1)"
  have="$(df -Pk "$2" 2>/dev/null | awk 'NR == 2 { print $4 }')"
  [[ "$need" =~ ^[0-9]+$ && "$have" =~ ^[0-9]+$ ]] || return 0
  if (( need + 102400 > have )); then
    log_error "Not enough space for the $3 in '$2': it needs $(( need / 1024 )) MB, $(( have / 1024 )) MB are free. Nothing was moved."
    return 1
  fi
}

# storage_stop_core - stop core (once) before data moves under it: it keeps
# its files open. start.sh (the end of install.sh) starts it again.
storage_stop_core() {
  [[ "${STORAGE_CORE_STOPPED:-}" == true ]] && return 0
  STORAGE_CORE_STOPPED=true
  if is_process_mode; then
    if runtime_running; then
      log_info "Stopping Outpost while its data moves"
      runtime_stop
    fi
  elif has_cmd podman && [[ "$(podman inspect -f '{{.State.Running}}' outpost-core 2>/dev/null || true)" == true ]]; then
    log_info "Stopping Outpost while its data moves"
    podman stop outpost-core >/dev/null 2>&1 || true
  fi
  return 0
}

# copy_dir FROM TO - copy FROM's contents into TO. No perms/owner/group:
# exFAT (common on external SSDs) rejects chmod/chown.
copy_dir() {
  if has_cmd rsync; then
    rsync -a --no-perms --no-owner --no-group "$1"/ "$2"/
  else
    cp -r "$1"/. "$2"/
  fi
}

# ---------------------------------------------------------- data folders --
#
# Every module keeps its data in its own *_DIR (compose.yml mounts them,
# .env holds them). install.sh normally asks for ONE folder, OUTPOST_DATA_DIR
# (e.g. the SSD), and puts each *_DIR in it under its default name
# (MAPS_DATA_DIR -> <folder>/maps). --advanced asks for every *_DIR.

# dir_default_name VAR - the folder name from .env.example ("./data/maps" -> "maps").
dir_default_name() {
  local def
  def="$(sed -n "s/^${1}=//p" "$ENV_EXAMPLE" | head -n 1)"
  def="${def:-./data/$(printf '%s' "${1%_DIR}" | tr 'A-Z_' 'a-z-')}"
  basename "$def"
}

# abs_path PATH - PATH made absolute against the checkout (it need not exist).
abs_path() {
  case "$1" in
    /*) printf '%s\n' "${1%/}" ;;
    *) printf '%s\n' "$ROOT_DIR/${1#./}" | sed 's#/\./#/#g; s#/$##' ;;
  esac
}

# guess_data_root VARS... - for an install from before OUTPOST_DATA_DIR: the
# folder every *_DIR is in under its default name (e.g. /mnt/ssd/outpost),
# else ./data.
guess_data_root() {
  local var cur root=""
  for var in "$@"; do
    cur="$(get_env "$var")"
    [[ -z "$cur" ]] && continue
    cur="$(abs_path "$cur")"
    [[ "$(basename "$cur")" == "$(dir_default_name "$var")" ]] || { echo ./data; return; }
    if [[ -z "$root" ]]; then
      root="$(dirname "$cur")"
    elif [[ "$root" != "$(dirname "$cur")" ]]; then
      echo ./data
      return
    fi
  done
  echo "${root:-./data}"
}

# large_dir_vars - the *_DIRs that grow (maps, books, shared files:
# "largeData": true in their module.json), one per line. They live in
# OUTPOST_LARGE_DATA_DIR when that is set (a drive an admin chose in the
# web app, host/storage), else in OUTPOST_DATA_DIR like the rest.
large_dir_vars() {
  local f
  for f in "$ROOT_DIR"/apps/*/module.json; do
    if [[ "$(manifest_field "$f" largeData)" == true ]]; then manifest_list "$f" dirs; fi
  done
  return 0
}

# large_root - the folder for large_dir_vars, absolute; empty: the data
# folder. INSTALL_LARGE_DATA_DIR (install.sh --large-data-dir=DIR|none)
# sets it; otherwise the current one is kept (and asked for again, if
# there is one, unless --yes).
large_root() {
  local cur="$1" answer
  case "${INSTALL_LARGE_DATA_DIR:-}" in
    none) return 0 ;;
    "") ;;
    *)
      if ! answer="$(dir_usable "$INSTALL_LARGE_DATA_DIR")"; then
        log_error "$answer"
        exit 1
      fi
      (cd "$INSTALL_LARGE_DATA_DIR" && pwd)
      return 0
      ;;
  esac
  [[ -n "$cur" ]] || return 0
  prompt_dir "Where should maps, books and shared files go?" "$cur"
}

# drive_markers LARGE_ROOT " VARS " - a marker file in each large folder on
# the drive (LARGE_ROOT): core checks for it before it starts its modules
# (apps/core/src/platform/storage/drive.ts), so an unplugged drive (an empty
# mount point, or a folder made on the SD card since) is told apart from
# the drive. Without a drive the markers go.
DRIVE_MARKER=.outpost-drive
# drive_present LARGE_ROOT " VARS " - every large folder in LARGE_ROOT has its marker
drive_present() {
  local root="$1" var dir
  for var in $2; do
    dir="$(get_env "$var")"
    [[ -n "$dir" ]] || continue
    dir="$(abs_path "$dir")"
    [[ "$dir" == "$root"/* ]] || continue
    [[ -f "$dir/$DRIVE_MARKER" ]] || return 1
  done
  return 0
}

drive_markers() {
  local root="$1" vars="$2" var dir
  for var in $vars; do
    dir="$(get_env "$var")"
    [[ -n "$dir" && -d "$dir" ]] || continue
    dir="$(abs_path "$dir")"
    if [[ -n "$root" && "$dir" == "$root"/* ]]; then
      [[ -f "$dir/$DRIVE_MARKER" ]] || printf 'Outpost: this folder is on the storage drive (do not delete).\n' >"$dir/$DRIVE_MARKER"
    else
      rm -f "$dir/$DRIVE_MARKER"
    fi
  done
  return 0
}

# storage_configure - the data folders of everything installed: one question
# (or one per folder with INSTALL_ADVANCED=true), moving existing data.
storage_configure() {
  local old_root new_root old_large new_large var cur expected new large old_base new_base err
  local -a vars=()
  read_lines vars active_dir_vars

  if [[ "${INSTALL_ADVANCED:-}" == true ]]; then
    for var in ${vars[@]+"${vars[@]}"}; do
      cur="$(get_env "$var")"; cur="${cur:-./data/$(dir_default_name "$var")}"
      new="$(prompt_dir "Folder for $var" "$cur")"
      resync_dir "$cur" "$new" "$var"
      set_env "$var" "$new"
    done
    return 0
  fi

  old_root="$(get_env OUTPOST_DATA_DIR)"
  if [[ -z "$old_root" ]]; then
    # a first run: the default, without a question (a re-run asks, and is
    # how the data moves; a USB drive was offered in the step before)
    old_root="$(abs_path "$(guess_data_root ${vars[@]+"${vars[@]}"})")"
    if ! err="$(dir_usable "$old_root")"; then
      log_error "$err"
      exit 1
    fi
    new_root="$(cd "$old_root" && pwd)"
    log_ok "Data folder: $new_root (run ./install.sh again to move it)"
  else
    old_root="$(abs_path "$old_root")"
    ui_note "Maps and books can take hundreds of GB: an SSD is a good place, e.g. /mnt/ssd/outpost."
    new_root="$(prompt_dir "Where should Outpost keep its data?" "$old_root")"
  fi
  set_env OUTPOST_DATA_DIR "$new_root"
  old_large="$(get_env OUTPOST_LARGE_DATA_DIR)"
  [[ -n "$old_large" ]] && old_large="$(abs_path "$old_large")"
  large=" $(large_dir_vars | tr '\n' ' ') "
  # the drive must be there: neither a folder made in its place on the SD
  # card nor a move away from it that leaves its data behind
  if [[ -n "$old_large" ]] && ! drive_present "$old_large" "$large"; then
    log_error "The storage drive ($old_large) is not plugged in or not mounted. Plug it in and run this again."
    exit 1
  fi
  new_large="$(large_root "$old_large")"
  [[ "$new_large" == "$new_root" ]] && new_large=""
  [[ -n "$new_large" ]] && ui_note "Maps, books and shared files: $new_large"

  for var in ${vars[@]+"${vars[@]}"}; do
    old_base="$old_root" new_base="$new_root"
    if [[ "$large" == *" $var "* ]]; then
      old_base="${old_large:-$old_root}" new_base="${new_large:-$new_root}"
    fi
    expected="$old_base/$(dir_default_name "$var")"
    cur="$(get_env "$var")"; cur="$(abs_path "${cur:-$expected}")"
    new="$new_base/$(dir_default_name "$var")"
    if [[ "$cur" != "$expected" && "$cur" != "$(abs_path "./data/$(dir_default_name "$var")")" ]]; then
      # chosen by hand (--advanced or .env): left alone
      ui_note "$var stays at $cur (change it with ./install.sh --advanced)."
      mkdir -p "$cur" 2>/dev/null || true
      continue
    fi
    if ! mkdir -p "$new" 2>/dev/null; then
      log_error "Cannot create '$new'. Is the drive mounted?"
      exit 1
    fi
    resync_dir "$cur" "$new" "$(printf '%s' "${var%_DIR}" | tr 'A-Z_' 'a-z ')"
    set_env "$var" "$new"
    # an empty folder left at the old place (nothing to move)
    [[ "$cur" != "$new" ]] && rmdir "$cur" 2>/dev/null || true
  done
  # last: a move that failed above leaves the previous folder in .env
  set_env OUTPOST_LARGE_DATA_DIR "$new_large"
  drive_markers "$new_large" "$large"
  [[ "$old_root" != "$new_root" ]] && rmdir "$old_root" 2>/dev/null || true
  [[ -n "$old_large" && "$old_large" != "$new_large" ]] && rmdir "$old_large" 2>/dev/null || true
}
