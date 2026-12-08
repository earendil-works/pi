#!/usr/bin/env bash
# Packs a signed Pi.app into a DMG (ERNDL-1375) as p2-mac does: HFS+ (an APFS image of the same app compresses to
# more than twice the size), LZMA-compressed (ULMO), with a link to /Applications; signed when an identity is given.
# Notarizing and stapling it are CI's (ERNDL-1089). A DMG above 100 MB (decision 5 of ERNDL-1375) fails it.
#
#   ./scripts/dmg.sh <Pi.app> [identity]   → build/dist/Pi.dmg
set -euo pipefail
app="$(cd "${1:?usage: dmg.sh <Pi.app> [identity]}" && pwd)"
cd "$(dirname "$0")/.."
identity="${2:--}"
staging=build/dmg
dmg=build/dist/Pi.dmg
rm -rf "$staging" "$dmg"
mkdir -p "$staging" build/dist
ditto "$app" "$staging/Pi.app"
ln -s /Applications "$staging/Applications"
hdiutil create -quiet -volname Pi -srcfolder "$staging" -fs HFS+ -format ULMO -ov "$dmg"
rm -rf "$staging"
if [ "$identity" != "-" ]; then codesign --force --sign "$identity" --timestamp "$dmg"; fi
bytes="$(stat -f %z "$dmg")"
echo "$dmg: $bytes bytes"
[ "$bytes" -le 100000000 ] || { echo "dmg: $dmg is above the 100 MB limit (ERNDL-1375)" >&2; exit 1; }
