#!/usr/bin/env bash
# Packs a signed Pi.app into a DMG (ERNDL-1375) as p2-mac does: HFS+ (an APFS image of the same app compresses to
# more than twice the size), LZMA-compressed (ULMO), with a link to /Applications; signed when an identity is given.
# Notarizing and stapling it are CI's (ERNDL-1089). The image is made in a folder of this run's own and lands at
# build/dist/Pi.dmg only once every check passed: the app as copied into it verifies, the image's signature (with an
# identity) was made, and it is at most 100 MB (decision 5 of ERNDL-1375). A failed run leaves no DMG.
#
#   ./scripts/dmg.sh <Pi.app> [identity]   → build/dist/Pi.dmg
set -euo pipefail
app="$(cd "${1:?usage: dmg.sh <Pi.app> [identity]}" && pwd)"
cd "$(dirname "$0")/.."
identity="${2:--}"
fail() { echo "dmg: $*" >&2; exit 1; }
dmg=build/dist/Pi.dmg
rm -f "$dmg"
mkdir -p build/dist
# Beside build/dist, on its volume, so the last step is a rename.
work="$(mktemp -d build/dmg-XXXXXX)"
trap 'rm -rf "$work"' EXIT
ditto "$app" "$work/stage/Pi.app"
# The copy that goes into the image, verified as it is (scripts/bounded: a stalled volume fails the run).
scripts/bounded 600 codesign --verify --deep --strict "$work/stage/Pi.app" ||
	fail "$app is not validly signed (scripts/sign-app.sh)"
ln -s /Applications "$work/stage/Applications"
scripts/bounded 900 hdiutil create -quiet -volname Pi -srcfolder "$work/stage" -fs HFS+ -format ULMO "$work/Pi.dmg"
# With an identity the signature asks Apple's timestamp service.
if [ "$identity" != "-" ]; then scripts/bounded 300 codesign --force --sign "$identity" --timestamp "$work/Pi.dmg"; fi
bytes="$(stat -f %z "$work/Pi.dmg")"
[ "$bytes" -le 100000000 ] || fail "the DMG is $bytes bytes, above the 100 MB limit (ERNDL-1375)"
mv "$work/Pi.dmg" "$dmg"
echo "$dmg: $bytes bytes"
