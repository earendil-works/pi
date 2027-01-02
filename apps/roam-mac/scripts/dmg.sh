#!/bin/bash
# Packs a signed app of the variant PI_VARIANT names (scripts/variant.sh) into build/dist/<its file name>.dmg, the
# volume named after the app (`Pi-Roam-Dev.dmg`, volume "Pi Roam Dev"): HFS+ (APFS compresses to more than twice the
# size), lzfse (ULFO) rather than LZMA (ULMO), since Gatekeeper's first check and the move to Applications decompress
# every file: ULMO saves 14 MB but makes each take close to a minute instead of seconds. Signed with the identity of
# scripts/signing-identity.sh, or unsigned without one; the app goes in as it is, never signed again. Notarizing and
# stapling the DMG are CI's. The image is built in a scratch folder and moved into place only once every check passed,
# so a failed run leaves no DMG.
#
#   ./scripts/dmg.sh <app>   → build/dist/Pi-Roam-Dev.dmg (PI_VARIANT=public: build/dist/Pi-Roam.dmg)
set -euo pipefail
unset CDPATH
[ $# = 1 ] || {
	echo "usage: dmg.sh <app> (the identity: scripts/signing-identity.sh)" >&2
	exit 1
}
app="$(cd "$1" && pwd)"
cd "$(dirname "$0")/.."
source scripts/signing-identity.sh
source scripts/variant.sh
load_variant || exit 1
load_signing_settings || exit 1
resolved="$(signing_identity)" || exit 1
identity="${resolved%% *}"
fail() {
	echo "dmg: $*" >&2
	exit 1
}
dmg="build/dist/$file_name.dmg"
rm -f "$dmg"
mkdir -p build/dist
# Beside build/dist, on its volume, so the last step is a rename.
work="$(mktemp -d build/dmg-XXXXXX)"
trap 'rm -rf "$work"' EXIT
ditto "$app" "$work/stage/$app_name"
# The copy that goes into the image, verified as it is (scripts/bounded: a stalled volume fails the run).
scripts/bounded 600 codesign --verify --deep --strict "$work/stage/$app_name" ||
	fail "$app is not validly signed (scripts/sign-app.sh)"
ln -s /Applications "$work/stage/Applications"
# Not -quiet: that hides hdiutil's own error too, and a failed create then fails the job without a word (2026-12-16).
# Tried 3 times: macOS at times still holds a file of the volume hdiutil has just filled, and the create then fails with
# "Resource busy" (2027-01-02).
for attempt in 1 2 3; do
	rm -f "$work/out.dmg"
	if scripts/bounded 900 hdiutil create -volname "$product_name" -srcfolder "$work/stage" -fs HFS+ -format ULFO \
		"$work/out.dmg"; then
		break
	fi
	[ "$attempt" != 3 ] || fail "hdiutil made no image in 3 tries"
	echo "dmg: hdiutil made no image; again" >&2
	sleep 20
done
# With an identity the signature asks Apple's timestamp service.
if [ "$identity" != "-" ]; then
	scripts/bounded 300 codesign --force --sign "$identity" --timestamp --identifier "$bundle_id.dmg" "$work/out.dmg"
fi
bytes="$(stat -f %z "$work/out.dmg")"
[ "$bytes" -le 150000000 ] || fail "the DMG is $bytes bytes, above the 150 MB limit"
mv "$work/out.dmg" "$dmg"
echo "$dmg: $bytes bytes"
