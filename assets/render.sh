#!/usr/bin/env bash
# Renders the logos and icons the web app and the landing site serve, from
# the source logos in this folder (outpost-logo*.png, 2000-3000 px with
# transparency). The results are checked in: run this after changing a
# logo. Needs ImageMagick 7 (magick; brew install imagemagick / apt install
# imagemagick).
#
#   apps/web/public/      icon-192/512, icon-maskable-512, apple-touch-icon,
#                         favicon.png (outpost-logo.png); logo.webp (boot
#                         screen), logo-horizontal.webp (login and setup)
#   apps/landing/public/  favicon.png, logo.webp (header),
#                         logo-slogan.webp (hero)
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"
ROOT_DIR="$(cd .. && pwd)"

command -v magick >/dev/null 2>&1 || { echo "magick is missing (brew install imagemagick / apt install imagemagick)" >&2; exit 1; }

WEB="$ROOT_DIR/apps/web/public"
LANDING="$ROOT_DIR/apps/landing/public"
# --bg of the design system (packages/ui/tokens.css): the manifest's background
BG="#0A0E0D"
mkdir -p "$WEB" "$LANDING"

# png SRC SIZE OUT - SRC scaled to SIZE x SIZE, transparency kept
png() { magick "$1" -resize "$2x$2" -strip "$3"; }
# webp SRC WIDTH OUT - SRC scaled to WIDTH wide (lossy, transparency kept)
webp() { magick "$1" -resize "$2x" -strip -quality 88 -define webp:alpha-quality=100 "$3"; }

# app icons: the badge alone; the launcher's maskable one and Apple's on the
# app's background (both crop or fill what is transparent), the maskable
# one shrunk into the safe zone (the middle 80 %, a circle: 72 % keeps the
# octagon's corners inside)
png outpost-logo.png 192 "$WEB/icon-192.png"
png outpost-logo.png 512 "$WEB/icon-512.png"
png outpost-logo.png 64 "$WEB/favicon.png"
magick outpost-logo.png -resize 164x164 -background "$BG" -gravity center -extent 180x180 -strip "$WEB/apple-touch-icon.png"
magick outpost-logo.png -resize 368x368 -background "$BG" -gravity center -extent 512x512 -strip "$WEB/icon-maskable-512.png"
webp outpost-logo.png 480 "$WEB/logo.webp"
webp outpost-logo-horizontal.png 1200 "$WEB/logo-horizontal.webp"

png outpost-logo.png 64 "$LANDING/favicon.png"
webp outpost-logo.png 160 "$LANDING/logo.webp"
webp outpost-logo-slogan.png 1000 "$LANDING/logo-slogan.webp"

echo "Rendered:"
ls -l "$WEB"/icon-*.png "$WEB"/apple-touch-icon.png "$WEB"/favicon.png "$WEB"/logo*.webp "$LANDING"/favicon.png "$LANDING"/logo*.webp
