#!/bin/bash
# Packs a signed Pi Roam.app into build/dist/Pi-Roam.dmg: HFS+ (APFS compresses to more than twice the size), lzfse
# (ULFO) rather than LZMA (ULMO), since Gatekeeper's first check and the move to Applications decompress every file:
# ULMO saves 14 MB but makes each take close to a minute instead of seconds. Signed with the identity of
# scripts/signing-identity.sh, or unsigned without one; the app goes in as it is, never signed again. Notarizing and
# stapling the DMG are CI's. The image is built in a scratch folder and moved into place only once every check passed, so a
# failed run leaves no DMG.
#
#   ./scripts/dmg.sh <Pi Roam.app>   → build/dist/Pi-Roam.dmg
set -euo pipefail
unset CDPATH
[ $# = 1 ] || {
	echo "usage: dmg.sh <Pi Roam.app> (the identity: scripts/signing-identity.sh)" >&2
	exit 1
}
app="$(cd "$1" && pwd)"
cd "$(dirname "$0")/.."
source scripts/signing-identity.sh
load_signing_settings || exit 1
resolved="$(signing_identity)" || exit 1
identity="${resolved%% *}"
bundle_id="$(sed -n 's/^PRODUCT_BUNDLE_IDENTIFIER = //p' Config/App.xcconfig)"
fail() {
	echo "dmg: $*" >&2
	exit 1
}
dmg=build/dist/Pi-Roam.dmg
rm -f "$dmg"
mkdir -p build/dist
# Beside build/dist, on its volume, so the last step is a rename.
work="$(mktemp -d build/dmg-XXXXXX)"
trap 'rm -rf "$work"' EXIT
ditto "$app" "$work/stage/Pi Roam.app"
# The copy that goes into the image, verified as it is (scripts/bounded: a stalled volume fails the run).
scripts/bounded 600 codesign --verify --deep --strict "$work/stage/Pi Roam.app" ||
	fail "$app is not validly signed (scripts/sign-app.sh)"
ln -s /Applications "$work/stage/Applications"
# Not -quiet: that hides hdiutil's own error too, and a failed create then fails the job without a word (2026-12-16).
scripts/bounded 900 hdiutil create -volname "Pi Roam" -srcfolder "$work/stage" -fs HFS+ -format ULFO "$work/Pi-Roam.dmg"
# With an identity the signature asks Apple's timestamp service.
if [ "$identity" != "-" ]; then
	scripts/bounded 300 codesign --force --sign "$identity" --timestamp --identifier "$bundle_id.dmg" "$work/Pi-Roam.dmg"
fi
bytes="$(stat -f %z "$work/Pi-Roam.dmg")"
[ "$bytes" -le 150000000 ] || fail "the DMG is $bytes bytes, above the 150 MB limit"
mv "$work/Pi-Roam.dmg" "$dmg"
echo "$dmg: $bytes bytes"
