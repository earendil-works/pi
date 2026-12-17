# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/build-app.sh's update channel (ERNDL-1383): the feed and the key go together; either alone fails before
# anything is built (a copy of the script in a tree of its own, so nothing would build into this checkout). Its last
# line is the app's path, which the workflows take (with stand-ins of xcodebuild and build-version.sh).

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

test_it_prints_the_apps_path_last() {
	mkdir -p "$scratch/tree/scripts" "$scratch/tree/build/runtime" "$scratch/bin"
	cp scripts/build-app.sh "$scratch/tree/scripts/"
	printf '#!/bin/bash\necho "202612100214 2026.12.10"\n' >"$scratch/tree/scripts/build-version.sh"
	# xcodebuild's stand-in says something, as a warning would, and makes the build's app with its executable.
	printf '#!/bin/bash\necho "a warning"\nmkdir -p "build/dd/Build/Products/Release/Pi Roam.app/Contents/MacOS"\n' \
		>"$scratch/bin/xcodebuild"
	chmod +x "$scratch/tree/scripts/build-version.sh" "$scratch/bin/xcodebuild"
	local said
	said="$(PATH="$scratch/bin:$PATH" PI_FEED_URL='' PI_SPARKLE_PUBLIC_KEY='' "$scratch/tree/scripts/build-app.sh")"
	[ "$(tail -n 1 <<<"$said")" = "build/Pi Roam.app" ] || fail "the last line is not the app's path: $said"
	[ -d "$scratch/tree/build/Pi Roam.app/Contents/Resources/runtime" ] || fail "no app at the path it printed"
}
