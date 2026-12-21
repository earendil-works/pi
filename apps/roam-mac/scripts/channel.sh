#!/bin/bash
# How a commit stands to an update channel's current build on dl.earendil.com (ERNDL-1384), for CI's check job, which
# decides whether a run publishes, and its publish-app job, which asks again once it holds the channel's lock (another
# run may have published meanwhile); publish-cli asks the same of pi-roam's channel (apps/roam/docs/install.md), whose
# version is its manifest's build, by the same rule. A commit is newer when it is ahead of the channel's commit in git's
# history and its version (scripts/build-version.sh: its committer minute in UTC, read from GitHub) is higher too, as
# Sparkle orders builds and scripts/appcast.sh requires: a child committed in its parent's minute is not newer and waits
# for the next commit. Prints one line, `<word> <version>: <why>`: the channel's version is `none` while it has no
# build, and the publish-app job hands it to scripts/appcast.sh as the state the channel's feed must be in. The words:
#
#   newer      the channel has no build yet, or an older one: publish
#   published  this workflow run (GITHUB_RUN_ID, the same in every attempt of it) published already, this commit or,
#              in an attempt that picked a newer one, another: a person looks before it publishes again
#   older      anything else: the channel has this commit from another run, a newer commit, another line of history,
#              or an equal version; or a later run published it (GITHUB_RUN_ID below the channel's run), whose publish
#              dl keeps over this run's, as the newest run wins (earendil-pkg's README): a new run publishes this commit
#
# Fails, saying why, when dl or GitHub answers what it should not, including dl's 404 for a channel it does not know:
# only "<app> has no <channel> build yet" (earendil-pkg's src/dl/read.ts, `requireState`) means an empty channel.
# Needs GH_TOKEN, GITHUB_REPOSITORY and GITHUB_RUN_ID (GitHub Actions sets the last two), gh, curl and jq.
#
#   ./scripts/channel.sh <channel URL> <commit>
set -euo pipefail
[ $# = 2 ] || {
	echo "usage: channel.sh <channel URL> <commit>" >&2
	exit 1
}
fail() {
	echo "channel: $*" >&2
	exit 1
}
channel="$1"
sha="$2"
[[ "$channel" =~ ^https?://[^/]+/([A-Za-z0-9._-]+)/([A-Za-z0-9._-]+)$ ]] || fail "$channel is no channel URL"
empty="${BASH_REMATCH[1]} has no ${BASH_REMATCH[2]} build yet"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || fail "$sha is no full commit SHA"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

committed="$(gh api "repos/$GITHUB_REPOSITORY/commits/$sha" --jq .commit.committer.date)" || fail "no commit $sha"
# GitHub gives the committer time in UTC; its digits to the minute are the version.
[[ "$committed" =~ ^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):[0-9]{2}Z$ ]] ||
	fail "$sha's committer time is $committed, not in UTC"
version="${BASH_REMATCH[1]}${BASH_REMATCH[2]}${BASH_REMATCH[3]}${BASH_REMATCH[4]}${BASH_REMATCH[5]}"

status="$(curl -sS --retry 3 --max-time 60 -A 'pi-release/channel' -H 'Cache-Control: no-cache' \
	-o "$work/channel.json" -w '%{http_code}' "$channel")" || fail "cannot read $channel"
# The answer for the channel at its version, and why.
say() { echo "$1 $current_version: $2" && exit 0; }
case "$status" in
	200) ;;
	404)
		[ "$(jq -r .error "$work/channel.json")" = "$empty" ] || fail "$channel is no channel of dl's"
		current_version=none
		say newer "$channel has no build yet; $sha is $version"
		;;
	*) fail "$channel answers $status" ;;
esac
current="$(jq -r .sha "$work/channel.json")"
current_version="$(jq -r .version "$work/channel.json")"
run="$(jq -r .run "$work/channel.json")"
[[ "$current" =~ ^[0-9a-f]{40}$ ]] && [[ "$current_version" =~ ^[0-9]{12}$ ]] && [[ "$run" =~ ^[0-9]+$ ]] ||
	fail "$channel names no commit, version and run: $(cat "$work/channel.json")"
[[ "$GITHUB_RUN_ID" =~ ^[0-9]+$ ]] || fail "GITHUB_RUN_ID is $GITHUB_RUN_ID, no run"
[ "$run" != "$GITHUB_RUN_ID" ] || say published "this run published $current to $channel already"
if [ "$current" = "$sha" ]; then
	[ "$current_version" = "$version" ] || fail "$channel has $sha at $current_version, not $version"
	say older "run $run published $sha to $channel already"
fi
since="$(gh api "repos/$GITHUB_REPOSITORY/compare/$current...$sha" --jq .status)" ||
	fail "cannot compare $current with $sha"
case "$since" in
	ahead) ;;
	behind | diverged) say older "$sha is $since of $channel's $current" ;;
	*) fail "GitHub compares $current with $sha as ${since:-nothing}" ;;
esac
if [ "$version" -le "$current_version" ]; then
	say older "$sha is ahead of $channel's $current, but its version $version is not above $current_version"
fi
if [ "$GITHUB_RUN_ID" -lt "$run" ]; then
	say older "a later run, $run, published $channel's $current; dl keeps its publish over this run's: start a new one"
fi
say newer "$sha ($version) is ahead of $channel's $current ($current_version)"
