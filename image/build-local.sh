#!/usr/bin/env bash
# image/build-local.sh - build the Outpost OS image on this computer, from
# this checkout as it is now (uncommitted changes included), to try a change
# on a Pi without pushing it and waiting for CI (image/README.md).
#
#   image/build-local.sh [--committed] [--xz] [build-image.sh options]
#     --committed   only the current commit (HEAD), without local changes
#     --xz          compress the image (.img.xz, as CI makes it); default:
#                   a plain .img, faster, Raspberry Pi Imager takes it too
#     --out DIR, --extra-mb MB, --keep-work, ...: passed to build-image.sh
#
# Local changes (also new files git doesn't ignore) go onto the image as a
# snapshot commit on top of HEAD, made with a temporary index: your branch,
# index and files stay as they are. It is kept under refs/outpost-image/local
# (replaced at the next build) so git doesn't clean it away.
#
# Linux: runs build-image.sh with sudo (an arm64 machine or QEMU's aarch64
# emulation, see build-image.sh). macOS: runs it in a privileged Debian
# container in the Podman machine, which must be rootful (loop devices):
#   podman machine stop && podman machine set --rootful && podman machine start
# On Apple silicon that is native arm64 (about 15 minutes, plus the first
# download of the base image into image/.cache/).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

# shellcheck source=lib/common.sh
source "$ROOT_DIR/lib/common.sh"

# the container the image is built in on macOS: build-image.sh's tools
BUILDER_IMAGE="localhost/outpost-image-builder:1"
BUILDER_BASE="docker.io/library/debian:trixie"
SNAPSHOT_REF="refs/outpost-image/local"

COMMITTED=false
COMPRESS=false
OUT_DIR="$SCRIPT_DIR/out"
PASS=()
usage() { sed -n '2,23p' "$0" | sed 's/^# \{0,1\}//'; }
while [[ $# -gt 0 ]]; do
  case "$1" in
    --committed) COMMITTED=true; shift ;;
    --xz) COMPRESS=true; shift ;;
    --out) [[ $# -ge 2 ]] || { usage >&2; exit 1; }; OUT_DIR="$2"; shift 2 ;;
    --ref|--work|--no-compress)
      log_error "$1 is set by build-local.sh (see --help); call image/build-image.sh for it."
      exit 1 ;;
    -h|--help) usage; exit 0 ;;
    *) PASS+=("$1"); shift ;;
  esac
done
mkdir -p "$OUT_DIR"
OUT_DIR="$(cd "$OUT_DIR" && pwd)"

has_cmd git || { log_error "git is missing."; exit 1; }

# snapshot - a commit of the working tree (tracked and untracked files, what
# .gitignore leaves out excepted) on top of HEAD; prints its id. Uses a copy
# of the index, so nothing of the checkout changes.
snapshot() {
  local index tree commit
  index="$(mktemp "${TMPDIR:-/tmp}/outpost-image-index.XXXXXX")"
  cp "$(git -C "$ROOT_DIR" rev-parse --path-format=absolute --git-path index)" "$index"
  GIT_INDEX_FILE="$index" git -C "$ROOT_DIR" add --all
  tree="$(GIT_INDEX_FILE="$index" git -C "$ROOT_DIR" write-tree)"
  rm -f "$index"
  # an identity only if git has none configured (commit-tree needs one)
  [[ -n "$(git -C "$ROOT_DIR" config user.name || true)" ]] || export GIT_AUTHOR_NAME="Outpost image build" GIT_COMMITTER_NAME="Outpost image build"
  [[ -n "$(git -C "$ROOT_DIR" config user.email || true)" ]] || export GIT_AUTHOR_EMAIL="image-build@localhost" GIT_COMMITTER_EMAIL="image-build@localhost"
  commit="$(git -C "$ROOT_DIR" commit-tree "$tree" -p HEAD -m "Local image build (uncommitted changes)")"
  git -C "$ROOT_DIR" update-ref "$SNAPSHOT_REF" "$commit"
  printf '%s\n' "$commit"
}

REF="$(git -C "$ROOT_DIR" rev-parse --verify HEAD)"
changes="$(git -C "$ROOT_DIR" status --porcelain || true)"
if [[ "$COMMITTED" == true ]]; then
  [[ -z "$changes" ]] || log_warn "Leaving out the local changes (--committed): the image gets ${REF:0:7}."
elif [[ -n "$changes" ]]; then
  REF="$(snapshot)"
  log_info "Local changes go onto the image as snapshot ${REF:0:7} (on top of $(git -C "$ROOT_DIR" rev-parse --short HEAD), kept as $SNAPSHOT_REF)."
fi

ARGS=(--ref "$REF")
[[ "$COMPRESS" == true ]] || ARGS+=(--no-compress)
ARGS+=(${PASS[@]+"${PASS[@]}"})

if is_macos; then
  has_cmd podman || { log_error "Podman is missing: brew install podman"; exit 1; }
  ensure_podman_machine
  if [[ "$(podman machine inspect --format '{{.Rootful}}' 2>/dev/null | head -n 1)" != true ]]; then
    log_error "The image needs loop devices, so the Podman machine must be rootful:"
    log_error "  podman machine stop && podman machine set --rootful && podman machine start"
    exit 1
  fi
  macos_shared_path "$ROOT_DIR" || { log_error "The checkout must be under /Users (shared with the Podman machine)."; exit 1; }
  macos_shared_path "$OUT_DIR" || { log_error "--out must be under /Users (shared with the Podman machine)."; exit 1; }
  if ! podman image exists "$BUILDER_IMAGE"; then
    log_info "Making the build container ($BUILDER_IMAGE, once)"
    podman build --quiet --tag "$BUILDER_IMAGE" --file - "$SCRIPT_DIR" >/dev/null <<EOF
FROM $BUILDER_BASE
RUN apt-get update -qq \\
 && apt-get install -y -qq --no-install-recommends ca-certificates curl xz-utils fdisk e2fsprogs util-linux git udev tar \\
 && rm -rf /var/lib/apt/lists/* \\
 && git config --system --add safe.directory '*'
EOF
  fi
  log_info "Building the image in the Podman machine (log below; about 15 minutes)"
  tty=()
  [[ -t 1 ]] && tty=(-t)
  # the checkout at the same path (git and the messages name it); the build
  # itself in the container (a loop device needs a local disk, not a share);
  # /dev of the VM for the loop devices and their partitions
  podman run --rm ${tty[@]+"${tty[@]}"} --privileged -v /dev:/dev \
    -v "$ROOT_DIR:$ROOT_DIR" -v "$OUT_DIR:/out" \
    "$BUILDER_IMAGE" "$ROOT_DIR/image/build-image.sh" --work /work --out /out "${ARGS[@]}"
elif [[ "$(uname -s)" == Linux ]]; then
  log_info "Building the image (sudo: loop devices, mounts, a chroot)"
  sudo "$SCRIPT_DIR/build-image.sh" --out "$OUT_DIR" "${ARGS[@]}"
  sudo chown -R "$(id -u):$(id -g)" "$OUT_DIR"
else
  log_error "Build the image on Linux or macOS."
  exit 1
fi

name="$(cat "$OUT_DIR/latest-name" 2>/dev/null || true)"
file="$OUT_DIR/$name.img"
[[ "$COMPRESS" == true ]] && file="$file.xz"
if [[ -z "$name" || ! -f "$file" ]]; then
  log_error "The build ended without an image in $OUT_DIR."
  exit 1
fi
log_ok "Image: $file"
log_info "Write it with Raspberry Pi Imager: Use custom, then this file."
