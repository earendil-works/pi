#!/bin/bash
# Gets Sparkle's command-line tools for CI's publish-app job (ERNDL-1384): the Swift package artifact of the Sparkle
# version scripts/pins/pins.env pins, downloaded from Sparkle's GitHub release, checked against the pinned sha256 before
# anything in it is read, and its bin/ unpacked into <folder> (which must not exist, and exists only once all of this
# succeeded). Prints <folder>/bin.
#
#   ./scripts/sparkle-tools.sh <folder>
set -euo pipefail
unset CDPATH
[ $# = 1 ] || {
	echo "usage: sparkle-tools.sh <folder>" >&2
	exit 1
}
fail() {
	echo "sparkle-tools: $*" >&2
	exit 1
}
[ ! -e "$1" ] || fail "$1 exists"
parent="$(cd "$(dirname "$1")" && pwd)" || fail "$(dirname "$1") is no folder"
target="$parent/$(basename "$1")"
cd "$(dirname "$0")/.."
source scripts/pins/pins.env
# Made beside <folder> (on its volume, so the last step is a rename).
folder="$(mktemp -d "$target.XXXXXX")"
trap 'rm -rf "$folder"' EXIT
release="https://github.com/sparkle-project/Sparkle/releases/download/$SPARKLE_VERSION"
url="$release/Sparkle-for-Swift-Package-Manager.zip"
zip="$folder/sparkle.zip"
curl -sSfL --retry 3 --max-time 300 -o "$zip" "$url" || fail "cannot download $url"
echo "$SPARKLE_ARTIFACT_SHA256  $zip" | shasum -a 256 -c --status - ||
	fail "$url is not the artifact with sha256 $SPARKLE_ARTIFACT_SHA256 (scripts/pins/pins.env)"
unzip -q "$zip" 'bin/*' -x 'bin/old_dsa_scripts/*' -d "$folder"
rm "$zip"
for tool in generate_appcast sign_update BinaryDelta; do
	[ -x "$folder/bin/$tool" ] || fail "the artifact has no bin/$tool"
done
mv "$folder" "$target"
trap - EXIT
echo "$target/bin"
