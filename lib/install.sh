#!/usr/bin/env bash
# lib/install.sh - the steps of install.sh. Each step asks through lib/ui.sh
# and writes .env with set_env.

# ------------------------------------------------------------- validators --

valid_port() {
  if [[ ! "$1" =~ ^[0-9]+$ ]] || (( $1 < 1 || $1 > 65535 )); then
    echo "Enter a port between 1 and 65535."
    return 1
  fi
}

# ----------------------------------------------------------- root tasks --
# What needs root (host helpers, a group, lingering) is collected while
# install.sh asks its questions and done in one go at the end of step 4,
# after one confirmation and at most one sudo password (sudo_begin keeps it
# for the rest of the run). Each task is a function without arguments (what
# it needs it reads then: .env, or a global set when it was queued), with a
# label for the list and the command to do it later. With --yes only what was
# asked for explicitly is queued (--ssh), and run without asking.

ROOT_TASKS=()
ROOT_TASK_LABELS=()
ROOT_TASK_LATER=()

# root_task FUNCTION LABEL LATER - queue FUNCTION (once).
root_task() {
  root_task_queued "$1" && return 0
  ROOT_TASKS+=("$1")
  ROOT_TASK_LABELS+=("$2")
  ROOT_TASK_LATER+=("$3")
}

# root_task_queued FUNCTION - whether FUNCTION is queued.
root_task_queued() {
  local f
  for f in ${ROOT_TASKS[@]+"${ROOT_TASKS[@]}"}; do
    [[ "$f" == "$1" ]] && return 0
  done
  return 1
}

# root_tasks_later - how to do each queued task by hand.
root_tasks_later() {
  local i
  for ((i = 0; i < ${#ROOT_TASKS[@]}; i++)); do
    log_warn "Later: ${ROOT_TASK_LATER[$i]}"
  done
}

# install_root_tasks - show what needs root, confirm once, run it all.
install_root_tasks() {
  local i question="Set these up now?"
  [[ ${#ROOT_TASKS[@]} -gt 0 ]] || return 0
  if [[ "${UI_ASSUME_YES:-}" != true ]]; then
    printf '\n' >&2
    ui_note "These need administrator rights (sudo):"
    for ((i = 0; i < ${#ROOT_TASKS[@]}; i++)); do
      ui_note "  $UI_DOT ${ROOT_TASK_LABELS[$i]}"
    done
    sudo_ready || question="Set these up now? (asks for your sudo password once)"
    if ! ui_confirm "$question" y; then
      root_tasks_later
      return 0
    fi
  fi
  if ! sudo_begin; then
    log_warn "sudo is missing or was refused: nothing of the above was set up."
    root_tasks_later
    return 0
  fi
  for ((i = 0; i < ${#ROOT_TASKS[@]}; i++)); do
    if ! "${ROOT_TASKS[$i]}"; then
      log_warn "${ROOT_TASK_LABELS[$i]}: did not work (above). Later: ${ROOT_TASK_LATER[$i]}"
    fi
  done
}

# vcio_join_group - the account into the firmware device's group (queued by
# install_host_check); applies from the next login, i.e. after a restart.
VCIO_GROUP=""
vcio_join_group() {
  sudo usermod -aG "$VCIO_GROUP" "$USER" || return 1
  log_ok "$USER is in the group $VCIO_GROUP: voltage and throttle readings after the next restart"
}

# install_linger - lingering (ensure_linger) without sudo when the system
# allows it, else queued.
install_linger() {
  if is_macos; then
    ensure_linger
    return 0
  fi
  has_cmd loginctl || return 0
  [[ "$(loginctl show-user "$USER" -p Linger --value 2>/dev/null)" == yes ]] && return 0
  loginctl enable-linger "$USER" 2>/dev/null && { log_ok "Enabled lingering for $USER"; return 0; }
  root_task ensure_linger "Start at boot: let $USER's services run without a login (lingering)" \
    "sudo loginctl enable-linger $USER"
}

# ------------------------------------------------------------- preflight --

# install_preflight FRESH - on a first install, what would make it fail
# after all the questions: too little space, a 32-bit system, no way to
# get the images.
install_preflight() {
  local fresh="${1:-false}" where kb code
  [[ "$fresh" == true ]] || return 0
  if ! is_macos && ! runtime_arch >/dev/null; then
    log_error "Outpost needs a 64-bit system (this is $(uname -m)). On a Raspberry Pi: Raspberry Pi OS (64-bit)."
    exit 1
  fi
  where="$ROOT_DIR"
  if ! is_process_mode && ! is_macos; then
    where="$(podman info --format '{{.Store.GraphRoot}}' 2>/dev/null || true)"
    [[ -d "$where" ]] || where="$HOME"
  fi
  kb="$(df -Pk "$where" 2>/dev/null | awk 'NR == 2 { print $4 }')"
  if [[ "$kb" =~ ^[0-9]+$ ]] && (( kb < 2 * 1024 * 1024 )); then
    log_warn "Only $(( kb / 1024 )) MB free at $where: Outpost needs about 2 GB to install."
    ui_confirm "Install anyway?" n || exit 1
  fi
  # the images come from ghcr.io (or an install package); process mode
  # checks its own downloads
  is_process_mode && return 0
  [[ -n "$(package_value OUTPOST_TAG)" ]] && return 0
  has_cmd curl || return 0
  code="$(curl -sS -m 8 -o /dev/null -w '%{http_code}' https://ghcr.io/v2/ 2>/dev/null || true)"
  if [[ -z "$code" || "$code" == 000 ]]; then
    log_warn "ghcr.io can't be reached: Outpost's images can't be downloaded."
    ui_note "Connect this machine to the internet, or use an install package made on another outpost (Backup screen)."
    ui_confirm "Go on anyway (the images are then built here, which also needs the internet)?" n || exit 1
  fi
}

# ------------------------------------------------------------ host check --

# install_host_check - Raspberry Pi firmware device, Podman's state DB and
# API socket, written to .env (detected on every run).
# install_choose_runtime - containers (Podman, the default) or processes
# (lib/runtime.sh) into RUNTIME_CHOICE: --processes/--containers, else the
# current choice, else an install package's, else containers; on a first
# run without Podman it asks.
install_choose_runtime() {
  if [[ -z "$RUNTIME_CHOICE" ]]; then
    if [[ -f "$ENV_FILE" ]]; then
      RUNTIME_CHOICE="$(runtime_mode)"
    elif [[ "$(package_value RUNTIME)" == processes ]]; then
      # an install package made for running without containers
      RUNTIME_CHOICE=processes
    elif has_cmd podman || [[ "$UI_ASSUME_YES" == true ]]; then
      RUNTIME_CHOICE=containers
    else
      ui_select "Podman is not installed. How should Outpost run?" containers \
        "containers|Install Podman (recommended)|each part isolated, ready-made images" \
        "processes|Without containers|core as a plain program with its own Node.js; builds on this machine"
      RUNTIME_CHOICE="$UI_REPLY"
    fi
  fi
  if [[ -f "$ENV_FILE" && "$RUNTIME_CHOICE" != "$(runtime_mode)" ]]; then
    ui_note "Switching to $RUNTIME_CHOICE: the data stays; ./start.sh replaces what runs now."
  fi
}

install_host_check() {
  local vcio="" dev group graph_root sock

  # Firmware mailbox vcgencmd needs for voltages and throttle flags; current
  # kernels expose /dev/vcio_gencmd (group video), older ones only /dev/vcio.
  for dev in /dev/vcio_gencmd /dev/vcio; do
    if [[ -c "$dev" ]]; then
      vcio="$dev"
      break
    fi
  done
  if [[ -n "$vcio" ]]; then
    set_env VCIO_DEVICE "$vcio"
    log_ok "Raspberry Pi firmware interface ($vcio)"
    if [[ ! -r "$vcio" || ! -w "$vcio" ]]; then
      group="$(file_group "$vcio")"
      if [[ "${UI_ASSUME_YES:-}" != true && -n "$group" && "$group" != root ]]; then
        VCIO_GROUP="$group"
        root_task vcio_join_group "Voltage and throttle readings: add $USER to the group $group" \
          "sudo usermod -aG $group $USER (then restart the Pi)"
      else
        log_warn "$USER cannot access $vcio, so voltage/throttle readings will be missing."
        log_warn "Fix with: sudo usermod -aG $group $USER  (then log out and back in, and re-run ./install.sh)"
      fi
    fi
  else
    set_env VCIO_DEVICE /dev/null
    if is_pi; then
      log_warn "No /dev/vcio* device: voltage and throttle readings will be unavailable."
    else
      log_info "Not a Raspberry Pi: no voltage and throttle readings."
    fi
  fi

  # without containers there is no Podman to find
  is_process_mode && return 0

  # Podman's state DB (containers card, read-only) and its API socket (core
  # starts and stops the modules through it). On macOS both are paths in the
  # Podman machine, which is where core runs.
  graph_root="$(podman info --format '{{.Store.GraphRoot}}' 2>/dev/null || true)"
  set_env PODMAN_GRAPH_ROOT "$graph_root"
  if ! is_macos && [[ -n "$graph_root" && ! -f "$graph_root/db.sql" ]]; then
    log_warn "No $graph_root/db.sql (Podman older than 4.8 or the boltdb backend?): the containers card will be empty."
  fi
  if is_macos; then
    log_ok "Podman API socket (in the Podman machine)"
  elif has_cmd systemctl && systemctl --user enable --now podman.socket >/dev/null 2>&1; then
    log_ok "podman.socket enabled (module start/stop)"
  else
    log_warn "Could not enable podman.socket; modules can't be started from the dashboard until it runs (systemctl --user enable --now podman.socket)."
  fi
  sock="$(podman info --format '{{.Host.RemoteSocket.Path}}' 2>/dev/null || true)"
  set_env PODMAN_SOCKET "${sock#unix://}"
}

# ------------------------------------------------------------------- ssh --

# install_ssh FRESH - SSH (lib/ssh.sh): to log in to this machine from
# another computer, switched by admins in the web app and the TUI through a
# root helper (host/ssh). --ssh switches it on without asking; otherwise
# asked on a first run (FRESH=true) and with --advanced, never unattended
# (--yes; with OUTPOST_HOST_HELPERS=external whoever runs install.sh
# installs the helper). What needs root is
# queued (root_task), done at the end of step 4.
install_ssh() {
  local fresh="${1:-false}"
  ssh_supported || return 0
  if [[ "${INSTALL_SSH:-}" == true ]]; then
    ssh_enabled && ssh_helper_installed && { log_ok "SSH is on ($(ssh_hint))"; return 0; }
    root_task ssh_enable "SSH: turn it on, now and at boot" "./manage.sh ssh on"
    return 0
  fi
  if ssh_helper_installed; then
    if ! cmp -s "$ROOT_DIR/host/ssh/outpost-ssh.sh" "$SSH_HELPER_BIN"; then
      if [[ "${OUTPOST_HOST_HELPERS:-}" == external ]]; then
        :
      elif [[ "${UI_ASSUME_YES:-}" != true ]]; then
        root_task ssh_setup "SSH: update the switch to this version" "./manage.sh ssh setup"
      else
        log_warn "SSH: the switch is from an older version; update it with ./manage.sh ssh setup."
      fi
    fi
    if ssh_enabled; then log_ok "SSH is on ($(ssh_hint))"; else log_ok "SSH is off; admins can switch it on the Config screen"; fi
    return 0
  fi
  if [[ "${UI_ASSUME_YES:-}" == true || "${OUTPOST_HOST_HELPERS:-}" == external ]] \
    || [[ "$fresh" != true && "${INSTALL_ADVANCED:-}" != true ]]; then
    return 0
  fi
  if ssh_enabled; then
    # on already (likely how this install is run): only the switch for the app
    log_ok "SSH is on ($(ssh_hint))"
    root_task ssh_setup "SSH: let admins switch it in the web app and the TUI" "./manage.sh ssh setup"
    return 0
  fi
  ui_select "SSH: log in to this machine from another computer? (Enter: off for now)" switch \
    "switch|Off for now|admins can turn it on in the web app or the TUI" \
    "on|On now|and admins can switch it in the web app or the TUI" \
    "none|Off|not switchable in the app either; ./manage.sh ssh on later"
  case "$UI_REPLY" in
    on) root_task ssh_enable "SSH: turn it on, now and at boot" "./manage.sh ssh on" ;;
    switch) root_task ssh_setup "SSH: let admins switch it in the web app and the TUI" "./manage.sh ssh setup" ;;
    *) ui_note "SSH stays off; ./manage.sh ssh on turns it on later." ;;
  esac
}

# ---------------------------------------------------------------- basics --

# install_basics - port and who can reach it (install.sh --advanced;
# otherwise the defaults: 8080, every device). Who may log in is set in the
# web app (the first visit creates the admin account).
install_basics() {
  local port bind
  port="$(get_env PORT)"; port="${port:-8080}"
  bind="$(get_env BIND_ADDRESS)"; bind="${bind:-0.0.0.0}"
  ui_input "Port for the web app" "$port" valid_port
  set_env PORT "$UI_REPLY"
  ui_select "Who can open it?" "$bind" \
    "0.0.0.0|Every device on the network|LAN, Wi-Fi hotspot (0.0.0.0)" \
    "127.0.0.1|Only this machine|127.0.0.1"
  set_env BIND_ADDRESS "$UI_REPLY"
}

# ------------------------------------------------------------- assistant --

# ollama_version URL - the version of the Ollama answering at URL, empty if none.
ollama_version() {
  local out
  has_cmd curl || return 0
  out="$(curl -fsS -m 3 "${1%/}/api/version" 2>/dev/null)" || return 0
  sed -n 's/.*"version" *: *"\([^"]*\)".*/\1/p' <<<"$out"
}

# install_assistant - the Assistant screen talks to an Ollama Outpost does not
# install: the host's (ASSISTANT_OLLAMA_URL). Offered when one answers here;
# unattended (--yes, update.sh) the current choice stays. Core runs with host
# networking, so the URL is the same for it as for this script (not on macOS,
# where core runs in the Podman machine: there the Mac is
# host.containers.internal, and Ollama must listen beyond localhost).
install_assistant() {
  local current url version models
  current="$(get_env ASSISTANT_OLLAMA_URL)"
  url="${current:-http://127.0.0.1:11434}"
  version="$(ollama_version "$url")"

  if [[ "${INSTALL_ADVANCED:-}" == true ]]; then
    ui_input "Assistant: Ollama to use (URL, empty = no Assistant)" "${current:-${version:+$url}}"
    url="$UI_REPLY"
    if [[ -n "$url" ]] && [[ -z "$(ollama_version "$url")" ]]; then
      log_warn "Assistant: no Ollama answers at $url right now; set anyway (the screen says so until it does)."
    fi
    set_env ASSISTANT_OLLAMA_URL "$url"
    return 0
  fi

  if [[ -z "$version" ]]; then
    if [[ -n "$current" ]]; then
      log_warn "Assistant: Ollama at $current does not answer; the Assistant shows that until it does."
    else
      ui_note "Assistant: to ask a language model on the Pi, install Ollama (curl -fsSL https://ollama.com/install.sh | sh), add a model (ollama pull qwen2.5:1.5b) and re-run ./install.sh."
    fi
    return 0
  fi
  # unattended: keep what was chosen (an update never switches it on)
  [[ "${UI_ASSUME_YES:-}" == true ]] && return 0
  models="$(curl -fsS -m 3 "${url%/}/api/tags" 2>/dev/null | grep -o '"name"' | wc -l | tr -d ' ')"
  if ui_confirm "Assistant: use the Ollama on this computer ($version, ${models:-0} model(s)) for the Assistant screen?" y; then
    if is_macos && [[ "$url" == *127.0.0.1* || "$url" == *localhost* ]]; then
      url="http://host.containers.internal:${url##*:}"
      ui_note "Assistant: core runs in the Podman machine; Ollama must listen beyond localhost (OLLAMA_HOST=0.0.0.0)."
    fi
    set_env ASSISTANT_OLLAMA_URL "$url"
  else
    set_env ASSISTANT_OLLAMA_URL ""
  fi
}

# --------------------------------------------------------------- modules --

# install_choose_modules - the modules to build and create (MODULES).
install_choose_modules() {
  local m f state desc entry old
  local -a items=()
  # modules merged into another: say where they went (the old name drops out
  # of MODULES below, installed_modules already ignores it)
  # and preselect their replacement
  local merged=" "
  old="$(get_env MODULES)"
  for entry in $(retired_modules); do
    if [[ ",$old," == *",${entry%%:*},"* ]]; then
      if [[ "${entry#*:}" == core ]]; then
        ui_note "${entry%%:*} is now built in: always there, nothing to select."
      else
        ui_note "The ${entry%%:*} module is now part of ${entry#*:}; keep ${entry#*:} selected to use it."
        merged+="${entry#*:} "
      fi
    fi
  done
  for m in $(all_modules); do
    f="$ROOT_DIR/apps/$m/module.json"
    if is_installed "$m" || [[ "$merged" == *" $m "* ]]; then state=on; else state=off; fi
    desc="$(manifest_field "$f" description)"
    items+=("$m|$(module_label "$m")|$desc|$state")
  done
  ui_note "Always included: home, System, Logs, Info, Settings, Config, Backup, Diagnostics, Users, Sync."
  ui_note "Installed modules are switched on and off in the web app."
  ui_multiselect "Which modules should be installed?" "${items[@]}"
  set_env MODULES "$UI_REPLY"
}

# -------------------------------------------------------------- features --
# The features (screens with "switchable": true: Files, Board, Supplies,
# Notes, Missions, Chat): the same switches as the Config screen, kept in
# CORE_DATA_DIR/modules.json ({"off":[...]}, the modules and features
# switched off). Asked on a first run and with --advanced, all on by
# default; never with --yes. Applied after the data folder is set.

FEATURES_CHOSEN=false
FEATURES_OFF=""

# switchable_features - the features' ids, by nav order.
switchable_features() {
  local f
  for f in "$ROOT_DIR"/apps/*/module.json; do
    [[ "$(manifest_field "$f" switchable)" == true ]] || continue
    printf '%s %s\n' "$(manifest_field "$f" num)" "$(basename "$(dirname "$f")")"
  done | sort -n | awk '{print $2}'
}

# modules_state_file - CORE_DATA_DIR/modules.json, absolute.
modules_state_file() {
  local dir
  dir="$(get_env CORE_DATA_DIR)"; dir="${dir:-./data/core}"
  [[ "$dir" == /* ]] || dir="$ROOT_DIR/${dir#./}"
  printf '%s/modules.json\n' "$dir"
}

# modules_state_off - the ids switched off now, one per line.
modules_state_off() {
  local file raw
  file="$(modules_state_file)"
  [[ -f "$file" ]] || return 0
  raw="$(tr -d '\n' <"$file")"
  [[ "$raw" == *'"off"'* ]] || return 0
  raw="$(sed -n 's/.*"off"[[:space:]]*:[[:space:]]*\[\([^]]*\)\].*/\1/p' <<<"$raw")"
  tr ',' '\n' <<<"$raw" | sed 's/[[:space:]"]//g' | sed '/^$/d'
}

# install_choose_features FRESH - which features are on.
install_choose_features() {
  local fresh="${1:-false}" m state off on=","
  local -a items=()
  [[ "${UI_ASSUME_YES:-}" != true ]] || return 0
  [[ "$fresh" == true || "${INSTALL_ADVANCED:-}" == true ]] || return 0
  off=" $(modules_state_off | tr '\n' ' ') "
  for m in $(switchable_features); do
    if [[ "$off" == *" $m "* ]]; then state=off; else state=on; fi
    items+=("$m|$(module_label "$m")|$(manifest_field "$ROOT_DIR/apps/$m/module.json" description)|$state")
  done
  [[ ${#items[@]} -gt 0 ]] || return 0
  ui_note "Features: admins switch them on and off on the Config screen later; turned off, their data is kept."
  ui_multiselect "Which features should be on?" "${items[@]}"
  on+="$UI_REPLY,"
  FEATURES_OFF=""
  for m in $(switchable_features); do
    [[ "$on" == *",$m,"* ]] || FEATURES_OFF+="$m "
  done
  FEATURES_CHOSEN=true
}

# install_apply_features - the choice into modules.json: through core's API
# while it runs (it keeps the state in memory and saves it), else into the
# file, keeping the modules switched off there.
install_apply_features() {
  local m file list="" sep="" now
  [[ "$FEATURES_CHOSEN" == true ]] || return 0
  now=" $(modules_state_off | tr '\n' ' ') "
  if core_api GET /api/auth/state >/dev/null 2>&1; then
    for m in $(switchable_features); do
      if [[ " $FEATURES_OFF " == *" $m "* ]]; then
        [[ "$now" == *" $m "* ]] || core_api POST "/api/modules/$m/stop" >/dev/null \
          || log_warn "$(module_label "$m"): could not turn it off; do it on the Config screen."
      elif [[ "$now" == *" $m "* ]]; then
        core_api POST "/api/modules/$m/start" >/dev/null \
          || log_warn "$(module_label "$m"): could not turn it on; do it on the Config screen."
      fi
    done
  else
    # the modules (not features) switched off stay off
    for m in $now; do
      [[ " $(switchable_features | tr '\n' ' ') " == *" $m "* ]] && continue
      list+="$sep\"$m\""; sep=","
    done
    for m in $FEATURES_OFF; do
      list+="$sep\"$m\""; sep=","
    done
    file="$(modules_state_file)"
    mkdir -p "$(dirname "$file")"
    printf '{"off":[%s]}' "$list" >"$file.tmp" && mv "$file.tmp" "$file"
  fi
  if [[ -n "${FEATURES_OFF// /}" ]]; then
    log_ok "Features off: $(for m in $FEATURES_OFF; do printf '%s ' "$(module_label "$m")"; done)(Config screen to turn them on)"
  else
    log_ok "Every feature is on"
  fi
}

# --------------------------------------------------------------- summary --

# install_summary - where to open it, the modules, where the data lives.
install_summary() {
  local var ip scheme=https
  load_env
  ip="$(lan_ip)"
  # from other devices HTTPS only (core's certificate) unless TLS=false
  [[ "${TLS:-true}" == false ]] && scheme=http
  printf '\n' >&2
  printf '  %-22s %s\n' "Web app" "http://localhost:${PORT}" >&2
  if [[ -n "$ip" && "${BIND_ADDRESS}" != 127.0.0.1 ]]; then
    printf '  %-22s %s\n' "" "${scheme}://${ip}:${PORT}" >&2
  fi
  printf '  %-22s %s\n' "Modules" "${MODULES:-none}" >&2
  for var in $(active_dir_vars); do
    printf '  %-22s %s\n' "$var" "${!var:-}" >&2
  done
  printf '\n' >&2
}
