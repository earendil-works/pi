#!/usr/bin/env bash
# The package version of a commit (ERNDL-1710; README, "The package"): its committer minute in UTC as GitHub records it,
# YYYY.MMDD.HHMM.0 with its parts written as numbers (09:05 on 8 January 2027 is 2027.108.905.0).
# pi-roam-windows-ci.yml's version job and pi-roam-windows-release.yml's pick job take it for the build, and
# ci/channel.sh compares it with the channel's: all read it here, from GitHub, never from a build runner's checkout.
# Needs GH_TOKEN and GITHUB_REPOSITORY, and gh.
#
#   ci/version.sh <commit>
set -euo pipefail
[ $# = 1 ] || {
	echo "usage: version.sh <commit>" >&2
	exit 1
}
fail() {
	echo "version: $*" >&2
	exit 1
}
[[ "$1" =~ ^[0-9a-f]{40}$ ]] || fail "$1 is no full commit SHA"
committed="$(gh api "repos/$GITHUB_REPOSITORY/commits/$1" --jq .commit.committer.date)" || fail "no commit $1"
[[ "$committed" =~ ^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):[0-9]{2}Z$ ]] ||
	fail "$1's committer time is $committed, not in UTC"
echo "${BASH_REMATCH[1]}.$((10#${BASH_REMATCH[2]}${BASH_REMATCH[3]})).$((10#${BASH_REMATCH[4]}${BASH_REMATCH[5]})).0"
