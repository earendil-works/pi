#!/bin/bash
# Checks what a release ships as Gatekeeper sees it (ERNDL-1089): the stapled app and the stapled DMG made from it,
# both notarized for the team DEVELOPMENT_TEAM names. CI's verify job runs it next to smoke-app.sh, which checks every
# signature inside the app and runs its Pi. Nothing of the release runs here.
#
#   1. Gatekeeper is on (`spctl --status`): with assessments off, spctl accepts anything;
#   2. the app: its ticket stapled (`stapler validate`), and Gatekeeper's verdict for running it, "accepted" from
#      "Notarized Developer ID" with the team's Developer ID Application certificate;
#   3. the DMG: at most 150 MB as it ships, its ticket included (ERNDL-1375, decision 5), intact (`hdiutil verify`),
#      signed by the team's Developer ID Application certificate with a secure timestamp and dmg.sh's identifier, its
#      ticket stapled, and Gatekeeper's verdict for opening it as above;
#   4. the DMG holds exactly Pi Roam.app and the link to /Applications, and its Pi Roam.app is the stapled app, file
#      for file, each with its mode.
#
#   DEVELOPMENT_TEAM=<team> ./scripts/verify-release.sh <Pi Roam.app> <Pi-Roam.dmg>
set -euo pipefail
unset CDPATH
usage="usage: DEVELOPMENT_TEAM=<team> verify-release.sh <Pi Roam.app> <Pi-Roam.dmg>"
[ $# = 2 ] || {
	echo "$usage" >&2
	exit 1
}
[ -n "${DEVELOPMENT_TEAM:-}" ] || {
	echo "$usage" >&2
	exit 1
}
app="$(cd "$1" && pwd -P)"
dmg="$(cd "$(dirname "$2")" && pwd -P)/$(basename "$2")"
cd "$(dirname "$0")/.."
fail() {
	echo "verify-release: $*" >&2
	exit 1
}
bundle_id="$(sed -n 's/^PRODUCT_BUNDLE_IDENTIFIER = //p' Config/App.xcconfig)"
work="$(mktemp -d)"
mounted=""
cleanup() {
	if [ -n "$mounted" ]; then hdiutil detach -quiet "$mounted" || hdiutil detach -quiet -force "$mounted"; fi
	rm -rf "$work"
}
trap cleanup EXIT
# Gatekeeper's verdict on $2 (spctl's options before it) is "accepted", from a notarization, for the team.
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

# 2. The app.
xcrun stapler validate "$app"
accepted "$app" --type exec

# 3. The DMG.
bytes="$(stat -f %z "$dmg")"
[ "$bytes" -le 150000000 ] || fail "$dmg is $bytes bytes, above the 150 MB limit (ERNDL-1375)"
hdiutil verify -quiet "$dmg"
codesign --verify --strict "$dmg"
signature="$(codesign -dvv "$dmg" 2>&1)"
grep -Fqx "Identifier=$bundle_id.dmg" <<<"$signature" || fail "$dmg is not signed as $bundle_id.dmg"
grep -Fqx "TeamIdentifier=$DEVELOPMENT_TEAM" <<<"$signature" || fail "$dmg is not signed by team $DEVELOPMENT_TEAM"
grep -qx "Authority=Developer ID Application: .* ($DEVELOPMENT_TEAM)" <<<"$signature" ||
	fail "$dmg is not signed with the Developer ID Application certificate of $DEVELOPMENT_TEAM"
grep -q '^Timestamp=' <<<"$signature" || fail "$dmg has no secure timestamp"
xcrun stapler validate "$dmg"
accepted "$dmg" --type open --context context:primary-signature

# 4. What the DMG holds.
mkdir "$work/volume"
hdiutil attach -quiet -nobrowse -readonly -noautoopen -mountpoint "$work/volume" "$dmg"
mounted="$work/volume"
held="$(cd "$mounted" && find . -mindepth 1 -maxdepth 1 | LC_ALL=C sort | tr '\n' ' ')"
[ "$held" = "./Applications ./Pi Roam.app " ] || fail "the DMG holds $held, not Applications and Pi Roam.app"
[ -L "$mounted/Applications" ] && [ "$(readlink "$mounted/Applications")" = /Applications ] ||
	fail "the DMG's Applications is no link to /Applications"
diff -r --no-dereference "$app" "$mounted/Pi Roam.app" >"$work/diff" ||
	fail "the DMG's Pi Roam.app is not $app: $(head -5 "$work/diff")"
# diff compares contents and link targets; the types and modes (a Node that lost its execute bits) are compared here,
# each listing written by a command of its own so a failure of it fails the script.
modes() { (cd "$1" && find . -print0 | xargs -0 stat -f '%p %N' | LC_ALL=C sort) >"$2"; }
modes "$app" "$work/app-modes"
modes "$mounted/Pi Roam.app" "$work/dmg-modes"
diff "$work/app-modes" "$work/dmg-modes" >"$work/modes" ||
	fail "the DMG's Pi Roam.app has other file modes than $app: $(head -5 "$work/modes")"
echo "verify-release: the DMG holds the stapled app, file for file with their modes, in $bytes bytes"
