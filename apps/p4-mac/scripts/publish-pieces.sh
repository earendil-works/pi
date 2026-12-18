#!/bin/bash
# Publishes the command-line install's pieces (apps/p4/docs/install.md; earendil-pkg's README, "Pi Roam manifests") to
# dl.earendil.com, as CI's publish-roam job runs it, from a folder `npm run pieces:p4:local` wrote (`manifest.json`,
# `files/<file>`): first it checks that the manifest is this commit's and every piece it names is in the folder with
# its size and sha256, then it uploads each piece (`PUT <channel>/files/<file>?sha=<commit>` with the file's sha256,
# which dl checks while storing; a piece the published manifest lists already answers 200 without its body read), then
# the manifest (`PUT <manifest URL>?sha=<commit>`), which dl checks (every piece an uploaded file of the channel with
# its size and sha256, the layout the installer reads) and which moves the channel. Then it checks that the channel has
# this commit at the manifest's build (another run's newer publish fails it), and that dl serves the manifest byte for
# byte. Requests as scripts/publish.sh makes them, the Mac app's: each with a GitHub Actions OIDC token of its own for
# dl's origin, so it runs in a job with `id-token: write` only; an answer of 5xx, or none, is tried again with a new
# one. A sibling of publish.sh, not a mode of it: that one publishes an appcast on macOS (plutil, stat -f), this one a
# manifest on any runner (jq), and the Mac app's signed path stays as it was.
# scripts/test/publish-pieces.sh runs it against a stand-in of dl on the loopback, over http.
#
#   ./scripts/publish-pieces.sh <folder> <manifest URL> <commit>
set -euo pipefail
unset CDPATH
[ $# = 3 ] || {
	echo "usage: publish-pieces.sh <folder> <manifest URL> <commit>" >&2
	exit 1
}
fail() {
	echo "publish-pieces: $*" >&2
	exit 1
}
folder="$(cd "$1" && pwd)"
manifest_url="$2"
sha="$3"
[[ "$manifest_url" =~ ^(https?://[^/]+)/.+/manifest\.json$ ]] || fail "$manifest_url is no manifest URL"
audience="${BASH_REMATCH[1]}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || fail "$sha is no full commit SHA"
for name in ACTIONS_ID_TOKEN_REQUEST_URL ACTIONS_ID_TOKEN_REQUEST_TOKEN; do
	[ -n "${!name:-}" ] || fail "$name is not set: the job needs id-token: write"
done
manifest="$folder/manifest.json"
prefix="${manifest_url%/*}/files/"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# The manifest is this commit's, and names its build: the channel's version once it is published.
[ "$(jq -r .sha "$manifest")" = "$sha" ] || fail "$manifest is not $sha's: $(jq -r .sha "$manifest")"
build="$(jq -r .build "$manifest")"
[[ "$build" =~ ^[0-9]{12}$ ]] || fail "$manifest names no build: $build"
# Every piece, `<file> <sha256> <size>` per line: the Pi Roam piece, then each system's Node and pi-env pieces. The
# Pi Roam piece is `pieces.p4` in a manifest of format 1: CI runs this script of the workflow's revision on the build of
# the commit it picked, which may be older than the piece's renaming (format 2).
jq -r '[.pieces["pi-roam"] // .pieces.p4] + [.pieces.node[]] + [.pieces.piEnv[]] | .[] | "\(.file) \(.sha256) \(.size)"' "$manifest" \
	>"$work/pieces"
while read -r file hash size; do
	[[ "$file" =~ ^[A-Za-z0-9._-]+\.tar\.gz$ ]] || fail "$manifest names a piece $file"
	[ -f "$folder/files/$file" ] || fail "$file is not in $folder/files"
	[ "$(wc -c <"$folder/files/$file" | tr -d ' ')" = "$size" ] || fail "$file is not $size bytes"
	[ "$(shasum -a 256 "$folder/files/$file" | cut -c1-64)" = "$hash" ] || fail "$file's sha256 is not $hash"
done <"$work/pieces"

# A fresh OIDC token for dl.
token() {
	local value
	value="$(curl -sSf --max-time 60 -H "Authorization: Bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
		"$ACTIONS_ID_TOKEN_REQUEST_URL&audience=$audience" | jq -r '.value // empty')" || fail "no OIDC token from GitHub"
	[ -n "$value" ] || fail "no OIDC token from GitHub"
	echo "$value"
}

# PUTs file $1 to URL $2 and prints dl's answer. Each attempt has a token and an answer of its own; an answer of 5xx
# or none (a lost connection, also one lost after dl stored the file or moved the channel, which the same request
# again confirms) is tried again, 3 attempts 10 s apart; any other failure fails at once with dl's answer.
put() {
	local attempt bearer status
	for attempt in 1 2 3; do
		bearer="$(token)"
		rm -f "$work/answer"
		status="$(curl -sS --max-time 900 -A 'pi-release/publish-pieces' -o "$work/answer" -w '%{http_code}' \
			-H "Authorization: Bearer $bearer" \
			-H "x-content-sha256: $(shasum -a 256 "$1" | cut -c1-64)" --upload-file "$1" "$2?sha=$sha")" || status=none
		case "$status" in
			2??) cat "$work/answer" && return ;;
			5?? | none) [ "$attempt" = 3 ] || { echo "publish-pieces: PUT $2 answered $status; again" >&2 && sleep 10; } ;;
			*) fail "PUT $2: $status $(cat "$work/answer")" ;;
		esac
	done
	fail "PUT $2 answered $status 3 times: $(cat "$work/answer" 2>/dev/null || true)"
}

while read -r file _ size; do
	echo "publish-pieces: $file ($size bytes)"
	put "$folder/files/$file" "$prefix$file" >/dev/null
done <"$work/pieces"

answer="$(put "$manifest" "$manifest_url")"
[ "$(jq -r .sha <<<"$answer")" = "$sha" ] && [ "$(jq -r .version <<<"$answer")" = "$build" ] ||
	fail "the channel has $(jq -r .sha <<<"$answer") at $(jq -r .version <<<"$answer"), not $sha at $build: $answer"
curl -sSf --retry 3 --max-time 120 -A 'pi-release/publish-pieces' -H 'Cache-Control: no-cache' \
	-o "$work/served.json" "$manifest_url" || fail "cannot read $manifest_url"
cmp -s "$work/served.json" "$manifest" || fail "$manifest_url is not the manifest published"
echo "publish-pieces: $manifest_url has $sha, build $build"
