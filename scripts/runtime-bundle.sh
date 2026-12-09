#!/usr/bin/env bash
# scripts/runtime-bundle.sh - Outpost's ready-made build for running without
# containers (process mode, the Outpost OS image): what `npm ci` and the
# build make on a device, minus the packages only the build needs, so a
# device downloads about 11 MB instead of building for minutes.
#
#   scripts/runtime-bundle.sh OUT_DIR
#
# Writes OUT_DIR/outpost-runtime-<version>.tar.xz and its .sha256. Run on a
# clean checkout of a release tag (CI: images.yml, job runtime-bundle); it
# builds with the Node of tools.lock, like a device would. The bundle holds
# node_modules, apps/*/dist, packages/*/dist and .outpost-runtime (FORMAT,
# VERSION, COMMIT, NODE_VERSION), which lib/runtime.sh checks before using
# it (runtime_fetch_prebuilt). Only JavaScript: one bundle for every
# platform; a native module would make it refuse.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.."
ROOT_DIR="$PWD"

# shellcheck source=lib/common.sh
source "$ROOT_DIR/lib/common.sh"
# shellcheck source=lib/modules.sh
source "$ROOT_DIR/lib/modules.sh"
# shellcheck source=lib/autostart.sh
source "$ROOT_DIR/lib/autostart.sh"
# shellcheck source=lib/runtime.sh
source "$ROOT_DIR/lib/runtime.sh"

OUT_DIR="${1:-}"
if [[ -z "$OUT_DIR" ]]; then
  echo "Usage: scripts/runtime-bundle.sh OUT_DIR" >&2
  exit 1
fi
mkdir -p "$OUT_DIR"
OUT_DIR="$(cd "$OUT_DIR" && pwd)"

if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  log_error "The checkout has local changes: a bundle is made from a commit as it is."
  exit 1
fi
COMMIT="$(git rev-parse HEAD)"
VERSION="$(sed -n 's/^  "version": "\([^"]*\)".*/\1/p' package.json | head -n 1)"
[[ -n "$VERSION" ]] || { log_error "No version in package.json."; exit 1; }

runtime_supported
runtime_install_node
NODE_BIN="$RUNTIME_DIR/node/bin"
rm -rf node_modules apps/*/dist packages/*/dist
(
  export PATH="$NODE_BIN:$PATH" NODE_ENV=
  npm ci --no-audit --no-fund --loglevel=error
  npx --no-install turbo run build --filter=@outpost/core
  # --no-save: the lockfile stays as committed
  npm prune --omit=dev --no-save --no-audit --no-fund --loglevel=error
)
if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  log_error "The build changed the checkout:"
  git status --short --untracked-files=no >&2
  exit 1
fi
native="$(find node_modules -name '*.node' -type f | head -n 5)"
if [[ -n "$native" ]]; then
  log_error "node_modules has native modules: one bundle can't serve every platform."
  printf '%s\n' "$native" >&2
  exit 1
fi

cat >.outpost-runtime <<EOF
FORMAT=1
VERSION=$VERSION
COMMIT=$COMMIT
NODE_VERSION=$(lock_get NODE_VERSION)
EOF
NAME="outpost-runtime-$VERSION.tar.xz"
paths=(.outpost-runtime node_modules)
for d in apps/*/dist packages/*/dist; do
  [[ -d "$d" ]] && paths+=("$d")
done
# the same bytes for the same commit: names sorted, owner and times fixed
epoch="$(git log -1 --format=%ct)"
tar --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$epoch" \
  -cf - "${paths[@]}" | xz -T0 -9 >"$OUT_DIR/$NAME"
rm -f .outpost-runtime
(cd "$OUT_DIR" && sha256sum "$NAME" >"$NAME.sha256")
log_ok "$OUT_DIR/$NAME ($(du -h "$OUT_DIR/$NAME" | awk '{print $1}'))"
