#!/usr/bin/env bash
# lib/run-update.sh - installs the newest release for the web app (see
# lib/app-update.sh). Run by outpost-update.service (systemd user unit)
# when core writes "install" to CORE_DATA_DIR/update-run/request:
# removes the request, runs ./update.sh --yes (which installs the release
# and restarts core) and reports for the app:
#   run.json  {"state":"running|done|failed", versions, times, exit, error}
#   run.log   the update's output (mode 600)
#
#   lib/run-update.sh            take the request and update
#   lib/run-update.sh --report   only say it is ready (unless a run is under way)
#
# Everything is in main(), read in full before it runs: the update replaces
# this very file.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT_DIR"

# shellcheck source=lib/common.sh
source "$ROOT_DIR/lib/common.sh"
# shellcheck source=lib/app-update.sh
source "$ROOT_DIR/lib/app-update.sh"

# json_text TEXT - TEXT as a JSON string's content: no quotes, backslashes
# or control characters, at most 300 characters.
json_text() {
  printf '%s' "$1" | LC_ALL=C tr -d '\000-\037"\\' | cut -c1-300
}

# installed_version - the checkout's version (package.json as it is now).
installed_version() {
  sed -n 's/^  "version": *"\([^"]*\)".*/\1/p' "$ROOT_DIR/package.json" 2>/dev/null | head -n 1
}

# write_state STATE - run.json, written atomically.
write_state() {
  local tmp
  tmp="$(mktemp "$DIR/.run.json.XXXXXX")"
  printf '{"state":"%s","from":"%s","to":"%s","started_at":%s,"finished_at":%s,"exit":%s,"error":"%s"}\n' \
    "$1" "$(json_text "$FROM")" "$(json_text "$TO")" "${STARTED:-null}" "${FINISHED:-null}" "${EXIT:-null}" "$(json_text "$ERROR")" >"$tmp"
  chmod 644 "$tmp"
  mv -f "$tmp" "$DIR/run.json"
}

main() {
  local mode="${1:-}" request="" log
  DIR="$(app_update_dir)"
  FROM="" TO="" STARTED="" FINISHED="" EXIT="" ERROR=""
  mkdir -p "$DIR"

  if [[ "$mode" == --report ]]; then
    # a run under way keeps its state
    if [[ -f "$DIR/run.json" ]] && grep -q '"state":"running"' "$DIR/run.json"; then
      return 0
    fi
    [[ -f "$DIR/run.json" ]] || write_state ready
    return 0
  fi
  [[ -z "$mode" ]] || { echo "Usage: $0 [--report]" >&2; return 1; }

  if [[ -f "$DIR/request" && ! -L "$DIR/request" ]]; then
    request="$(head -c 16 "$DIR/request" | tr -d '[:space:]')"
  fi
  # removing it triggers the path unit once more: nothing to do then
  rm -f "$DIR/request"
  [[ "$request" == install ]] || return 0
  if ! app_update_wanted; then
    ERROR="Updates from the web app are off (CORE_UPDATE_INSTALL=false)."
    write_state failed
    return 0
  fi

  log="$DIR/run.log"
  (umask 077; : >"$log")
  FROM="$(installed_version)"
  STARTED="$(date +%s)"
  write_state running
  EXIT=0
  # plain output (no spinners or colours), nothing may prompt
  UI_PLAIN=true UI_ASSUME_YES=true "$ROOT_DIR/update.sh" --yes </dev/null >>"$log" 2>&1 || EXIT=$?
  FINISHED="$(date +%s)"
  TO="$(installed_version)"
  if [[ "$EXIT" -eq 0 ]]; then
    write_state "done"
  else
    ERROR="$(sed -n 's/^.*\[error\][^ ]* //p' "$log" | tail -n 1)"
    ERROR="${ERROR:-./update.sh stopped (exit $EXIT); see its output.}"
    write_state failed
  fi
  printf '\n[%s] update %s: %s -> %s\n' "$(date -u '+%Y-%m-%d %H:%M UTC')" \
    "$([[ "$EXIT" -eq 0 ]] && echo "done" || echo failed)" "${FROM:-?}" "${TO:-?}" >>"$log"
}

main "$@"
