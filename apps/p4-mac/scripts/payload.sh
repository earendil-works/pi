#!/bin/bash
# Builds the payload the app carries (ERNDL-1375): the Node it runs on and this commit's p4 release, in build/runtime/:
#
#   build.json                    which build this is: the commit, its time (UTC) and Node's version, so a runtime
#                                 copy, named by the manifest's hash, can say which build it holds (ERNDL-1197)
#   node/bin/node, node/LICENSE   the official Node for darwin-arm64, checked against its pinned sha256
#   p4/node_modules               the `node_modules` of `npm run release:p4:local`'s isolated install: p4
#                                 (@earendil-works/p4/dist/p4.js), its dependencies, esbuild's binary, and pi-env with
#                                 every system's daemon (bin/pi-env-<system>/), less npm's `.bin` links and hidden lock
#
# The release is built and installed by that Node, so nothing of the builder's Node ends up in it. The checkout's
# tracked files are left as they were (the release build replaces the ignored `dist/` folders of p4 and the workspace
# packages it builds). Only the install's `node_modules` ships: its `package.json` and lock name this run's temporary
# tarballs, which would change the manifest's key with every build (checked: no file names the release folder). No
# link ships, and p4's command must be there. sign-app.sh writes the manifest after signing.
#
# Needs what the README's "Package" names: the checkout installed, the npm registry, nodejs.org (Node's archive, kept
# in build/cache/) and every system's prebuilt pi-env daemon in packages/env/bin/ (release:p4:local's requirement).
# build.json's commit ends in `-dirty` when `git status` shows anything, untracked files included.
#
#   ./scripts/payload.sh                 → build/runtime
#
# Environment (optional):
#   P4_MAC_RELEASE_DIR   where release:p4:local builds, kept afterwards (an absolute path outside the repository; one
#                        build at a time; default: a folder of this run's own in $TMPDIR, removed at the end)
set -euo pipefail
case "${P4_MAC_RELEASE_DIR:-/}" in
	/*) ;;
	*) echo "payload: P4_MAC_RELEASE_DIR must be an absolute path" >&2 && exit 1 ;;
esac
cd "$(dirname "$0")/.."
scripts="$PWD/scripts"
root="$(cd ../.. && pwd)"
source scripts/pins/pins.env
# The daemons release:p4:local will ship, checked before anything is built (sign-app.sh checks the payload's again).
[ "$(./scripts/pi-env-daemons.sh "$root/packages/env")" = \
	"$(grep -v -e '^#' -e '^version ' scripts/pins/pi-env-daemons.txt)" ] ||
	{
		echo "payload: packages/env/bin is not the daemons scripts/pins/pi-env-daemons.txt pins (README: Package)" >&2
		exit 1
	}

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
if [ ! -f "$archive" ] || ! echo "$NODE_ARCHIVE_SHA256  $archive" | shasum -a 256 -c - >/dev/null 2>&1; then
	curl -fsSL --max-time 600 -o "$archive" "https://nodejs.org/dist/$NODE_VERSION/node-$NODE_VERSION-darwin-arm64.tar.xz"
	echo "$NODE_ARCHIVE_SHA256  $archive" | shasum -a 256 -c - >/dev/null
fi
unpacked="$cache/node-$NODE_VERSION-darwin-arm64"
rm -rf "$unpacked"
tar -xf "$archive" -C "$cache"
echo "$NODE_BINARY_SHA256  $unpacked/bin/node" | shasum -a 256 -c - >/dev/null
cp "$unpacked/bin/node" "$runtime/node/bin/node"
cp "$unpacked/LICENSE" "$runtime/node/LICENSE"

# p4's release, built, packed and installed by the pinned Node and its npm. Its release test runs later, against the
# bundle (smoke-app.sh).
# Killed with what it started after 30 minutes (scripts/bounded): a build that hangs fails the payload.
(cd "$root" && PATH="$unpacked/bin:$PATH" "$scripts/bounded" 1800 \
	npm run release:p4:local -- --out "$release" --force --skip-test)
mkdir "$runtime/p4"
ditto "$release/install/node_modules" "$runtime/p4/node_modules"
# npm's links to the packages' commands: nothing runs them, and a link would point outside what the manifest lists.
find "$runtime/p4/node_modules" -name .bin -type d -prune -exec rm -rf {} +

# A build of uncommitted changes says so: release:p4:local builds the working tree, not the commit.
commit="$(git -C "$root" rev-parse HEAD)"
# Its own command, so a failed `git status` fails the build instead of reading as a clean checkout.
changes="$(git -C "$root" status --porcelain --untracked-files=normal)"
if [ -n "$changes" ]; then commit="$commit-dirty"; fi
committed="$(TZ=UTC git -C "$root" log -1 --format=%cd --date=format-local:%Y-%m-%dT%H:%M:%SZ)"
printf '{ "commit": "%s", "committedAt": "%s", "node": "%s" }\n' "$commit" "$committed" "$NODE_VERSION" \
	>"$runtime/build.json"

# npm's hidden lock names the tarballs too.
rm -f "$runtime/p4/node_modules/.package-lock.json"
if grep -rqF -e "$release" -e "$(cd "$release" && pwd -P)" "$runtime/p4"; then
	echo "payload: the install names this build's release folder ($release)" >&2
	exit 1
fi

links="$(find "$runtime" -type l)"
if [ -n "$links" ]; then
	echo "payload: links are not shipped:" >&2
	echo "$links" >&2
	exit 1
fi
[ -f "$runtime/p4/node_modules/@earendil-works/p4/dist/p4.js" ] ||
	{
		echo "payload: p4's command is missing" >&2
		exit 1
	}
du -sh "$runtime/node" "$runtime/p4" "$runtime/p4/node_modules/@esbuild"
echo "$runtime"
