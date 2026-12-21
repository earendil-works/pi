# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch): ci/test.sh sources it first
# ci/version.sh (ERNDL-1710): a commit's package version from the committer time GitHub records, with a stand-in of
# GitHub's command-line tool: its parts written as numbers, without leading zeros; a time not in UTC fails.

sha="$(printf 'a%.0s' {1..40})"

# What version.sh says when GitHub gives $1 as the commit's committer time.
version() {
	mkdir -p "$scratch/bin"
	cat >"$scratch/bin/gh" <<-'STUB'
		#!/bin/bash
		echo "$STUB_COMMITTED"
	STUB
	chmod +x "$scratch/bin/gh"
	PATH="$scratch/bin:$PATH" GH_TOKEN=token GITHUB_REPOSITORY=earendil-works/pi STUB_COMMITTED="$1" ci/version.sh "$sha"
}

test_the_version_is_the_utc_minute_its_parts_as_numbers() {
	[ "$(version 2027-01-08T09:05:59Z)" = 2027.108.905.0 ] || fail "said: $(version 2027-01-08T09:05:59Z)"
	[ "$(version 2026-12-31T23:59:00Z)" = 2026.1231.2359.0 ] || fail "said: $(version 2026-12-31T23:59:00Z)"
	[ "$(version 2026-01-01T00:00:00Z)" = 2026.101.0.0 ] || fail "said: $(version 2026-01-01T00:00:00Z)"
}

test_a_time_not_in_utc_or_no_commit_fails() {
	expect_failure "not in UTC" version 2026-12-10T03:14:59+01:00
	expect_failure "not in UTC" version ""
	expect_failure "is no full commit SHA" env GH_TOKEN=token GITHUB_REPOSITORY=earendil-works/pi ci/version.sh main
}
