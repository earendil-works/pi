#!/usr/bin/env bash
# Builds the payload the app carries (ERNDL-1375): the Node it runs on and this commit's p3 release, in build/runtime/:
#
#   node/bin/node, node/LICENSE   the official Node for darwin-arm64, checked against its pinned sha256
#   p3/                           p3's release as an npm user gets it: `npm run release:p3:local`'s isolated install
#                                 (node_modules/@earendil-works/p3/dist/p3.js, its dependencies, esbuild's binary,
#                                 pi-env with its daemons)
#
# The release is built and installed by that Node, so nothing of the builder's Node ends up in it. pi-env's daemons:
# this Mac's, built from the checkout; PI_ENV_DAEMONS names a folder of `pi-env-<platform>-<arch>/` folders (CI: the
# artifacts of env-daemons.yml) that go into the release beside it. sign-app.sh writes the manifest after signing.
#
#   ./scripts/payload.sh                 → build/runtime
#
# Environment (optional):
#   P3_MAC_RELEASE_DIR   where release:p3:local builds (outside the repository; default: $TMPDIR/p3-mac-release)
#   PI_ENV_DAEMONS       a folder of pi-env-<platform>-<arch>/pi-env[.exe] to ship beside this Mac's daemon
set -euo pipefail
cd "$(dirname "$0")/.."
root="$(cd ../.. && pwd)"

NODE_VERSION=v26.13.1
NODE_SHA256=af6202f5370a3a5209e85dc543758dfd9f44c8726626a236730cd603a67a8559

runtime="$PWD/build/runtime"
cache="$PWD/build/cache"
release="${P3_MAC_RELEASE_DIR:-${TMPDIR:-/tmp}/p3-mac-release}"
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

# The other systems' daemons go into pi-env's package before it is packed; release:p3:local adds this Mac's own.
if [ -n "${PI_ENV_DAEMONS:-}" ]; then
	for daemon in "$PI_ENV_DAEMONS"/pi-env-*; do
		[ -d "$daemon" ] || continue
		rm -rf "$root/packages/env/bin/$(basename "$daemon")"
		mkdir -p "$root/packages/env/bin"
		cp -R "$daemon" "$root/packages/env/bin/"
	done
fi

# p3's release, built, packed and installed by the pinned Node and its npm. Its release test runs later, against the
# bundle (smoke-app.sh).
(cd "$root" && PATH="$unpacked/bin:$PATH" npm run release:p3:local -- --out "$release" --force --skip-test)
ditto "$release/install" "$runtime/p3"
# npm's links to the packages' commands: nothing runs them, and a link would point outside what the manifest lists.
rm -rf "$runtime/p3/node_modules/.bin"
find "$runtime/p3/node_modules" -name .bin -type d -prune -exec rm -rf {} +

links="$(find "$runtime" -type l)"
if [ -n "$links" ]; then
	echo "payload: links are not shipped:" >&2
	echo "$links" >&2
	exit 1
fi
for required in p3/node_modules/@earendil-works/p3/dist/p3.js \
	p3/node_modules/@earendil-works/pi-env/bin/pi-env-darwin-arm64/pi-env; do
	[ -f "$runtime/$required" ] || { echo "payload: $required is missing" >&2; exit 1; }
done
du -sh "$runtime/node" "$runtime/p3"
echo "$runtime"
