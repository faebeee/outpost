#!/usr/bin/env bash
# image/prepare-outpost.sh - runs inside the image being built, as the
# outpost account, in its checkout (image/chroot-setup.sh): Node and every
# module's tools into .runtime/ (tools.lock, checksums checked) and the
# build (npm ci, turbo), exactly as ./install.sh --processes would at the
# first start. Every module's tools, whichever are chosen later: the device
# can't fetch one then. Then the packages only the build needs are removed
# (TypeScript, turbo, Vite, ...; about 400 MB down to 100): the first start
# finds the build current and doesn't build again, and an update runs a
# full npm ci online.
set -euo pipefail

ROOT_DIR="$PWD"
if [[ ! -f "$ROOT_DIR/lib/runtime.sh" ]]; then
  echo "Run it in the checkout." >&2
  exit 1
fi

# shellcheck source=lib/common.sh
source "$ROOT_DIR/lib/common.sh"
# shellcheck source=lib/modules.sh
source "$ROOT_DIR/lib/modules.sh"
# shellcheck source=lib/autostart.sh
source "$ROOT_DIR/lib/autostart.sh"
# shellcheck source=lib/runtime.sh
source "$ROOT_DIR/lib/runtime.sh"

runtime_supported
log_info "Node.js $(lock_get NODE_VERSION)"
runtime_install_node
log_info "pmtiles $(lock_get PMTILES_VERSION), kiwix-tools $(lock_get KIWIX_TOOLS_VERSION)"
runtime_install_all_tools
log_info "Building Outpost (npm ci, turbo)"
runtime_build
log_info "Removing the packages only the build needs (npm prune --omit=dev)"
# --no-save: the lockfile stays as committed, or the checkout would have a
# local change (a new build stamp, and update.sh refusing to run)
(
  export PATH="$RUNTIME_DIR/node/bin:$PATH"
  npm prune --omit=dev --no-save --no-audit --no-fund --loglevel=error
)
if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  log_error "Removing the build's packages changed the checkout:"
  git status --short --untracked-files=no >&2
  exit 1
fi
log_ok "node_modules: $(du -sh node_modules | awk '{print $1}')"
log_ok "Built $(cat "$RUNTIME_DIR/build.stamp")"
