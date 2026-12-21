#!/bin/bash
# Makes the package's logos (Package/Assets) from the macOS app's logo, as Pi/Assets/Pi.ico is made: the art at 232/256
# of the square. Each logo the manifest names comes at scale 100, 200 and 400, and the app list's logo also at the
# target sizes the taskbar, Start and search ask for, in the three forms Microsoft's app icon guide requires: plated,
# unplated (dark theme) and light unplated, all the same art (the macOS app's light and dark logos are one); without
# both unplated forms the taskbar plates the icon in the accent colour (measured). Windows picks among them through the
# package's resources.pri (pack.ps1). Needs ImageMagick.
# Run from anywhere: Package/logos.sh
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
SVG=$HERE/../../roam-mac/App/AppIcon.icon/Assets/pi-logo-on-light.svg
OUT=$HERE/Assets
rm -rf "$OUT"
mkdir -p "$OUT"

# logo <file> <pixels>
logo() {
	local inner=$(($2 * 232 / 256))
	magick -background none -density 600 "$SVG" -resize "${inner}x${inner}" -gravity center -extent "$2x$2" \
		-define png:exclude-chunks=date,time "$OUT/$1"
}

for scale in 100 200 400; do
	logo "Square44x44Logo.scale-$scale.png" $((44 * scale / 100))
	logo "Square150x150Logo.scale-$scale.png" $((150 * scale / 100))
	logo "StoreLogo.scale-$scale.png" $((50 * scale / 100))
done
for size in 16 20 24 30 32 36 40 48 60 64 72 80 96 256; do
	logo "Square44x44Logo.targetsize-$size.png" "$size"
	for form in unplated lightunplated; do
		cp "$OUT/Square44x44Logo.targetsize-$size.png" "$OUT/Square44x44Logo.targetsize-${size}_altform-$form.png"
	done
done
