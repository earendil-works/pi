#!/bin/bash
# Assembles the payload the app carries (ERNDL-1375) in build/runtime/ from this commit's Pi Roam build, the one the
# command-line install ships too: a folder as `npm run pieces:roam:local` writes it, `manifest.json` and `files/<piece>`
# (apps/roam/docs/install.md, "The pieces", "The build"):
#
#   build.json                    which build this is: the commit, its time (UTC) and Node's version, so a runtime
#                                 copy, named by the manifest's hash, can say which build it holds (ERNDL-1197)
#   node/bin/node, node/LICENSE   the darwin-arm64 Node piece's: the official Node, checked against its pin by the build
#   node/lib/node_modules/npm     that piece's too: the official Node's own npm, which Pi Roam installs plugins with
#   pi-roam/node_modules          the Pi Roam piece's (pi-roam in @earendil-works/pi-roam/dist/pi-roam.js, its dependencies,
#                                 esbuild), its links made what they name: pi-env's bin/ a folder of every pi-env
#                                 piece's daemon (bin/pi-env-<system>/), @esbuild/darwin-arm64's bin/esbuild the Node
#                                 piece's binary; the other platforms' @esbuild packages are left out
#
# Each piece is checked against the manifest (its size and sha256) before it is unpacked, and the manifest must name
# this checkout's commit, from which build-app.sh builds the app around the payload. The Pi Roam piece's launcher,
# bin/pi-roam, is the command-line install's and stays out: the app starts pi-roam.js on its own Node (LocalPi.swift).
# No link ships, as the app's copy takes files only; sign-app.sh checks Node against its pin and writes the manifest
# after signing. The build itself left out what is one platform's or names its build
# folder (apps/roam/scripts/install-pieces.ts). Needs jq.
#
#   ./scripts/payload.sh <build folder>   → build/runtime
set -euo pipefail
unset CDPATH
fail() {
	echo "payload: $*" >&2
	exit 1
}
# A failed run, a wrong call too, leaves no runtime: an older one is gone before anything is checked or resolved, the
# new one is moved in whole at the end.
app="$(cd "$(dirname "$0")/.." && pwd)"
runtime="$app/build/runtime"
rm -rf "$runtime"
# "" too: bash 3.2's `cd ""` stays in the current folder, which may hold a build.
[ $# = 1 ] && [ -n "${1:-}" ] || fail "usage: payload.sh <build folder: manifest.json, files/>"
build="$(cd "$1" 2>/dev/null && pwd -P)" || fail "no build folder $1"
[ -f "$build/manifest.json" ] || fail "no build in $1"
cd "$app"
manifest="$build/manifest.json"
# The build's commit, `-dirty` when it was built from a checkout with changes.
commit="$(jq -r .sha "$manifest")"
[ "${commit%-dirty}" = "$(git rev-parse HEAD)" ] || fail "the build is of $commit, this checkout $(git rev-parse HEAD)"

# The file of the piece at the manifest's path $1 ($system there being $2), checked against the manifest.
checked() {
	local file sha256 size
	read -r file sha256 size < <(jq -r --arg system "${2:-}" "$1 | \"\(.file) \(.sha256) \(.size)\"" "$manifest")
	[[ "$file" =~ ^[A-Za-z0-9._-]+\.tar\.gz$ ]] || fail "the manifest names a piece $file"
	[ "$(wc -c <"$build/files/$file" | tr -d ' ')" = "$size" ] || fail "$file is not $size bytes"
	[ "$(shasum -a 256 "$build/files/$file" | cut -c1-64)" = "$sha256" ] || fail "$file's sha256 is not $sha256"
	echo "$build/files/$file"
}

# The modes the app's copy keeps (folders 755, files 644 or 755), whatever the caller's umask.
umask 022
mkdir -p build
stage="$(mktemp -d build/.payload-XXXXXX)"
trap 'rm -rf "$stage"' EXIT
assembled="$stage/runtime"
mkdir -p "$assembled/node/bin" "$assembled/node/lib/node_modules" "$assembled/pi-roam" "$stage/node" "$stage/pi-roam"
piece="$(checked '.pieces.node["darwin-arm64"]')"
tar -xzf "$piece" -C "$stage/node"
piece="$(checked '.pieces["pi-roam"]')"
tar -xzf "$piece" -C "$stage/pi-roam"
mv "$stage/node/bin/node" "$assembled/node/bin/node"
mv "$stage/node/LICENSE" "$assembled/node/LICENSE"
mv "$stage/node/lib/node_modules/npm" "$assembled/node/lib/node_modules/npm"
mv "$stage/pi-roam/node_modules" "$assembled/pi-roam/node_modules"

# The Pi Roam piece's links, replaced by what they name (`rm` refuses a folder where the piece has a link).
modules="$assembled/pi-roam/node_modules"
rm "$modules/@earendil-works/pi-env/bin"
mkdir "$modules/@earendil-works/pi-env/bin"
for system in $(jq -r '.pieces.piEnv | keys[]' "$manifest"); do
	# shellcheck disable=SC2016 # jq's $system, bound by checked
	piece="$(checked '.pieces.piEnv[$system]' "$system")"
	tar -xzf "$piece" -C "$modules/@earendil-works/pi-env/bin"
done
for platform in "$modules"/@esbuild/*; do
	[ "$platform" = "$modules/@esbuild/darwin-arm64" ] || rm -r "$platform"
done
rm "$modules/@esbuild/darwin-arm64/bin/esbuild"
mv "$stage/node/bin/esbuild" "$modules/@esbuild/darwin-arm64/bin/esbuild"

committed="$(TZ=UTC git log -1 --format=%cd --date=format-local:%Y-%m-%dT%H:%M:%SZ)"
printf '{ "commit": "%s", "committedAt": "%s", "node": "%s" }\n' "$commit" "$committed" \
	"$(jq -r .node "$manifest")" >"$assembled/build.json"
links="$(cd "$assembled" && find . -type l)"
[ -z "$links" ] || fail "links are not shipped:"$'\n'"$links"
mv "$assembled" "$runtime"
echo "$runtime"
