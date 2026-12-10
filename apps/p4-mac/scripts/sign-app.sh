#!/usr/bin/env bash
# Signs Pi.app with its payload from the innermost code outwards (ERNDL-1375), then writes the payload's manifest and
# signs the app, which seals it. The artifact is checked first, against this checkout alone (CI's sign job trusts its
# checkout, never the build job's artifact, ERNDL-1089), before anything in it changes: no link and nothing but files
# and folders in the bundle, so no write lands outside it; the app's bundle id is Config/App.xcconfig's; Node is the
# pinned official binary (scripts/node.env), since it is the file that gets the JIT entitlements; pi-env's daemons are
# those of the pinned pi-env release (scripts/pi-env-daemons.txt). Then:
#
#   1. the payload's code, by name, and nothing else: the files of scripts/payload-code.txt, each with its identifier,
#      Node alone with entitlements (node.entitlements: V8's JIT under the hardened runtime). scripts/payload-code.sh
#      checks first that each listed file is a Mach-O file of its architecture and that no other Mach-O file is in the
#      payload, found by content whatever its mode or name: this is the allowlist of CI's sign job (ERNDL-1089), so a
#      build job that added a binary gets nothing signed, and native code nobody listed is never shipped unsigned. A
#      listed file's bytes are pinned for Node and pi-env's daemons (above); esbuild is signed as npm installed it;
#   2. runtime/MANIFEST: every payload file's sha256 and size, after its signature. Its own sha256 names the copy the
#      app makes out of its bundle (Runtime.swift), which checks every file's size against it; the smoke test checks
#      the hashes too;
#   3. the app, with App/Pi.entitlements (the camera and the microphone under the hardened runtime, ERNDL-1326);
#   4. codesign --verify --deep --strict.
#
#   ./scripts/sign-app.sh <Pi.app>
#
# The identity comes from DEVELOPMENT_TEAM and CODE_SIGN_IDENTITY (scripts/release-env.sh: CI's environment, else
# apps/p4-mac/.env): the one valid identity of that kind and team, by its SHA-1, with --options runtime and a secure
# timestamp from Apple's timestamp service (network). Neither set signs ad hoc, without the hardened runtime, as local
# builds are. The entitlements files are plain XML property lists without comments, as Apple asks ("Creating
# distribution-signed code for macOS").
#
# Exit 0 once signed and verified, the last line "signed <app> (<identity's name>)", or "(-)" ad hoc; otherwise
# non-zero, most failures with "sign-app: …" or "release-env: …" on stderr (a tool's own status where it fails by
# itself).
#
# Nothing in the bundle runs here: CI's sign job runs it on the build job's artifact (ERNDL-1089). Everything a
# signature needs is checked before the first one; a run that fails later (codesign, the timestamp service) leaves the
# app half signed, and Node no longer the pinned binary: sign the build job's artifact again, never the half-signed one.
set -euo pipefail
[ $# = 1 ] || { echo "usage: sign-app.sh <Pi.app> (the identity: scripts/release-env.sh)" >&2; exit 1; }
given="$1"
fail() { echo "sign-app: $*" >&2; exit 1; }
# The app itself is no link either (the walk below starts inside it): one would have this script sign whatever it
# points to.
[ ! -L "${given%/}" ] || fail "$given is a link"
app="$(cd "$given" && pwd -P)"
cd "$(dirname "$0")/.."
source scripts/node.env
source scripts/release-env.sh
load_release_env || exit 1
resolved="$(release_identity)" || exit 1
identity="${resolved%% *}"
runtime="$app/Contents/Resources/runtime"

odd="$(find "$app" \( -type l -o \( ! -type f ! -type d \) \) -print -quit)"
[ -z "$odd" ] || fail "the bundle holds a link or a special file: $odd"
[ -d "$runtime" ] || fail "$runtime is missing (scripts/build-app.sh puts it there)"
bundle_id="$(sed -n 's/^PRODUCT_BUNDLE_IDENTIFIER = //p' Config/App.xcconfig)"
found_id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Contents/Info.plist")"
[ "$found_id" = "$bundle_id" ] || fail "the app's bundle id is $found_id, not $bundle_id"
echo "$NODE_BINARY_SHA256  $runtime/node/bin/node" | shasum -a 256 -c - >/dev/null 2>&1 ||
	fail "node/bin/node is not the pinned Node $NODE_VERSION"
[ "$(./scripts/pi-env-daemons.sh "$runtime/p4/node_modules/@earendil-works/pi-env")" = \
	"$(grep -v -e '^#' -e '^version ' scripts/pi-env-daemons.txt)" ] ||
	fail "pi-env's daemons are not those scripts/pi-env-daemons.txt pins"
for entitlements in App/Pi.entitlements scripts/node.entitlements; do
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
	if [ "$path" = node/bin/node ]; then options+=(--entitlements scripts/node.entitlements); fi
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

"${sign[@]}" --entitlements App/Pi.entitlements "$app"
scripts/bounded 600 codesign --verify --deep --strict "$app"
echo "signed $app (${resolved#* })"
