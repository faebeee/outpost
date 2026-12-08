#!/usr/bin/env bash
# lib/ssh.sh - log in to this machine from another computer (OpenSSH's
# server). The switch is a root host helper (host/ssh: outpost-ssh.sh and
# a path unit), so admins can also turn SSH on and off in the web app and
# the TUI (core writes CORE_DATA_DIR/ssh/ssh.request). install.sh offers it
# on a first run (and with --advanced; --ssh switches it on without
# asking); ./manage.sh ssh setup|on|off|status later. Every step asks for
# the sudo password. Off disables the service; the package stays (it may
# have been there before Outpost). Linux with systemd only: on macOS it is
# Remote Login in System Settings. uninstall.sh leaves SSH and the helper
# alone (sudo host/ssh/uninstall-ssh.sh removes the helper).

SSH_HELPER_BIN=/usr/local/bin/outpost-ssh.sh

ssh_supported() {
  ! is_macos && has_cmd systemctl
}

# ssh_helper_installed - the switch the app uses is there.
ssh_helper_installed() {
  [[ -x "$SSH_HELPER_BIN" && -f /etc/outpost-ssh.env ]]
}

# ssh_unit - the server's systemd unit: ssh.service (Debian, Raspberry Pi
# OS, Ubuntu) or sshd.service (Fedora); empty while not installed.
ssh_unit() {
  local u out
  for u in ssh.service sshd.service; do
    out="$(systemctl list-unit-files "$u" 2>/dev/null || true)"
    if grep -q "^$u" <<<"$out"; then
      printf '%s\n' "$u"
      return 0
    fi
  done
}

# ssh_enabled - whether the server runs (the service, or Ubuntu's socket).
ssh_enabled() {
  local unit
  ssh_supported || return 1
  unit="$(ssh_unit)"
  [[ -n "$unit" ]] || return 1
  systemctl is-active --quiet "$unit" 2>/dev/null || systemctl is-active --quiet ssh.socket 2>/dev/null
}

# ssh_hint - how to log in from another computer.
ssh_hint() {
  local ip
  ip="$(lan_ip)"
  printf 'ssh %s@%s\n' "$USER" "${ip:-<this machine>}"
}

ssh_unsupported_note() {
  if is_macos; then
    log_info "On a Mac, SSH is Remote Login: System Settings > General > Sharing."
  else
    log_warn "SSH: this needs systemd; switch your SSH server by hand."
  fi
}

# ssh_setup - install (or update) the helper and, if missing, the OpenSSH
# server; SSH stays as it is. Admins can switch it in the app afterwards.
ssh_setup() {
  local out
  ssh_supported || { ssh_unsupported_note; return 0; }
  log_info "SSH: setting up the switch (asks for your sudo password) ..."
  if ! out="$(sudo "$ROOT_DIR/host/ssh/install-ssh.sh" 2>&1)"; then
    printf '%s\n' "$out" >&2
    log_error "SSH: could not set up the switch."
    return 1
  fi
  if [[ -z "$(ssh_unit)" ]]; then
    log_warn "SSH: the OpenSSH server is missing and could not be installed (no internet?)."
    return 1
  fi
  log_ok "SSH switch set up: admins can turn SSH on and off on the System screen"
}

# ssh_enable - set up the switch and turn SSH on, now and at boot.
ssh_enable() {
  ssh_supported || { ssh_unsupported_note; return 0; }
  local out
  ssh_setup || return 1
  if ! out="$(sudo "$SSH_HELPER_BIN" on 2>&1)"; then
    printf '%s\n' "$out" >&2
    log_error "SSH: could not switch it on."
    return 1
  fi
  log_ok "SSH is on: $(ssh_hint)"
  log_info "Anyone on the network who knows an account's password can log in: use a strong one."
}

# ssh_disable - stop the server and keep it off at boot (the package stays).
ssh_disable() {
  local unit
  ssh_supported || { ssh_unsupported_note; return 0; }
  unit="$(ssh_unit)"
  if [[ -z "$unit" ]]; then
    log_info "SSH is not installed."
    return 0
  fi
  if [[ -n "${SSH_CONNECTION:-}" ]]; then
    log_warn "You are logged in over SSH: this session stays, but you can't log in again until SSH is back on."
    ui_confirm "Switch SSH off?" n || return 0
  fi
  if ssh_helper_installed; then
    sudo "$SSH_HELPER_BIN" off >/dev/null || { log_error "SSH: could not switch it off (journalctl -t outpost-ssh)."; return 1; }
  else
    # Ubuntu starts it from a socket; switch that off too where it exists
    sudo systemctl disable --now ssh.socket >/dev/null 2>&1 || true
    sudo systemctl disable --now "$unit" >/dev/null 2>&1 || { log_error "SSH: could not stop $unit."; return 1; }
  fi
  log_ok "SSH is off (./manage.sh ssh on to switch it back on)"
}

# ssh_status - on (with how to log in) or off, and whether admins can
# switch it in the app.
ssh_status() {
  if ! ssh_supported; then
    log_info "SSH: not managed here (macOS: Remote Login in System Settings)."
    return 0
  fi
  if ssh_enabled; then log_ok "SSH is on: $(ssh_hint)"; else log_info "SSH is off (./manage.sh ssh on)"; fi
  if ssh_helper_installed; then
    log_info "Admins can switch it on the System screen and in the TUI."
  else
    log_info "Not switchable in the app (./manage.sh ssh setup)."
  fi
}
