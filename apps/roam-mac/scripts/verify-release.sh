#!/bin/bash
# Checks the DMG a release ships as Gatekeeper sees it (ERNDL-1089), and the app in it, both notarized for the team
# DEVELOPMENT_TEAM names, of the variant PI_VARIANT names (scripts/variant.sh), then copies that app to <folder> for
# the checks that run it (scripts/smoke-app.sh). Nothing of the release runs here.
#
#   1. Gatekeeper is on (`spctl --status`): with assessments off, spctl accepts anything;
#   2. the DMG: at most 150 MB as it ships, its ticket included (ERNDL-1375, decision 5), intact (`hdiutil verify`),
#      signed by the team's Developer ID Application certificate with a secure timestamp and dmg.sh's identifier, its
#      ticket stapled, and Gatekeeper's verdict for opening it, "accepted" from "Notarized Developer ID";
#   3. what it holds: exactly the variant's app (`Pi Roam Dev.app`, `Pi Roam.app`) and the link to /Applications;
#   4. the app: its ticket stapled, and Gatekeeper's verdict for running it, as above.
#
#   DEVELOPMENT_TEAM=<team> ./scripts/verify-release.sh <dmg> <folder>   → <folder>/<the variant's app>
set -euo pipefail
unset CDPATH
usage="usage: DEVELOPMENT_TEAM=<team> verify-release.sh <dmg> <folder>"
[ $# = 2 ] && [ -n "${DEVELOPMENT_TEAM:-}" ] || {
	echo "$usage" >&2
	exit 1
}
dmg="$(cd "$(dirname "$1")" && pwd -P)/$(basename "$1")"
[ ! -e "$2" ] || {
	echo "verify-release: $2 exists" >&2
	exit 1
}
mkdir -p "$(dirname "$2")"
out="$(cd "$(dirname "$2")" && pwd -P)/$(basename "$2")"
cd "$(dirname "$0")/.."
fail() {
	echo "verify-release: $*" >&2
	exit 1
}
source scripts/variant.sh
load_variant || exit 1
work="$(mktemp -d)"
mounted=""
cleanup() {
	if [ -n "$mounted" ]; then hdiutil detach -quiet "$mounted" || hdiutil detach -quiet -force "$mounted"; fi
	rm -rf "$work"
}
trap cleanup EXIT
# Gatekeeper's verdict on $1 (spctl's options after it) is "accepted", from a notarization, for the team.
accepted() {
	local verdict
	verdict="$(spctl --assess -vv "${@:2}" "$1" 2>&1)" || fail "Gatekeeper rejects $1: $verdict"
	grep -qx 'source=Notarized Developer ID' <<<"$verdict" || fail "$1 is not accepted as notarized: $verdict"
	grep -qx "origin=Developer ID Application: .* ($DEVELOPMENT_TEAM)" <<<"$verdict" ||
		fail "$1 is not from the Developer ID Application certificate of $DEVELOPMENT_TEAM: $verdict"
	echo "verify-release: $(head -1 <<<"$verdict"), notarized, team $DEVELOPMENT_TEAM"
}

# 1. Gatekeeper on.
[ "$(spctl --status)" = "assessments enabled" ] || fail "Gatekeeper is off here ($(spctl --status))"

# 2. The DMG.
bytes="$(stat -f %z "$dmg")"
[ "$bytes" -le 150000000 ] || fail "$dmg is $bytes bytes, above the 150 MB limit (ERNDL-1375)"
hdiutil verify -quiet "$dmg"
codesign --verify --strict "$dmg"
# Read whole first: `grep -q` would stop reading at its match, and codesign, cut off, would fail the pipe.
signature="$(codesign -dvv "$dmg" 2>&1)"
grep -Fqx "Identifier=$bundle_id.dmg" <<<"$signature" || fail "$dmg is not signed as $bundle_id.dmg"
grep -Fqx "TeamIdentifier=$DEVELOPMENT_TEAM" <<<"$signature" || fail "$dmg is not signed by team $DEVELOPMENT_TEAM"
grep -qx "Authority=Developer ID Application: .* ($DEVELOPMENT_TEAM)" <<<"$signature" ||
	fail "$dmg is not signed with the Developer ID Application certificate of $DEVELOPMENT_TEAM"
grep -q '^Timestamp=' <<<"$signature" || fail "$dmg has no secure timestamp"
xcrun stapler validate "$dmg"
accepted "$dmg" --type open --context context:primary-signature

# 3. What it holds.
mkdir "$work/volume"
hdiutil attach -quiet -nobrowse -readonly -noautoopen -mountpoint "$work/volume" "$dmg"
mounted="$work/volume"
held="$(cd "$mounted" && find . -mindepth 1 -maxdepth 1 | LC_ALL=C sort | tr '\n' ' ')"
[ "$held" = "./Applications ./$app_name " ] || fail "the DMG holds $held, not Applications and $app_name"
[ -L "$mounted/Applications" ] && [ "$(readlink "$mounted/Applications")" = /Applications ] ||
	fail "the DMG's Applications is no link to /Applications"

# 4. The app, as a person gets it out of the DMG.
ditto "$mounted/$app_name" "$out/$app_name"
xcrun stapler validate "$out/$app_name"
accepted "$out/$app_name" --type exec
echo "verify-release: the DMG holds the notarized app, $bytes bytes; copied to $out"
