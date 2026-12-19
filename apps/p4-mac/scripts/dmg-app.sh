#!/bin/bash
# Copies the app out of an update channel's DMG to <dest>: `Pi Roam.app`, or `Pi.app`, which the channel's oldest builds
# hold. Through a mount of its own, in up to 3 tries: on CI's runner a mount can go away while it is read (an unmount
# still running), so a DMG's app is read only through this copy, which then fails and is made again.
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
