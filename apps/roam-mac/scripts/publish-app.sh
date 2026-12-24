#!/bin/bash
# Publishes what scripts/appcast.sh made to dl.earendil.com (ERNDL-1384, ERNDL-1608; earendil-pkg's README,
# "dl.earendil.com: desktop apps"), as CI's publish-app job runs it: each file of <folder>/upload in its order, the new
# DMG and its deltas first (`PUT <channel>/files/<file>?sha=<commit>` with the file's sha256, which dl checks while
# storing; a file over 64 MiB in parts, `put_parts`, as no request body may pass the earendil.com zone's 100 MB), then
# the feed (`PUT <feed URL>?sha=<commit>`), which dl checks (every enclosure an uploaded file of the channel with its
# length) and which moves the channel. Its requests are scripts/dl-request.sh's: each with a GitHub Actions OIDC token
# of its own for dl's origin, so it runs in a job with `id-token: write` only; an answer of 5xx, or none, is tried again
# with a new one. Then it checks that the channel now has this commit at the feed's newest version (another run's newer
# publish fails it), and that dl serves the feed byte for byte.
#
# A failure before the feed leaves the channel as it was: files no feed lists yet are replaced by a re-run. In a re-run
# after the feed was published, the publish-app job's channel check (scripts/channel.sh) finds the channel at this run's
# commit and fails, for a person to look.
# scripts/test/publish-app.sh runs it against a stand-in of dl on the loopback, over http.
#
#   ./scripts/publish-app.sh <folder> <feed URL> <commit>
set -euo pipefail
unset CDPATH
[ $# = 3 ] || {
	echo "usage: publish-app.sh <folder> <feed URL> <commit>" >&2
	exit 1
}
fail() {
	echo "publish-app: $*" >&2
	exit 1
}
folder="$(cd "$1" && pwd)"
feed="$2"
sha="$3"
cd "$(dirname "$0")/.."
source scripts/dl-request.sh
agent=pi-release/publish
[[ "$feed" =~ ^(https?://[^/]+)/.+/[A-Za-z0-9._-]+\.xml$ ]] || fail "$feed is no feed URL"
audience="${BASH_REMATCH[1]}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || fail "$sha is no full commit SHA"
check_token_request
archives="$folder/archives"
feed_name="${feed##*/}"
prefix="${feed%/*}/files/"
[ "$(tail -1 "$folder/upload")" = "$feed_name" ] || fail "$folder/upload does not end with the feed"
# The version the channel has once the feed is published: its newest item's (read whole, before any upload).
newest="$(/usr/bin/python3 -I scripts/appcast-feed.py "$archives/$feed_name" | awk -F '\t' 'NR == 1 { print $2 }')"
[[ "$newest" =~ ^[0-9]{12}$ ]] || fail "$archives/$feed_name's newest item has no version"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# A file larger than this goes up in parts (earendil-pkg's README, "Large files, in parts"): 64 MiB, dl's part size.
parts_above=67108864

# Uploads file $1 to URL $2 in parts: declares its size and sha256 (`POST <URL>?uploads&size=&sha=`), PUTs each part
# dl's answer asks for (`?uploadId=&partNumber=`), then completes it with their etags (`POST <URL>?uploadId=`), which
# stores the file if the parts make up that sha256. Each request is dl-request.sh's, tried again as it says; a complete
# tried again is safe. A file the published feed lists with this sha256 already needs no parts. An upload this leaves
# behind, failing, dl drops after a day.
put_parts() {
	local file="$1" url="$2" size hash answer id part_size parts n etag
	size="$(stat -f %z "$file")"
	hash="$(shasum -a 256 "$file" | cut -c1-64)"
	answer="$(request POST "$url?uploads&size=$size&sha=$sha" "" "x-content-sha256: $hash")"
	[ "$(field existing "$answer")" != true ] || return 0
	id="$(field uploadId "$answer")"
	part_size="$(field partSize "$answer")"
	parts="$(field parts "$answer")"
	[ -n "$id" ] && [[ "$part_size" =~ ^[1-9][0-9]*$ ]] && [[ "$parts" =~ ^[1-9][0-9]*$ ]] ||
		fail "POST $url?uploads: no upload in its answer: $answer"
	id="$(/usr/bin/python3 -I -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$id")"
	printf '{"parts": [' >"$work/parts.json"
	for ((n = 1; n <= parts; n++)); do
		dd if="$file" of="$work/part" bs="$part_size" skip=$((n - 1)) count=1 2>/dev/null
		answer="$(request PUT "$url?uploadId=$id&partNumber=$n" "$work/part")"
		etag="$(field etag "$answer")"
		# dl's answer, written into JSON as it is.
		[[ "$etag" =~ ^[A-Za-z0-9._-]{1,200}$ ]] || fail "PUT part $n of $url: no etag in its answer: $answer"
		[ "$n" = 1 ] || printf ', ' >>"$work/parts.json"
		printf '{"partNumber": %d, "etag": "%s"}' "$n" "$etag" >>"$work/parts.json"
	done
	printf ']}\n' >>"$work/parts.json"
	request POST "$url?uploadId=$id" "$work/parts.json" "x-content-sha256: $hash" >/dev/null
}

while IFS= read -r file; do
	[ "$file" != "$feed_name" ] || break
	size="$(stat -f %z "$archives/$file")"
	echo "publish-app: $file ($size bytes)"
	if [ "$size" -gt "$parts_above" ]; then
		put_parts "$archives/$file" "$prefix$file"
	else
		put "$archives/$file" "$prefix$file" >/dev/null
	fi
done <"$folder/upload"

answer="$(put "$archives/$feed_name" "$feed")"
[ "$(field sha "$answer")" = "$sha" ] && [ "$(field version "$answer")" = "$newest" ] ||
	fail "the channel has $(field sha "$answer") at $(field version "$answer"), not $sha at $newest: $answer"
curl -sSf --retry 3 --max-time 120 -A "$agent" -H 'Cache-Control: no-cache' \
	-o "$work/served.xml" "$feed" || fail "cannot read $feed"
cmp -s "$work/served.xml" "$archives/$feed_name" || fail "$feed is not the feed published"
echo "publish-app: $feed has $sha, version $newest"
