#!/usr/bin/env bash
# Builds the payload the app carries (ERNDL-1375): the Node it runs on and this commit's p3 release, in build/runtime/:
#
#   build.json                    which build this is: the commit, its time (UTC) and Node's version, so a runtime
#                                 copy, named by the manifest's hash, can say which build it holds (ERNDL-1197)
#   node/bin/node, node/LICENSE   the official Node for darwin-arm64, checked against its pinned sha256
#   p3/                           p3's release as an npm user gets it: `npm run release:p3:local`'s isolated install
#                                 (node_modules/@earendil-works/p3/dist/p3.js, its dependencies, esbuild's binary,
#                                 pi-env with its daemons)
#
# The release is built and installed by that Node, so nothing of the builder's Node ends up in it. pi-env's daemons:
# this Mac's, built from the checkout by release:p3:local; with PI_ENV_DAEMONS (CI: the artifacts of env-daemons.yml,
# folders `pi-env-<platform>-<arch>/`) each of the other seven systems' beside it in the payload, where a published
# pi-env has them, all required. The checkout is left as it was. sign-app.sh writes the manifest after signing.
#
#   ./scripts/payload.sh                 → build/runtime
#
# Environment (optional):
#   P3_MAC_RELEASE_DIR   where release:p3:local builds, kept afterwards (outside the repository; one build at a time;
#                        default: a folder of this run's own in $TMPDIR, removed at the end)
#   PI_ENV_DAEMONS       a folder of pi-env-<platform>-<arch>/pi-env[.exe] to ship beside this Mac's daemon
set -euo pipefail
cd "$(dirname "$0")/.."
root="$(cd ../.. && pwd)"

NODE_VERSION=v26.13.1
NODE_SHA256=af6202f5370a3a5209e85dc543758dfd9f44c8726626a236730cd603a67a8559

# With PI_ENV_DAEMONS, every other system env-daemons.yml builds, each its daemon itself, checked before anything is
# built: a download that missed one would leave the Pi without hands there. This Mac's own stays the one
# release:p3:local builds from this commit.
systems=(linux-x64 linux-arm64 android-arm64 android-x64 darwin-x64 windows-x64 windows-arm64)
daemon() { case "$1" in windows-*) echo pi-env.exe ;; *) echo pi-env ;; esac; }
if [ -n "${PI_ENV_DAEMONS:-}" ]; then
	for system in "${systems[@]}"; do
		[ -f "$PI_ENV_DAEMONS/pi-env-$system/$(daemon "$system")" ] ||
			{ echo "payload: PI_ENV_DAEMONS lacks pi-env-$system/$(daemon "$system")" >&2; exit 1; }
	done
fi

runtime="$PWD/build/runtime"
cache="$PWD/build/cache"
# A release folder of this run's own (release:p3:local empties a folder it made before): two worktrees building at
# once would otherwise package each other's p3. P3_MAC_RELEASE_DIR keeps it, for one build at a time.
if [ -n "${P3_MAC_RELEASE_DIR:-}" ]; then
	release="$P3_MAC_RELEASE_DIR"
else
	release="$(mktemp -d "${TMPDIR:-/tmp}/p3-mac-release-XXXXXX")"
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

# p3's release, built, packed and installed by the pinned Node and its npm. Its release test runs later, against the
# bundle (smoke-app.sh).
(cd "$root" && PATH="$unpacked/bin:$PATH" npm run release:p3:local -- --out "$release" --force --skip-test)
ditto "$release/install" "$runtime/p3"
# npm's links to the packages' commands: nothing runs them, and a link would point outside what the manifest lists.
find "$runtime/p3/node_modules" -name .bin -type d -prune -exec rm -rf {} +

daemons="$runtime/p3/node_modules/@earendil-works/pi-env/bin"
required=(p3/node_modules/@earendil-works/p3/dist/p3.js
	p3/node_modules/@earendil-works/pi-env/bin/pi-env-darwin-arm64/pi-env)
# Only this Mac's daemon came from this commit: any other in pi-env's package is an older build's, left in the
# checkout's packages/env/bin.
find "$daemons" -mindepth 1 -maxdepth 1 ! -name pi-env-darwin-arm64 -exec rm -rf {} +
if [ -n "${PI_ENV_DAEMONS:-}" ]; then
	for system in "${systems[@]}"; do
		mkdir -p "$daemons/pi-env-$system"
		cp "$PI_ENV_DAEMONS/pi-env-$system/$(daemon "$system")" "$daemons/pi-env-$system/"
		required+=("p3/node_modules/@earendil-works/pi-env/bin/pi-env-$system/$(daemon "$system")")
	done
fi

# A build of uncommitted changes says so: release:p3:local builds the working tree, not the commit.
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
for path in "${required[@]}"; do
	[ -f "$runtime/$path" ] || { echo "payload: $path is missing" >&2; exit 1; }
done
du -sh "$runtime/node" "$runtime/p3" "$runtime/p3/node_modules/@esbuild" "$daemons"
echo "$runtime"
