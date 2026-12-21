# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/build-app.sh: the feed and the key go together; either alone fails before anything is built (a copy of the
# script in a tree of its own, so nothing would build into this checkout). It makes the app at build/Pi Roam.app with
# the version of its commit: the committer time in UTC to the minute and that UTC day, whatever the commit's own time
# zone or the build machine's (a repository of its own, with one commit at the time given, and a stand-in xcodebuild).

# What a copy of build-app.sh says with the environment given.
build() {
	mkdir -p "$scratch/tree/scripts"
	cp scripts/build-app.sh "$scratch/tree/scripts/"
	env "$@" "$scratch/tree/scripts/build-app.sh"
}

test_the_feed_alone_fails() {
	expect_failure "PI_FEED_URL and PI_SPARKLE_PUBLIC_KEY go together" build PI_FEED_URL="$feed" PI_SPARKLE_PUBLIC_KEY=
}

test_the_key_alone_fails() {
	expect_failure "PI_FEED_URL and PI_SPARKLE_PUBLIC_KEY go together" build PI_FEED_URL= PI_SPARKLE_PUBLIC_KEY="$key"
}

# What a copy of build-app.sh in a repository of its own, committed at $1, passes xcodebuild as the versions, on a
# machine in Los Angeles; the stand-in xcodebuild makes the build's app with its executable.
versions_of() {
	mkdir -p "$scratch/tree/scripts" "$scratch/tree/build/runtime" "$scratch/bin"
	cp scripts/build-app.sh "$scratch/tree/scripts/"
	git -C "$scratch/tree" init -q
	git -C "$scratch/tree" add scripts
	GIT_COMMITTER_DATE="$1" git -C "$scratch/tree" -c user.name=Test -c user.email=test@example.com commit -q -m build
	cat >"$scratch/bin/xcodebuild" <<-'XCODEBUILD'
		#!/bin/bash
		printf '%s\n' "$@" | grep -E '^(CURRENT_PROJECT|MARKETING)_VERSION=' >versions
		mkdir -p "build/dd/Build/Products/Release/Pi Roam.app/Contents/MacOS"
	XCODEBUILD
	chmod +x "$scratch/bin/xcodebuild"
	expect_success env TZ=America/Los_Angeles PATH="$scratch/bin:$PATH" PI_FEED_URL= PI_SPARKLE_PUBLIC_KEY= \
		"$scratch/tree/scripts/build-app.sh" >/dev/null
	[ -d "$scratch/tree/build/Pi Roam.app/Contents/Resources/runtime" ] || fail "no app with its payload at its path"
	tr '\n' ' ' <"$scratch/tree/versions"
}

test_the_app_has_the_commits_utc_minute_and_day() {
	local said
	said="$(versions_of 2026-12-10T03:14:59+01:00)"
	[ "$said" = "CURRENT_PROJECT_VERSION=202612100214 MARKETING_VERSION=2026.12.10 " ] || fail "$said"
}

test_the_day_is_the_utc_day() {
	# Before midnight in UTC, after it in the commit's zone.
	local said
	said="$(versions_of 2026-12-10T00:30:00+02:00)"
	[ "$said" = "CURRENT_PROJECT_VERSION=202612092230 MARKETING_VERSION=2026.12.09 " ] || fail "$said"
}
