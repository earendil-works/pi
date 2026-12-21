#!/bin/bash
# Sparkle's code in a signed Pi Roam.app, checked as smoke-app.sh checks the payload's (ERNDL-1383), architecture by
# architecture: Sparkle's executables are universal, exactly arm64 and x86_64, and codesign shows the native slice only
# unless asked for another. Every Mach-O file of the framework, found by content (scripts/mach-o-files.sh);
# sign-app.sh's pins allow none but Sparkle's. Each architecture of each: a valid signature, the app's Team ID, never
# the linker's signature alone, the hardened runtime when the app has a team, and with DEVELOPMENT_TEAM (a release,
# scripts/release-env.sh) that team's Developer ID Application certificate and a secure timestamp; no entitlements.
#
#   ./scripts/sparkle-signatures.sh <Pi Roam.app>
set -euo pipefail
unset CDPATH
[ $# = 1 ] || {
	echo "usage: sparkle-signatures.sh <Pi Roam.app>" >&2
	exit 1
}
app="$(cd "$1" && pwd -P)"
cd "$(dirname "$0")/.."
fail() {
	echo "sparkle-signatures: $*" >&2
	exit 1
}
source scripts/release-env.sh
load_release_env || exit 1
expected_team="${DEVELOPMENT_TEAM:-}"

# Read whole first: `grep -q` would stop reading at its match, and codesign, cut off, would fail the pipe.
details="$(codesign -dv "$app" 2>&1)" || fail "$app has no signature"
team="$(sed -n 's/^TeamIdentifier=//p' <<<"$details")"
sparkle="$app/Contents/Frameworks/Sparkle.framework/Versions/B"
code="$(./scripts/mach-o-files.sh "$sparkle")"
[ -n "$code" ] || fail "Sparkle has no Mach-O file"

while IFS= read -r name; do
	file="$sparkle/$name"
	# Exactly the architectures Sparkle ships: a slice missing would go unchecked, one added is not Sparkle's.
	archs="$(lipo -archs "$file")" || fail "$name has no architectures"
	[ "$(tr ' ' '\n' <<<"$archs" | LC_ALL=C sort | tr '\n' ' ')" = "arm64 x86_64 " ] ||
		fail "$name is ${archs:-no architecture}, not arm64 and x86_64"
	for arch in $archs; do
		at="$name ($arch)"
		codesign --verify --strict --arch "$arch" "$file" || fail "$at has no valid signature"
		details="$(codesign -dvv --arch "$arch" "$file" 2>&1)" || fail "$at's signature cannot be read"
		flags="$(sed -n 's/^CodeDirectory .*flags=[^(]*(\([^)]*\)).*/\1/p' <<<"$details")"
		[ "$(sed -n 's/^TeamIdentifier=//p' <<<"$details")" = "$team" ] || fail "$at has another Team ID than the app"
		case ",$flags," in *,linker-signed,*) fail "$at has only its linker's signature" ;; esac
		if [ "$team" != "not set" ]; then
			case ",$flags," in *,runtime,*) ;; *) fail "$at lacks the hardened runtime" ;; esac
		fi
		if [ -n "$expected_team" ]; then
			grep -qx "Authority=Developer ID Application: .* ($expected_team)" <<<"$details" ||
				fail "$at is not signed with the Developer ID Application certificate of $expected_team"
			grep -q '^Timestamp=' <<<"$details" || fail "$at has no secure timestamp"
		fi
		entitlements="$(codesign -d --entitlements - --xml --arch "$arch" "$file" 2>/dev/null)" ||
			fail "$at's entitlements cannot be read"
		[ -z "$entitlements" ] || fail "$at has entitlements: $entitlements"
	done
done <<<"$code"
echo "Sparkle's $(wc -l <<<"$code" | tr -d ' ') Mach-O files are signed as the app is, every architecture"
