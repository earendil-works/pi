#!/bin/bash
# Publishes what scripts/appcast.sh made to dl.earendil.com (ERNDL-1384, ERNDL-1608; earendil-pkg's README,
# "dl.earendil.com: desktop apps"), as CI's publish job runs it: each file of <folder>/upload in its order, the new
# DMG and its deltas first (`PUT <channel>/files/<file>?sha=<commit>` with the file's sha256, which dl checks while
# storing), then the feed (`PUT <feed URL>?sha=<commit>`), which dl checks (every enclosure an uploaded file of the
# channel with its length) and which moves the channel. Every request carries a GitHub Actions OIDC token of its own
# for dl's origin as audience (tokens last minutes), so it runs in a job with `id-token: write` only; an answer of
# 5xx, or none, is tried again with a new one (`put`). Then it checks that the channel now has this commit at the
# feed's newest version (another run's newer publish fails it), and that dl serves the feed byte for byte.
#
# A failure before the feed leaves the channel as it was: files no feed lists yet are replaced by a re-run. In a re-run
# after the feed was published, the publish job's channel check (scripts/channel.sh) finds the channel at this run's
# commit and fails, for a person to look.
# scripts/test/publish.sh runs it against a stand-in of dl on the loopback, over http.
#
#   ./scripts/publish.sh <folder> <feed URL> <commit>
set -euo pipefail
unset CDPATH
[ $# = 3 ] || {
	echo "usage: publish.sh <folder> <feed URL> <commit>" >&2
	exit 1
}
fail() {
	echo "publish: $*" >&2
	exit 1
}
folder="$(cd "$1" && pwd)"
feed="$2"
sha="$3"
cd "$(dirname "$0")/.."
[[ "$feed" =~ ^(https?://[^/]+)/.+/[A-Za-z0-9._-]+\.xml$ ]] || fail "$feed is no feed URL"
audience="${BASH_REMATCH[1]}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || fail "$sha is no full commit SHA"
for name in ACTIONS_ID_TOKEN_REQUEST_URL ACTIONS_ID_TOKEN_REQUEST_TOKEN; do
	[ -n "${!name:-}" ] || fail "$name is not set: the job needs id-token: write"
done
archives="$folder/archives"
feed_name="${feed##*/}"
prefix="${feed%/*}/files/"
[ "$(tail -1 "$folder/upload")" = "$feed_name" ] || fail "$folder/upload does not end with the feed"
# The version the channel has once the feed is published: its newest item's (read whole, before any upload).
newest="$(/usr/bin/python3 -I scripts/appcast-feed.py "$archives/$feed_name" | awk -F '\t' 'NR == 1 { print $2 }')"
[[ "$newest" =~ ^[0-9]{12}$ ]] || fail "$archives/$feed_name's newest item has no version"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# A field of the JSON answer $2.
field() { plutil -extract "$1" raw -o - - <<<"$2" 2>/dev/null || true; }

# A fresh OIDC token for dl.
token() {
	local answer value
	answer="$(curl -sSf --max-time 60 -H "Authorization: Bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
		"$ACTIONS_ID_TOKEN_REQUEST_URL&audience=$audience")" || fail "no OIDC token from GitHub"
	value="$(field value "$answer")"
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
		status="$(curl -sS --max-time 900 -o "$work/answer" -w '%{http_code}' -H "Authorization: Bearer $bearer" \
			-H "x-content-sha256: $(shasum -a 256 "$1" | cut -c1-64)" --upload-file "$1" "$2?sha=$sha")" || status=none
		case "$status" in
			2??) cat "$work/answer" && return ;;
			5?? | none) [ "$attempt" = 3 ] || { echo "publish: PUT $2 answered $status; again" >&2 && sleep 10; } ;;
			*) fail "PUT $2: $status $(cat "$work/answer")" ;;
		esac
	done
	fail "PUT $2 answered $status 3 times: $(cat "$work/answer" 2>/dev/null || true)"
}

while IFS= read -r file; do
	[ "$file" != "$feed_name" ] || break
	echo "publish: $file ($(stat -f %z "$archives/$file") bytes)"
	put "$archives/$file" "$prefix$file" >/dev/null
done <"$folder/upload"

answer="$(put "$archives/$feed_name" "$feed")"
[ "$(field sha "$answer")" = "$sha" ] && [ "$(field version "$answer")" = "$newest" ] ||
	fail "the channel has $(field sha "$answer") at $(field version "$answer"), not $sha at $newest: $answer"
curl -sSf --retry 3 --max-time 120 -H 'Cache-Control: no-cache' -o "$work/served.xml" "$feed" ||
	fail "cannot read $feed"
cmp -s "$work/served.xml" "$archives/$feed_name" || fail "$feed is not the feed published"
echo "publish: $feed has $sha, version $newest"
