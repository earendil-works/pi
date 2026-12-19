#!/bin/bash
# Copies the app out of a DMG of the update channel (ERNDL-1384) for scripts/appcast.sh and scripts/delta.sh: `Pi
# Roam.app`, else `Pi.app` (a build from before the rename), through a mount of its own beside <dest> that is unmounted
# again; a copy that failed is made again, up to 3 times. The one place a DMG's app is read: on CI's runner a mount can
# go away while it is read (an unmount goes on after hdiutil reported it done, generate_appcast's and these scripts'
# own, and takes the device handed out again meanwhile: an empty mount point, or a tree gone in the middle of a read),
# so nothing reads from a mount but this copy, which fails when that happens. Nothing of the DMG runs: hdiutil and
# ditto read it. <dest> must not exist; it is the app once this succeeded.
#
#   ./scripts/dmg-app.sh <dmg> <dest>
set -euo pipefail
unset CDPATH
[ $# = 2 ] || {
	echo "usage: dmg-app.sh <dmg> <dest>" >&2
	exit 1
}
fail() {
	echo "dmg-app: $*" >&2
	exit 1
}
[ -f "$1" ] || fail "$1 is missing"
[ ! -e "$2" ] || fail "$2 exists"
mkdir -p "$(dirname "$2")"
dmg="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
dest="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"
cd "$(dirname "$0")/.."
point=""
# Unmounts and removes the mount point of this try, if any; also as the script ends, interrupted or not.
unmount() {
	[ -n "$point" ] || return 0
	hdiutil detach -quiet "$point" 2>/dev/null || hdiutil detach -quiet -force "$point" 2>/dev/null || true
	rmdir "$point" 2>/dev/null || true
	point=""
}
trap unmount EXIT
said=""
name="Pi Roam.app"
for attempt in 1 2 3; do
	point="$(mktemp -d "$dest.mount-XXXXXX")"
	rm -rf "$dest"
	name="Pi Roam.app"
	if said="$(hdiutil attach -quiet -nobrowse -readonly -noautoopen -mountpoint "$point" "$dmg" 2>&1)" &&
		{ [ -d "$point/$name" ] || name=Pi.app; } &&
		said="$(ditto "$point/$name" "$dest" 2>&1)" && [ -f "$dest/Contents/Info.plist" ]; then
		unmount
		exit 0
	fi
	unmount
	./scripts/settle-images.sh "$(dirname "$dmg")" 60 || true
done
rm -rf "$dest"
fail "cannot copy the app out of $dmg in $attempt tries: ${said:-no $name at its mount point}"
