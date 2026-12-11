# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/build-version.sh (ERNDL-1384): a build's version is its commit's committer time in UTC to the minute, and
# that UTC day, whatever the commit's own time zone or the build machine's (a copy of the script in a repository of
# its own, with one commit at the time given).

# What a copy of build-version.sh prints for a commit made at $1, on a machine in Los Angeles.
version_of() {
	mkdir -p "$scratch/repo/scripts"
	cp scripts/build-version.sh "$scratch/repo/scripts/"
	git -C "$scratch/repo" init -q
	git -C "$scratch/repo" add .
	GIT_COMMITTER_DATE="$1" git -C "$scratch/repo" -c user.name=Test -c user.email=test@example.com commit -q -m build
	TZ=America/Los_Angeles "$scratch/repo/scripts/build-version.sh"
}

test_the_version_is_the_commits_utc_minute_and_day() {
	local said
	said="$(version_of 2026-12-10T03:14:59+01:00)"
	[ "$said" = "202612100214 2026.12.10" ] || fail "$said"
}

test_the_day_is_the_utc_day() {
	# Before midnight in UTC, after it in the commit's zone.
	local said
	said="$(version_of 2026-12-10T00:30:00+02:00)"
	[ "$said" = "202612092230 2026.12.09" ] || fail "$said"
}
