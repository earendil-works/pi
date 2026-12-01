#!/usr/bin/env bash
# Signs Pi.app with its payload from the innermost code outwards (ERNDL-1375), then writes the payload's manifest and
# signs the app, which seals it:
#
#   1. the payload's code, by name, and nothing else: Node with node.entitlements (V8's JIT under the hardened
#      runtime), esbuild, pi-env's darwin daemons. Any other Mach-O file in the payload (scripts/macho.sh: by content,
#      whatever its mode or name, thin or universal) fails the script: this is the allowlist of CI's sign job
#      (ERNDL-1089), so a build job that planted a binary gets nothing signed, and native code nobody listed is never
#      shipped unsigned. Other systems' daemons (ELF, PE) are data to macOS and stay as built;
#   2. runtime/MANIFEST: every payload file's sha256 and size, after its signature. Its own sha256 names the copy the
#      app makes out of its bundle (Runtime.swift), which checks every file's size against it; the smoke test checks
#      the hashes too;
#   3. the app, with App/Pi.entitlements (ERNDL-1326; required with an identity, optional ad hoc until it exists);
#   4. codesign --verify --deep --strict.
#
#   ./scripts/sign-app.sh <Pi.app> [identity]   identity: "-" (default) signs ad hoc, without the hardened runtime, as
#                                               local builds are; a Developer ID adds --options runtime --timestamp
#
# Nothing in the bundle runs here: CI's sign job runs it on the build job's artifact (ERNDL-1089).
set -euo pipefail
app="$(cd "${1:?usage: sign-app.sh <Pi.app> [identity]}" && pwd)"
identity="${2:--}"
cd "$(dirname "$0")/.."
runtime="$app/Contents/Resources/runtime"
[ -d "$runtime" ] || { echo "sign-app: $runtime is missing (scripts/build-app.sh puts it there)" >&2; exit 1; }
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

sign=(codesign --force --sign "$identity")
if [ "$identity" != "-" ]; then sign+=(--options runtime --timestamp); fi
bundle_id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Contents/Info.plist")"

# The payload's code: path, identifier, required. The identifiers keep a designated requirement from matching another
# app's Node signed by the same team (p2-mac's).
code=(
	"node/bin/node|$bundle_id.node|required"
	"p3/node_modules/@esbuild/darwin-arm64/bin/esbuild|$bundle_id.esbuild|required"
	"p3/node_modules/@earendil-works/pi-env/bin/pi-env-darwin-arm64/pi-env|$bundle_id.pi-env|required"
	"p3/node_modules/@earendil-works/pi-env/bin/pi-env-darwin-x64/pi-env|$bundle_id.pi-env|optional"
)
./scripts/macho.sh "$runtime" >"$work/found"
printf '%s\n' "${code[@]}" | cut -d'|' -f1 | LC_ALL=C sort >"$work/allowed"
unexpected="$(comm -23 "$work/found" "$work/allowed")"
if [ -n "$unexpected" ]; then
	echo "sign-app: Mach-O files the payload must not hold (not on the list of its code):" >&2
	echo "$unexpected" >&2
	exit 1
fi
for entry in "${code[@]}"; do
	IFS='|' read -r path identifier need <<<"$entry"
	if [ ! -f "$runtime/$path" ]; then
		[ "$need" = optional ] && continue
		echo "sign-app: $path is missing" >&2
		exit 1
	fi
	options=(--identifier "$identifier")
	if [ "$path" = node/bin/node ]; then options+=(--entitlements scripts/node.entitlements); fi
	"${sign[@]}" "${options[@]}" "$runtime/$path"
done

# The manifest, one line per payload file in byte order of its path: `<sha256> <size> <path>`. Written outside the
# payload first, so the listing never meets its own output; a path shasum would escape (a backslash or a newline in it)
# fails the hash column's check.
(cd "$runtime" && rm -f MANIFEST && find . -type f -print0 | LC_ALL=C sort -z >"$work/list")
(cd "$runtime" && xargs -0 shasum -a 256 <"$work/list" | cut -c1-64 >"$work/hashes")
(cd "$runtime" && xargs -0 stat -f '%z %N' <"$work/list" | sed 's| \./| |' >"$work/sizes")
if grep -Evq '^[0-9a-f]{64}$' "$work/hashes" || [ "$(wc -l <"$work/hashes")" != "$(wc -l <"$work/sizes")" ]; then
	echo "sign-app: a payload path the manifest cannot hold (a backslash or a newline in it)" >&2
	exit 1
fi
paste -d' ' "$work/hashes" "$work/sizes" >"$runtime/MANIFEST"
chmod 644 "$runtime/MANIFEST"

if [ -f App/Pi.entitlements ]; then
	"${sign[@]}" --entitlements App/Pi.entitlements "$app"
elif [ "$identity" = "-" ]; then
	"${sign[@]}" "$app"
else
	echo "sign-app: App/Pi.entitlements is missing: a release needs the camera and microphone (ERNDL-1326)" >&2
	exit 1
fi
codesign --verify --deep --strict "$app"
echo "signed $app ($identity)"
