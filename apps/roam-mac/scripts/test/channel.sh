# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $dl): test-scripts.sh sources it first
# scripts/channel.sh: how a commit stands to an update channel, or why it cannot tell, against a stand-in of dl's
# channel JSON (scripts/test/stand-in-dl.py) and of GitHub's command-line tool (its commit and compare answers).

# The commit asked about, and another.
sha="$(printf 'a%.0s' {1..40})"
other="$(printf 'c%.0s' {1..40})"

# GitHub's committer time of $sha, and its comparison of the channel's commit with $sha (empty: the comparison fails).
committed=2026-12-10T03:14:59Z
compare=ahead

# The channel's JSON: commit $1 at version $2, published by run $3.
at() { printf '{"sha": "%s", "version": "%s", "run": %s}' "$1" "$2" "$3"; }

# What channel.sh says of $sha in run 200 with dl's channel JSON $1 (`empty`: dl's 404 for a channel with no build;
# `unknown`: its 404 for any other path); by default the channel has $other a minute before $sha, by run 100.
channel() {
	local json="${1:-$(at "$other" 202612100213 100)}"
	stand_in_dl
	mkdir -p "$scratch/dl/pi-roam-mac-dev" "$scratch/bin"
	case "$json" in
		empty) echo '{"error": "pi-roam-mac-dev has no nightly build yet"}' >"$scratch/dl/pi-roam-mac-dev/nightly.404" ;;
		unknown) ;;
		*) echo "$json" >"$scratch/dl/pi-roam-mac-dev/nightly" ;;
	esac
	cat >"$scratch/bin/gh" <<-'GH'
		#!/bin/bash
		case "$2" in
			*/commits/*) echo "$STUB_COMMITTED" ;;
			*/compare/*) [ -n "$STUB_COMPARE" ] || exit 1; echo "$STUB_COMPARE" ;;
		esac
	GH
	chmod +x "$scratch/bin/gh"
	PATH="$scratch/bin:$PATH" GH_TOKEN=token GITHUB_REPOSITORY=earendil-works/pi GITHUB_RUN_ID=200 \
		STUB_COMMITTED="$committed" STUB_COMPARE="$compare" scripts/channel.sh "$dl/pi-roam-mac-dev/nightly" "$sha"
}

# Runs channel with the arguments after $1, which must succeed printing a line that starts with $1.
expect_answer() {
	local said answer="$1"
	shift
	said="$(expect_success channel "$@")"
	[[ "$said" == "$answer"* ]] || fail "did not answer: $answer"$'\n'"$said"
}

test_an_empty_channel_is_newer() {
	expect_answer "newer none: " empty
}

test_ahead_with_a_higher_version_is_newer() {
	expect_answer "newer 202612100213: $sha (202612100314) is ahead"
}

test_this_run_published_it() {
	expect_answer "published 202612100314: this run" "$(at "$sha" 202612100314 200)"
}

test_this_run_published_another() {
	# A re-run of all jobs picks the newest green commit again, which may be newer than the one it published.
	expect_answer "published 202612100213: this run published $other" "$(at "$other" 202612100213 200)"
}

test_another_run_published_it() {
	expect_answer "older 202612100314: run 150 published $sha" "$(at "$sha" 202612100314 150)"
}

test_a_later_run_overtook_it() {
	expect_answer "older 202612100213: a later run, 300, published" "$(at "$other" 202612100213 300)"
}

test_behind_is_older() {
	compare=behind
	expect_answer "older 202612100314: $sha is behind" "$(at "$other" 202612100314 100)"
}

test_diverged_is_older() {
	compare=diverged
	expect_answer "older 202612100314: $sha is diverged" "$(at "$other" 202612100314 100)"
}

test_ahead_in_the_same_minute_is_older() {
	expect_answer "older 202612100314: $sha is ahead" "$(at "$other" 202612100314 100)"
}

test_a_channel_dl_does_not_know_fails() {
	expect_failure "is no channel of dl's" channel unknown
}

test_a_committer_time_with_an_offset_fails() {
	committed=2026-12-10T03:14:59+01:00
	expect_failure "not in UTC" channel
}

test_no_committer_time_fails() {
	committed=""
	expect_failure "not in UTC" channel
}

test_a_comparison_it_does_not_know_fails() {
	compare=identical
	expect_failure "as identical" channel
}

test_a_failed_comparison_fails() {
	compare=""
	expect_failure "cannot compare" channel
}
