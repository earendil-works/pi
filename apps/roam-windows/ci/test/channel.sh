# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $dl): ci/test.sh sources it first
# ci/channel.sh (ERNDL-1710): how a commit stands to the Windows app's update channel, against a stand-in of dl's
# channel JSON (ci/test/stand-in-dl.py) and of GitHub's command-line tool (its commit and compare answers). Newer when
# the channel is empty or the commit is ahead of its commit with a higher version (YYYY.MMDD.HHMM.0, ordered as
# numbers: 2026.1210.314.0 is above 2026.1209.2359.0); published when this run published, whichever commit; older
# when another run published the commit, it is behind, on another line of history, ahead in the same minute, or a later
# run published the channel's commit. It fails closed on a channel dl does not know, a committer time not in UTC, a
# version not of four parts, or a comparison it cannot read.

sha="$(printf 'a%.0s' {1..40})"
other="$(printf 'c%.0s' {1..40})"

# What channel.sh says for $sha in run 200 on the stand-in's channel `pi-roam-windows-dev/nightly` (stand_in_dl first),
# whose JSON is $1 answered with status $2, while GitHub gives $3 as the commit's committer time and $4 (none: a
# failure) as its comparison with the channel's.
state() {
	mkdir -p "$scratch/dl/pi-roam-windows-dev" "$scratch/bin"
	printf '%s' "$1" >"$scratch/dl/pi-roam-windows-dev/nightly"
	echo "$2" >"$scratch/dl/pi-roam-windows-dev/nightly.status"
	cat >"$scratch/bin/gh" <<-'STUB'
		#!/bin/bash
		case "$2" in
			*/commits/*) echo "$STUB_COMMITTED" ;;
			*/compare/*) [ -n "$STUB_COMPARE" ] || exit 1; echo "$STUB_COMPARE" ;;
		esac
	STUB
	chmod +x "$scratch/bin/gh"
	PATH="$scratch/bin:$PATH" GH_TOKEN=token GITHUB_REPOSITORY=earendil-works/pi GITHUB_RUN_ID=200 \
		STUB_COMMITTED="$3" STUB_COMPARE="$4" ci/channel.sh "$dl/pi-roam-windows-dev/nightly" "$sha"
}

# The channel's JSON: commit $1 at version $2, published by run $3.
at() { printf '{"sha": "%s", "version": "%s", "run": %s}' "$1" "$2" "$3"; }

# Fails unless what was said, $1, starts with $2.
says() { [[ "$1" == "$2"* ]] || fail "said: $1"$'\n'"expected: $2..."; }

test_an_empty_channel_is_one_to_publish_to() {
	stand_in_dl
	says "$(state '{"error": "pi-roam-windows-dev has no nightly build yet"}' 404 2026-12-10T03:14:59Z ahead)" \
		"newer none: $dl/pi-roam-windows-dev/nightly has no build yet; $sha is 2026.1210.314.0"
}

test_a_channel_dl_does_not_know_fails() {
	stand_in_dl
	expect_failure "is no channel of dl's" state '{"error": "Not found"}' 404 2026-12-10T03:14:59Z ahead
}

test_a_commit_ahead_with_a_higher_version_as_numbers_is_newer() {
	stand_in_dl
	says "$(state "$(at "$other" 2026.1209.2359.0 100)" 200 2026-12-10T03:14:59Z ahead)" \
		"newer 2026.1209.2359.0: $sha (2026.1210.314.0) is ahead"
	says "$(state "$(at "$other" 2026.1210.313.0 100)" 200 2026-12-10T03:14:59Z ahead)" "newer 2026.1210.313.0: "
	says "$(state "$(at "$other" 2025.1231.2359.0 100)" 200 2026-01-01T00:00:00Z ahead)" \
		"newer 2025.1231.2359.0: $sha (2026.101.0.0) is ahead"
}

test_what_this_run_published_is_published_whichever_commit() {
	stand_in_dl
	says "$(state "$(at "$sha" 2026.1210.314.0 200)" 200 2026-12-10T03:14:59Z ahead)" "published 2026.1210.314.0: this run"
	says "$(state "$(at "$other" 2026.1210.213.0 200)" 200 2026-12-10T03:14:59Z ahead)" \
		"published 2026.1210.213.0: this run published $other"
}

test_the_commit_another_run_published_is_older() {
	stand_in_dl
	says "$(state "$(at "$sha" 2026.1210.314.0 150)" 200 2026-12-10T03:14:59Z ahead)" \
		"older 2026.1210.314.0: run 150 published $sha"
	expect_failure "has $sha at 2026.1210.315.0, not 2026.1210.314.0" \
		state "$(at "$sha" 2026.1210.315.0 150)" 200 2026-12-10T03:14:59Z ahead
}

test_a_commit_a_later_run_overtook_is_older() {
	stand_in_dl
	says "$(state "$(at "$other" 2026.1210.213.0 300)" 200 2026-12-10T03:14:59Z ahead)" \
		"older 2026.1210.213.0: a later run, 300, published"
}

test_a_commit_behind_diverged_or_ahead_in_the_same_minute_is_older() {
	stand_in_dl
	says "$(state "$(at "$other" 2026.1210.314.0 100)" 200 2026-12-10T03:14:59Z behind)" \
		"older 2026.1210.314.0: $sha is behind"
	says "$(state "$(at "$other" 2026.1210.314.0 100)" 200 2026-12-10T03:14:59Z diverged)" \
		"older 2026.1210.314.0: $sha is diverged"
	says "$(state "$(at "$other" 2026.1210.314.0 100)" 200 2026-12-10T03:14:59Z ahead)" \
		"older 2026.1210.314.0: $sha is ahead of"
}

test_what_it_cannot_read_fails() {
	stand_in_dl
	local json
	json="$(at "$other" 2026.1210.213.0 100)"
	expect_failure "not in UTC" state "$json" 200 2026-12-10T03:14:59+01:00 ahead
	expect_failure "not in UTC" state "$json" 200 "" ahead
	expect_failure "names no commit, version and run" \
		state "$(at "$other" 202612100213 100)" 200 2026-12-10T03:14:59Z ahead
	expect_failure "as identical" state "$json" 200 2026-12-10T03:14:59Z identical
	expect_failure "cannot compare" state "$json" 200 2026-12-10T03:14:59Z ""
	expect_failure "answers 500" state '{}' 500 2026-12-10T03:14:59Z ahead
}
