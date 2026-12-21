#!/bin/bash
# Makes both variants' logos (README, "Variants") from the macOS app's icons: each variant's package logos, in the
# folder variants.conf's PI_LOGOS_<variant> names, and its window icon, the file of Pi/Assets its PI_ICON_<variant>
# names, which the app picks at run time (AppVariant in Pi.Core). The art fills 232/256 of the square. Each logo the
# manifest names comes at scale 100, 200 and 400, and the app list's logo also at the target sizes the taskbar, Start
# and search ask for, in the three forms Microsoft's app icon guide requires: plated, unplated (dark theme) and light
# unplated; without both unplated forms the taskbar plates the icon in the accent colour (measured). Windows picks
# among them through the package's resources.pri (pack.ps1).
# - public: App/AppIcon.icon's logo in its colours, the same art in every form (the macOS app's light and dark are one).
# - dev: App/AppIconDev.icon's, the logo in colourless glass on macOS. Windows has no glass and puts the logo on no
#   plate of its own, so the logo is one grey per form instead: one that shows on light and dark (plated, the window
#   icon), a dark one for light backgrounds (light unplated), a light one for dark backgrounds (unplated).
# Needs ImageMagick. Run from anywhere: Package/logos.sh
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
MAC=$HERE/../../roam-mac/App
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
# shellcheck source=variant.sh
. "$HERE/variant.sh"

# The SVG $1 with every fill $2, at $3 (`` for the SVG as it is).
art() {
	if [ -z "$2" ]; then
		cp "$1" "$3"
	else
		sed -E "s/fill=\"#[0-9a-fA-F]{6}\"/fill=\"$2\"/g" "$1" >"$3"
	fi
}

# logo <svg> <file> <pixels>
logo() {
	local inner=$(($3 * 232 / 256))
	magick -background none -density 600 "$1" -resize "${inner}x${inner}" -gravity center -extent "$3x$3" \
		-define png:exclude-chunks=date,time "$2"
}

# variant <variant> <svg> <plated fill> <unplated fill> <light unplated fill>; a fill of `` keeps the SVG's colours.
# The variant's logos folder is emptied first, so it must be one folder of Assets (Assets/<name>), and its icon a file
# name: anything else fails before anything is removed or written.
variant() {
	local logos icon out plated=$WORK/plated.svg unplated=$WORK/unplated.svg light=$WORK/light.svg scale size
	logos=$(variant_value LOGOS "$1")
	icon=$(variant_value ICON "$1")
	[[ $logos =~ ^Assets/[A-Za-z0-9_-]+$ ]] || {
		echo "logos: PI_LOGOS_$1 is $logos, not Assets/<name>" >&2
		exit 1
	}
	[[ $icon =~ ^[A-Za-z0-9_-]+\.ico$ ]] || {
		echo "logos: PI_ICON_$1 is $icon, not <name>.ico" >&2
		exit 1
	}
	out=$HERE/$logos
	icon=$HERE/../Pi/Assets/$icon
	art "$2" "$3" "$plated"
	art "$2" "$4" "$unplated"
	art "$2" "$5" "$light"
	rm -rf "$out"
	mkdir -p "$out"
	for scale in 100 200 400; do
		logo "$plated" "$out/Square44x44Logo.scale-$scale.png" $((44 * scale / 100))
		logo "$plated" "$out/Square150x150Logo.scale-$scale.png" $((150 * scale / 100))
		logo "$plated" "$out/StoreLogo.scale-$scale.png" $((50 * scale / 100))
	done
	for size in 16 20 24 30 32 36 40 48 60 64 72 80 96 256; do
		logo "$plated" "$out/Square44x44Logo.targetsize-$size.png" "$size"
		logo "$unplated" "$out/Square44x44Logo.targetsize-${size}_altform-unplated.png" "$size"
		logo "$light" "$out/Square44x44Logo.targetsize-${size}_altform-lightunplated.png" "$size"
	done
	magick -background none -density 300 "$plated" -resize 232x232 -gravity center -extent 256x256 \
		-define icon:auto-resize=256,64,48,40,32,24,20,16 "$icon"
}

variant public "$MAC/AppIcon.icon/Assets/pi-logo.svg" '' '' ''
variant dev "$MAC/AppIconDev.icon/Assets/pi-logo.svg" '#8a8a8a' '#c8c8c8' '#5c5c5c'
