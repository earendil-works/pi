#!/bin/bash
# Publishes the command-line install's pieces (apps/roam/docs/install.md; earendil-pkg's README, "Pi Roam manifests") to
# dl.earendil.com, as CI's publish-cli job runs it, from a folder `npm run pieces:roam:local` wrote (`manifest.json`,
# `files/<file>`): first it checks that the manifest is this commit's, of format 2, and every piece it names is in the
# folder with its size and sha256, then it uploads each piece (`PUT <channel>/files/<file>?sha=<commit>` with its
# sha256, which dl checks while storing; a piece the published manifest lists already answers 200 without its body
# read), then the manifest (`PUT <manifest URL>?sha=<commit>`), which dl checks (every piece an uploaded file of the
# channel with its size and sha256, the layout the installer reads) and which moves the channel. Then it checks that the
# channel has this commit at the manifest's build (another run's newer publish fails it), and that dl serves the
# manifest byte for byte. Its requests are scripts/dl-request.sh's, as publish-app.sh's: each with a GitHub Actions
# OIDC token of its own for dl's origin, so it runs in a job with `id-token: write` only; an answer of 5xx, or none, is
# tried again with a new one. A sibling of publish-app.sh, not a mode of it: that one publishes an appcast on macOS
# (stat -f, /usr/bin/python3), this one a manifest on any runner (jq).
# scripts/test/publish-cli.sh runs it against a stand-in of dl on the loopback, over http.
#
#   ./scripts/publish-cli.sh <folder> <manifest URL> <commit>
set -euo pipefail
unset CDPATH
[ $# = 3 ] || {
	echo "usage: publish-cli.sh <folder> <manifest URL> <commit>" >&2
	exit 1
}
fail() {
	echo "publish-cli: $*" >&2
	exit 1
}
source "$(dirname "$0")/dl-request.sh"
agent=pi-release/publish-cli
folder="$(cd "$1" && pwd)"
manifest_url="$2"
sha="$3"
[[ "$manifest_url" =~ ^(https?://[^/]+)/.+/manifest\.json$ ]] || fail "$manifest_url is no manifest URL"
audience="${BASH_REMATCH[1]}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || fail "$sha is no full commit SHA"
check_token_request
manifest="$folder/manifest.json"
prefix="${manifest_url%/*}/files/"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# The manifest is this commit's, of the format this script reads, and names its build: the channel's version once it
# is published.
[ "$(jq -r .sha "$manifest")" = "$sha" ] || fail "$manifest is not $sha's: $(jq -r .sha "$manifest")"
# The raw JSON: `jq -r` would print the string "2" as the number 2.
format="$(jq -c .format "$manifest")"
[ "$format" = 2 ] || fail "$manifest is of format $format, not 2"
build="$(jq -r .build "$manifest")"
[[ "$build" =~ ^[0-9]{12}$ ]] || fail "$manifest names no build: $build"
# Every piece, `<file> <sha256> <size>` per line: the Pi Roam piece, then each system's Node and pi-env pieces.
jq -r '[.pieces["pi-roam"]] + [.pieces.node[]] + [.pieces.piEnv[]] | .[] | "\(.file) \(.sha256) \(.size)"' "$manifest" \
	>"$work/pieces"
while read -r file hash size; do
	[[ "$file" =~ ^[A-Za-z0-9._-]+\.tar\.gz$ ]] || fail "$manifest names a piece $file"
	[ -f "$folder/files/$file" ] || fail "$file is not in $folder/files"
	[ "$(wc -c <"$folder/files/$file" | tr -d ' ')" = "$size" ] || fail "$file is not $size bytes"
	[ "$(shasum -a 256 "$folder/files/$file" | cut -c1-64)" = "$hash" ] || fail "$file's sha256 is not $hash"
done <"$work/pieces"

while read -r file _ size; do
	echo "publish-cli: $file ($size bytes)"
	put "$folder/files/$file" "$prefix$file" >/dev/null
done <"$work/pieces"

answer="$(put "$manifest" "$manifest_url")"
[ "$(jq -r .sha <<<"$answer")" = "$sha" ] && [ "$(jq -r .version <<<"$answer")" = "$build" ] ||
	fail "the channel has $(jq -r .sha <<<"$answer") at $(jq -r .version <<<"$answer"), not $sha at $build: $answer"
curl -sSf --retry 3 --max-time 120 -A "$agent" -H 'Cache-Control: no-cache' \
	-o "$work/served.json" "$manifest_url" || fail "cannot read $manifest_url"
cmp -s "$work/served.json" "$manifest" || fail "$manifest_url is not the manifest published"
echo "publish-cli: $manifest_url has $sha, build $build"
