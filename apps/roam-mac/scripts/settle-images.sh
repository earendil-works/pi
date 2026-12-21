#!/bin/bash
# Waits until no disk image whose file lies in <folder> is attached (ERNDL-1384). Sparkle's generate_appcast unmounts
# each DMG it mounted with an `hdiutil detach -force` it does not wait for, so on CI's runner those can still be running
# after it returned; a DMG attached again in that time is answered with the mount about to go (an empty mount point, or
# a mount gone in the middle of a step). appcast.sh and its tests call this after each generate_appcast, before they
# mount anything. Fails, naming the images, when any is still attached after <seconds> (default 120), and when
# `hdiutil info` fails.
#
#   ./scripts/settle-images.sh <folder> [<seconds>]
set -euo pipefail
unset CDPATH
usage="usage: settle-images.sh <folder> [<seconds>]"
[ $# -ge 1 ] && [ $# -le 2 ] || {
	echo "$usage" >&2
	exit 1
}
seconds="${2:-120}"
[[ "$seconds" =~ ^[0-9]+$ ]] || {
	echo "$usage" >&2
	exit 1
}
# hdiutil names an image by the path it was attached with, as given (/var/folders/…/T//x.dmg, or /private/var/…):
# paths are compared with repeated slashes collapsed and macOS's /private prefix dropped.
plain() { sed -e 's|//*|/|g' -e 's|^/private/|/|'; }
folder="$(cd "$1" && pwd -P | plain)"
# The attached images in the folder, one path a line.
attached() { hdiutil info | sed -n 's/^image-path *: //p' | plain | { grep -F "$folder/" || true; }; }
deadline=$((SECONDS + seconds))
while true; do
	found="$(attached)" || {
		echo "settle-images: hdiutil info failed" >&2
		exit 1
	}
	[ -n "$found" ] || break
	[ "$SECONDS" -lt "$deadline" ] || {
		echo "settle-images: still attached after $seconds s:"$'\n'"$found" >&2
		exit 1
	}
	sleep 0.5
done
