#!/usr/bin/env bash
# Builds the payload the app carries (ERNDL-1375): the Node it runs on and this commit's p4 release, in build/runtime/:
#
#   build.json                    which build this is: the commit, its time (UTC) and Node's version, so a runtime
#                                 copy, named by the manifest's hash, can say which build it holds (ERNDL-1197)
#   node/bin/node, node/LICENSE   the official Node for darwin-arm64, checked against its pinned sha256
#   p4/                           p4's release as an npm user gets it: `npm run release:p4:local`'s isolated install
#                                 (node_modules/@earendil-works/p4/dist/p4.js, its dependencies, esbuild's binary)
#
# The release is built and installed by that Node, so nothing of the builder's Node ends up in it. The checkout is left
# as it was. sign-app.sh writes the manifest after signing.
#
#   ./scripts/payload.sh                 → build/runtime
#
# Environment (optional):
#   P4_MAC_RELEASE_DIR   where release:p4:local builds, kept afterwards (outside the repository; one build at a time;
#                        default: a folder of this run's own in $TMPDIR, removed at the end)
set -euo pipefail
cd "$(dirname "$0")/.."
root="$(cd ../.. && pwd)"

NODE_VERSION=v26.13.1
NODE_SHA256=af6202f5370a3a5209e85dc543758dfd9f44c8726626a236730cd603a67a8559

runtime="$PWD/build/runtime"
cache="$PWD/build/cache"
# A release folder of this run's own (release:p4:local empties a folder it made before): two worktrees building at
# once would otherwise package each other's p4. P4_MAC_RELEASE_DIR keeps it, for one build at a time.
if [ -n "${P4_MAC_RELEASE_DIR:-}" ]; then
	release="$P4_MAC_RELEASE_DIR"
else
	release="$(mktemp -d "${TMPDIR:-/tmp}/p4-mac-release-XXXXXX")"
	trap 'rm -rf "$release"' EXIT
fi
mkdir -p "$cache"
rm -rf "$runtime"
mkdir -p "$runtime/node/bin"

# Node: the official build, checked against its pinned hash.
archive="$cache/node-$NODE_VERSION-darwin-arm64.tar.xz"
if [ ! -f "$archive" ] || ! echo "$NODE_SHA256  $archive" | shasum -a 256 -c - >/dev/null 2>&1; then
	curl -fsSL -o "$archive" "https://nodejs.org/dist/$NODE_VERSION/node-$NODE_VERSION-darwin-arm64.tar.xz"
	echo "$NODE_SHA256  $archive" | shasum -a 256 -c - >/dev/null
fi
unpacked="$cache/node-$NODE_VERSION-darwin-arm64"
rm -rf "$unpacked"
tar -xf "$archive" -C "$cache"
cp "$unpacked/bin/node" "$runtime/node/bin/node"
cp "$unpacked/LICENSE" "$runtime/node/LICENSE"

# p4's release, built, packed and installed by the pinned Node and its npm. Its release test runs later, against the
# bundle (smoke-app.sh).
(cd "$root" && PATH="$unpacked/bin:$PATH" npm run release:p4:local -- --out "$release" --force --skip-test)
ditto "$release/install" "$runtime/p4"
# npm's links to the packages' commands: nothing runs them, and a link would point outside what the manifest lists.
find "$runtime/p4/node_modules" -name .bin -type d -prune -exec rm -rf {} +

# A build of uncommitted changes says so: release:p4:local builds the working tree, not the commit.
commit="$(git -C "$root" rev-parse HEAD)"
if [ -n "$(git -C "$root" status --porcelain)" ]; then commit="$commit-dirty"; fi
committed="$(TZ=UTC git -C "$root" log -1 --format=%cd --date=format-local:%Y-%m-%dT%H:%M:%SZ)"
printf '{ "commit": "%s", "committedAt": "%s", "node": "%s" }\n' "$commit" "$committed" "$NODE_VERSION" \
	>"$runtime/build.json"

links="$(find "$runtime" -type l)"
if [ -n "$links" ]; then
	echo "payload: links are not shipped:" >&2
	echo "$links" >&2
	exit 1
fi
[ -f "$runtime/p4/node_modules/@earendil-works/p4/dist/p4.js" ] || { echo "payload: p4's command is missing" >&2; exit 1; }
du -sh "$runtime/node" "$runtime/p4" "$runtime/p4/node_modules/@esbuild"
echo "$runtime"
