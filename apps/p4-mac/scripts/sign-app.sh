#!/usr/bin/env bash
# Signs Pi.app with its payload from the innermost code outwards (ERNDL-1375), then writes the payload's manifest and
# signs the app, which seals it:
#
#   1. every Mach-O file under Contents/Resources/runtime: Node with node.entitlements (V8's JIT under the hardened
#      runtime), esbuild, pi-env's darwin daemons. Other systems' daemons (ELF, PE) are data to macOS and stay as built;
#   2. runtime/MANIFEST: every payload file's sha256 and size, after its signature. Its own sha256 names the copy the
#      app makes out of its bundle (Runtime.swift), which checks every file's size against it; the smoke test checks
#      the hashes too;
#   3. the app, with App/Pi.entitlements when the project has one (ERNDL-1326);
#   4. codesign --verify --deep --strict.
#
#   ./scripts/sign-app.sh <Pi.app> [identity]   identity: "-" (default) signs ad hoc, without the hardened runtime, as
#                                               local builds are; a Developer ID adds --options runtime --timestamp
#
# Nothing in the bundle runs here: CI's sign job runs it on the build job's artifact (ERNDL-1089).
set -euo pipefail
cd "$(dirname "$0")/.."
app="$(cd "${1:?usage: sign-app.sh <Pi.app> [identity]}" && pwd)"
identity="${2:--}"
runtime="$app/Contents/Resources/runtime"
[ -d "$runtime" ] || { echo "sign-app: $runtime is missing (scripts/package-app.sh puts it there)" >&2; exit 1; }

sign=(codesign --force --sign "$identity")
if [ "$identity" != "-" ]; then sign+=(--options runtime --timestamp); fi

find "$runtime" -type f -perm -u+x -print0 |
	while IFS= read -r -d '' file; do
		file -b "$file" | grep -q '^Mach-O' || continue
		if [ "$file" = "$runtime/node/bin/node" ]; then
			"${sign[@]}" --entitlements scripts/node.entitlements "$file"
		else
			"${sign[@]}" "$file"
		fi
	done
# A Mach-O file that is not executable (a .node addon, a .dylib) would be missed above: there is none, and the
# payload must not grow one unnoticed.
unsigned="$(find "$runtime" -type f ! -perm -u+x \( -name '*.node' -o -name '*.dylib' \))"
if [ -n "$unsigned" ]; then
	echo "sign-app: native code that is not executable, add it to the signing: $unsigned" >&2
	exit 1
fi

# The manifest, one line per payload file in byte order of its path: `<sha256> <size> <path>`. Written outside the
# payload first, so the listing never meets its own output; a path shasum would escape (a backslash or a newline in it)
# fails the hash column's check.
work="$(mktemp -d)"
(cd "$runtime" && rm -f MANIFEST && find . -type f -print0 | LC_ALL=C sort -z >"$work/list")
(cd "$runtime" && xargs -0 shasum -a 256 <"$work/list" | cut -c1-64 >"$work/hashes")
(cd "$runtime" && xargs -0 stat -f '%z %N' <"$work/list" | sed 's| \./| |' >"$work/sizes")
if grep -Evq '^[0-9a-f]{64}$' "$work/hashes" || [ "$(wc -l <"$work/hashes")" != "$(wc -l <"$work/sizes")" ]; then
	echo "sign-app: a payload path the manifest cannot hold (a backslash or a newline in it)" >&2
	exit 1
fi
paste -d' ' "$work/hashes" "$work/sizes" >"$runtime/MANIFEST"
chmod 644 "$runtime/MANIFEST"
rm -rf "$work"

if [ -f App/Pi.entitlements ]; then
	"${sign[@]}" --entitlements App/Pi.entitlements "$app"
else
	"${sign[@]}" "$app"
fi
codesign --verify --deep --strict "$app"
echo "signed $app ($identity)"
