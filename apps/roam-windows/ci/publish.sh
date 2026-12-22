#!/usr/bin/env bash
# Publishes a verified bundle and its channel's App Installer file to dl.earendil.com (ERNDL-1710, ERNDL-1608;
# earendil-works/pkg's README, "dl.earendil.com: desktop apps"), as pi-roam-windows-release.yml's publish job runs it:
# the bundle first (`PUT <channel>/files/<bundle>?sha=<commit>` with its sha256, which dl checks while storing), then
# the file (`PUT <feed URL>?sha=<commit>`), which dl checks (its own Uri the feed's, the MainBundle an uploaded file of
# the channel) and which moves the channel. Every request carries a GitHub Actions OIDC token of its own for dl's origin
# as audience (tokens last minutes), so it runs in a job with `id-token: write` only; an answer of 5xx, or none, is
# tried again with a new one. Then it checks that the channel now has this commit at the bundle's version (another run's
# newer publish fails it), and that dl serves the file byte for byte.
#
# A failure before the feed leaves the channel as it was: a file no feed lists yet is replaced by a re-run. In a re-run
# after the feed was published, the publish job's channel check (ci/channel.sh) finds this run's publish and fails, for
# a person to look. ci/test/publish.sh runs it against a stand-in of dl on the loopback, over http.
#
# PI_VARIANT names the bundle's variant (Package/variant.sh; unset: dev). Before any request, the feed must be one of
# the variant's channels on dl (Package/variants.conf's PI_DL_APP and PI_CHANNELS: dev's nightly and test, public's
# stable), the bundle named as pack.ps1 names the variant's, and the channel's file must name that bundle, the
# variant's identity (PI_NAME) and the release's publisher, the one argument names (the workflow's RELEASE_PUBLISHER):
# a test package never reaches dl.
#
#   ci/publish.sh <<file name>_<version>.msixbundle> <Pi.appinstaller> <feed URL> <commit> <publisher>
set -euo pipefail
[ $# = 5 ] || {
	echo "usage: publish.sh <bundle> <Pi.appinstaller> <feed URL> <commit> <publisher>" >&2
	exit 1
}
fail() {
	echo "publish: $*" >&2
	exit 1
}
bundle="$1"
installer="$2"
feed="$3"
sha="$4"
publisher="$5"
[[ "$feed" =~ ^(https?://[^/]+)/([^/]+)/([^/]+)/Pi\.appinstaller$ ]] || fail "$feed is no feed URL"
audience="${BASH_REMATCH[1]}"
app="${BASH_REMATCH[2]}"
channel="${BASH_REMATCH[3]}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || fail "$sha is no full commit SHA"
# shellcheck source=Package/variant.sh
source "$(dirname "$0")/../Package/variant.sh"
load_variant
dl_app="$(variant_value DL_APP "$variant")"
channels="$(variant_value CHANNELS "$variant")"
[ "$app" = "$dl_app" ] && [[ " $channels " == *" $channel "* ]] ||
	fail "$app/$channel is no channel of the $variant variant ($dl_app: $channels)"
identity="$(variant_value NAME "$variant")"
name="$(basename "$bundle")"
[[ "$name" =~ ^${file_name}_([0-9]+\.[0-9]+\.[0-9]+\.0)\.msixbundle$ ]] ||
	fail "$name is no $variant bundle of pack.ps1's"
version="${BASH_REMATCH[1]}"
url="${feed%/*}/files/$name"
# verify.ps1 checked the file's whole shape (its one MainBundle the bundle's identity); this ties it to this bundle,
# the variant and the release's publisher.
grep -qF "Uri=\"$url\"" "$installer" || fail "$installer does not name $url"
grep -qF " Name=\"$identity\"" "$installer" || fail "$installer does not name the $variant variant's $identity"
grep -qF " Publisher=\"$publisher\"" "$installer" || fail "$installer does not name the publisher $publisher"
for variable in ACTIONS_ID_TOKEN_REQUEST_URL ACTIONS_ID_TOKEN_REQUEST_TOKEN; do
	[ -n "${!variable:-}" ] || fail "$variable is not set: the job needs id-token: write"
done
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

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
		status="$(curl -sS --max-time 900 -o "$work/answer" -w '%{http_code}' -H "Authorization: Bearer $bearer" \
			-H "x-content-sha256: $(sha256sum "$1" | cut -c1-64)" --upload-file "$1" "$2?sha=$sha")" || status=none
		case "$status" in
			2??) cat "$work/answer" && return ;;
			5?? | none) [ "$attempt" = 3 ] || { echo "publish: PUT $2 answered $status; again" >&2 && sleep 10; } ;;
			*) fail "PUT $2: $status $(cat "$work/answer")" ;;
		esac
	done
	fail "PUT $2 answered $status 3 times: $(cat "$work/answer" 2>/dev/null || true)"
}

echo "publish: $name ($(wc -c <"$bundle" | tr -d " ") bytes)"
put "$bundle" "$url" >/dev/null
answer="$(put "$installer" "$feed")"
[ "$(jq -r .sha <<<"$answer")" = "$sha" ] && [ "$(jq -r .version <<<"$answer")" = "$version" ] ||
	fail "the channel has $(jq -r .sha <<<"$answer") at $(jq -r .version <<<"$answer"), not $sha at $version: $answer"
curl -sSf --retry 3 --max-time 120 -H 'Cache-Control: no-cache' -o "$work/served" "$feed" || fail "cannot read $feed"
cmp -s "$work/served" "$installer" || fail "$feed is not the file published"
echo "publish: $feed has $sha, version $version"
