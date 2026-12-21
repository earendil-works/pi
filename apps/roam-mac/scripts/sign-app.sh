#!/bin/bash
# Signs Pi Roam.app with its payload from the innermost code outwards (ERNDL-1375), then writes the payload's manifest
# and signs the app, which seals it. The artifact is checked first, against this checkout alone (CI's sign job trusts
# its checkout, never the build-app job's artifact, ERNDL-1089), before anything in it changes: nothing but files and
# folders in the bundle, and as links exactly Sparkle's of scripts/pins/bundle-links.txt, each to its target, so no
# write lands outside it; Sparkle.framework exactly as scripts/pins/sparkle-files.txt pins it (ERNDL-1383), so no code
# the build supplied gets signed; with an identity, the update policy (below); the app's bundle id is
# Config/App.xcconfig's; Node is the pinned official binary (scripts/pins/pins.env), since it is the file that gets the
# JIT entitlements; pi-env's daemons are exactly those of <pi-env folder> (its bin/, laid out as pi-env's), in CI the
# daemons the run built from the commit itself (env-daemons.yml), compared file by file with their sha256 and modes
# (scripts/pi-env-daemons.sh), so the build-app job cannot get any other native code signed. Then:
#
#   1. the payload's code, by name, and nothing else: the files of scripts/pins/payload-code.txt, each with its
#      identifier, Node alone with entitlements (node.entitlements: V8's JIT under the hardened runtime).
#      scripts/payload-code.sh checks first that each listed file is a Mach-O file of its architecture and that no other
#      Mach-O file is in the payload, found by content whatever its mode or name: this is the allowlist of CI's sign job
#      (ERNDL-1089), so a build-app job that added a binary gets nothing signed, and native code nobody listed is never
#      shipped unsigned. A listed file's bytes are pinned for Node, and pi-env's daemons are <pi-env folder>'s (above);
#      esbuild is the Node piece's binary, which Pi Roam's build checked against the lock's integrity
#      (apps/roam/scripts/install-pieces.ts);
#   2. runtime/MANIFEST: every payload file's sha256 and size, after its signature. Its own sha256 names the copy the
#      app makes out of its bundle (Runtime.swift), which checks every file's size against it; the smoke test checks
#      the hashes too;
#   3. Sparkle, inside out, by its real paths (scripts/pins/sparkle-code.txt), with no entitlements;
#   4. the app, with App/Pi.entitlements (the camera, the microphone and the personal data the agents' programs reach,
#      under the hardened runtime, ERNDL-1326);
#   5. codesign --verify --deep --strict.
#
#   ./scripts/sign-app.sh <Pi Roam.app> <pi-env folder>
#
# The identity comes from DEVELOPMENT_TEAM and CODE_SIGN_IDENTITY (scripts/release-env.sh: CI's environment, else
# apps/roam-mac/.env): the one valid identity of that kind and team, by its SHA-1, with --options runtime and a secure
# timestamp from Apple's timestamp service (network). Neither set signs ad hoc, without the hardened runtime, as local
# builds are. The entitlements files are plain XML property lists without comments, as Apple asks ("Creating
# distribution-signed code for macOS").
#
# Exit 0 once signed and verified, the last line "signed <app> (<identity's name>)", or "(-)" ad hoc; otherwise
# non-zero, most failures with "sign-app: …" or "release-env: …" on stderr (a tool's own status where it fails by
# itself).
#
# A release (an identity) needs the update channel in the environment, PI_FEED_URL and PI_SPARKLE_PUBLIC_KEY, as the
# build had it (scripts/build-app.sh): the app's Info.plist must carry exactly that feed (https, with a host) and key
# (an EdDSA public key, 32 bytes in base64), as strings, and Sparkle's other keys exactly as App/Info.plist sets them,
# types included, no other.
#
# Nothing in the bundle runs here: CI's sign job runs it on the build-app job's artifact (ERNDL-1089). Everything a
# signature needs is checked before the first one; a run that fails later (codesign, the timestamp service) leaves the
# app half signed, and Node no longer the pinned binary: sign the build-app job's artifact again, never the half-signed
# one.
set -euo pipefail
unset CDPATH
[ $# = 2 ] || {
	echo "usage: sign-app.sh <Pi Roam.app> <pi-env folder> (the identity: scripts/release-env.sh)" >&2
	exit 1
}
given="$1"
fail() {
	echo "sign-app: $*" >&2
	exit 1
}
[ -d "$2/bin" ] || fail "$2 has no bin/ of pi-env's daemons"
daemons="$(cd "$2" && pwd -P)"
# The app itself is no link either (the walk below starts inside it): one would have this script sign whatever it
# points to.
[ ! -L "${given%/}" ] || fail "$given is a link"
app="$(cd "$given" && pwd -P)"
cd "$(dirname "$0")/.."
source scripts/pins/pins.env
source scripts/release-env.sh
load_release_env || exit 1
resolved="$(release_identity)" || exit 1
identity="${resolved%% *}"
runtime="$app/Contents/Resources/runtime"

odd="$(find "$app" ! -type l ! -type f ! -type d -print -quit)"
[ -z "$odd" ] || fail "the bundle holds a special file: $odd"
links="$(cd "$app" && find . -type l | sed 's|^\./||' | LC_ALL=C sort)"
[ "$links" = "$(grep -v '^#' scripts/pins/bundle-links.txt | cut -f1 | LC_ALL=C sort)" ] ||
	fail "the bundle's links are not scripts/pins/bundle-links.txt's: $links"
grep -v '^#' scripts/pins/bundle-links.txt | while IFS=$'\t' read -r path target; do
	[ "$(readlink "$app/$path")" = "$target" ] || fail "$path does not point to $target"
done
# Every account on the Mac must be able to enter these to load Sparkle; the framework's own folders are pinned below.
for folder in "$app" "$app/Contents" "$app/Contents/Frameworks"; do
	mode="$(stat -f %Lp "$folder")"
	[ $((8#$mode & 8#055)) = $((8#055)) ] || fail "$folder is $mode: another account cannot enter it"
done
[ "$(./scripts/pinned-files.sh "$app/Contents/Frameworks" Sparkle.framework)" = \
	"$(grep -v '^#' scripts/pins/sparkle-files.txt)" ] ||
	fail "Sparkle.framework is not what scripts/pins/sparkle-files.txt pins"
if [ "$identity" != "-" ]; then
	info="$app/Contents/Info.plist"
	feed="${PI_FEED_URL:-}"
	key="${PI_SPARKLE_PUBLIC_KEY:-}"
	[[ "$feed" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?(/|$) ]] || fail "PI_FEED_URL is no https URL with a host: '$feed'"
	[[ "$key" =~ ^[A-Za-z0-9+/]{43}=$ ]] || fail "PI_SPARKLE_PUBLIC_KEY is no 32-byte key in base64: '$key'"
	# Each value with its type, as Sparkle reads it: printed alone, a key as data would read as its base64.
	# A string's exact bytes: `$(…)` would drop a trailing newline.
	is_string() {
		[ "$(plutil -type "$1" "$info" 2>/dev/null)" = string ] &&
			plutil -extract "$1" raw -n -o - "$info" | cmp -s - <(printf %s "$2")
	}
	value() { plutil -extract "$1" xml1 -o - "$2" 2>/dev/null; }
	# Top-level keys only: they sit one tab deep in the XML form.
	sparkle_keys() { plutil -convert xml1 -o - "$1" | sed -n $'s|^\t<key>\\(SU[^<]*\\)</key>$|\\1|p' | LC_ALL=C sort; }
	is_string SUFeedURL "$feed" || fail "the app's feed is not PI_FEED_URL, as a string"
	is_string SUPublicEDKey "$key" || fail "the app's key is not PI_SPARKLE_PUBLIC_KEY, as a string"
	[ "$(sparkle_keys "$info")" = "$(sparkle_keys App/Info.plist)" ] ||
		fail "the app's Sparkle keys are not App/Info.plist's"
	for name in $(sparkle_keys App/Info.plist); do
		case "$name" in SUFeedURL | SUPublicEDKey) continue ;; esac
		[ "$(value "$name" "$info")" = "$(value "$name" App/Info.plist)" ] || fail "the app's $name is not App/Info.plist's"
	done
fi
[ -d "$runtime" ] || fail "$runtime is missing (scripts/build-app.sh puts it there)"
bundle_id="$(sed -n 's/^PRODUCT_BUNDLE_IDENTIFIER = //p' Config/App.xcconfig)"
found_id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Contents/Info.plist")"
[ "$found_id" = "$bundle_id" ] || fail "the app's bundle id is $found_id, not $bundle_id"
echo "$NODE_BINARY_SHA256  $runtime/node/bin/node" | shasum -a 256 -c - >/dev/null 2>&1 ||
	fail "node/bin/node is not the pinned Node $NODE_VERSION"
expected="$(./scripts/pi-env-daemons.sh "$daemons")"
[ -n "$expected" ] || fail "$daemons/bin holds no daemons"
[ "$(./scripts/pi-env-daemons.sh "$runtime/pi-roam/node_modules/@earendil-works/pi-env")" = "$expected" ] ||
	fail "pi-env's daemons are not those of $daemons"
for entitlements in App/Pi.entitlements scripts/pins/node.entitlements; do
	plutil -lint -s "$entitlements" || fail "$entitlements is no valid property list"
done

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
# Bounded (scripts/bounded): with an identity each signature asks Apple's timestamp service.
sign=(scripts/bounded 300 codesign --force --sign "$identity")
if [ "$identity" != "-" ]; then sign+=(--options runtime --timestamp); fi

./scripts/payload-code.sh "$runtime" >"$work/code"
while IFS=$'\t' read -r path suffix; do
	options=(--identifier "$bundle_id.$suffix")
	if [ "$path" = node/bin/node ]; then options+=(--entitlements scripts/pins/node.entitlements); fi
	"${sign[@]}" "${options[@]}" "$runtime/$path"
done <"$work/code"

# The manifest, one line per payload file in byte order of its path: `<sha256> <size> <path>`. Written outside the
# payload first, so the listing never meets its own output. No path holds a newline or a backslash, which the lines
# could not hold: payload-code.sh refused them above.
(cd "$runtime" && rm -f MANIFEST && find . -type f -print0 | LC_ALL=C sort -z >"$work/list")
(cd "$runtime" && xargs -0 shasum -a 256 <"$work/list" | cut -c1-64 >"$work/hashes")
(cd "$runtime" && xargs -0 stat -f '%z %N' <"$work/list" | sed 's| \./| |' >"$work/sizes")
paste -d' ' "$work/hashes" "$work/sizes" >"$runtime/MANIFEST"
chmod 644 "$runtime/MANIFEST"

grep -v '^#' scripts/pins/sparkle-code.txt | while read -r part; do
	"${sign[@]}" "$app/Contents/Frameworks/Sparkle.framework/$part"
done
"${sign[@]}" --entitlements App/Pi.entitlements "$app"
scripts/bounded 600 codesign --verify --deep --strict "$app"
echo "signed $app (${resolved#* })"
