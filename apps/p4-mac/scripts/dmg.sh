#!/bin/bash
# Packs a signed Pi.app into a DMG (ERNDL-1375) as p2-mac does: HFS+ (an APFS image of the same app compresses to
# more than twice the size), LZMA-compressed (ULMO), with a link to /Applications. Signed by the identity
# DEVELOPMENT_TEAM and CODE_SIGN_IDENTITY name (scripts/release-env.sh, as sign-app.sh), with a secure timestamp and an
# identifier of its own, `<bundle id>.dmg` (Apple: "Packaging Mac software for distribution"); unsigned when neither is
# set. The app is copied in as it is, never signed again: CI makes the DMG from the stapled app. Notarizing and
# stapling the DMG are CI's (ERNDL-1089, ERNDL-1384). The image is made in a folder of this run's own and lands at
# build/dist/Pi.dmg only once every check passed: the app as copied into it verifies, the image's signature (with an
# identity) was made, and it is at most 100 MB (decision 5 of ERNDL-1375). A failed run leaves no DMG.
#
#   ./scripts/dmg.sh <Pi.app>   → build/dist/Pi.dmg
set -euo pipefail
unset CDPATH
[ $# = 1 ] || {
	echo "usage: dmg.sh <Pi.app> (the identity: scripts/release-env.sh)" >&2
	exit 1
}
app="$(cd "$1" && pwd)"
cd "$(dirname "$0")/.."
source scripts/release-env.sh
load_release_env || exit 1
resolved="$(release_identity)" || exit 1
identity="${resolved%% *}"
bundle_id="$(sed -n 's/^PRODUCT_BUNDLE_IDENTIFIER = //p' Config/App.xcconfig)"
fail() {
	echo "dmg: $*" >&2
	exit 1
}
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
if [ "$identity" != "-" ]; then
	scripts/bounded 300 codesign --force --sign "$identity" --timestamp --identifier "$bundle_id.dmg" "$work/Pi.dmg"
fi
bytes="$(stat -f %z "$work/Pi.dmg")"
[ "$bytes" -le 100000000 ] || fail "the DMG is $bytes bytes, above the 100 MB limit (ERNDL-1375)"
mv "$work/Pi.dmg" "$dmg"
echo "$dmg: $bytes bytes"
