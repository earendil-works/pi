# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/build-app.sh: the feed and the key go together; either alone fails before anything is built (a copy of the
# script in a tree of its own, so nothing would build into this checkout). It makes the variant's app at build/<its
# name> with the committer time in UTC to the minute as its version, whatever the commit's own time zone or the build
# machine's, and Pi Roam's version as its short version (a repository of its own, with one commit at the time given, and
# a stand-in xcodebuild), with the variant's LaunchAgent.

# A copy of build-app.sh in $scratch/repo/apps/roam-mac, beside Config/App.xcconfig and an apps/roam/package.json of
# version $1 (1.10.0 by default).
tree() {
	mkdir -p "$scratch/repo/apps/roam-mac/scripts" "$scratch/repo/apps/roam-mac/Config" "$scratch/repo/apps/roam"
	cp scripts/build-app.sh scripts/variant.sh scripts/launch-agent.sh "$scratch/repo/apps/roam-mac/scripts/"
	cp Config/App.xcconfig "$scratch/repo/apps/roam-mac/Config/"
	echo "{ \"name\": \"@earendil-works/pi-roam\", \"version\": \"${1:-1.10.0}\" }" \
		>"$scratch/repo/apps/roam/package.json"
}

# What a copy of build-app.sh says with the environment given.
build() {
	tree
	env "$@" "$scratch/repo/apps/roam-mac/scripts/build-app.sh"
}

test_the_feed_alone_fails() {
	expect_failure "PI_FEED_URL and PI_SPARKLE_PUBLIC_KEY go together" build PI_FEED_URL="$feed" PI_SPARKLE_PUBLIC_KEY=
}

test_the_key_alone_fails() {
	expect_failure "PI_FEED_URL and PI_SPARKLE_PUBLIC_KEY go together" build PI_FEED_URL= PI_SPARKLE_PUBLIC_KEY="$key"
}

test_another_variant_fails() {
	expect_failure "PI_VARIANT is stable, not dev or public" build PI_VARIANT=stable
}

# What a copy of build-app.sh in a repository of its own, committed at $1, with Pi Roam's version $2 and the variant $3
# (none: the default), passes xcodebuild as the variant and the versions, on a machine in Los Angeles; the stand-in
# xcodebuild makes the build's app of that variant, which must be at build/$4 with its payload.
built() {
	local repo="$scratch/repo" app="$scratch/repo/apps/roam-mac"
	tree "$2"
	mkdir -p "$app/build/runtime" "$scratch/bin"
	git -C "$repo" init -q
	git -C "$repo" add apps
	GIT_COMMITTER_DATE="$1" git -C "$repo" -c user.name=Test -c user.email=test@example.com commit -q -m build
	cat >"$scratch/bin/xcodebuild" <<-'XCODEBUILD'
		#!/bin/bash
		printf '%s\n' "$@" | grep -E '^(PI_VARIANT|CURRENT_PROJECT_VERSION|MARKETING_VERSION)=' >said
		variant="$(sed -n 's/^PI_VARIANT=//p' said)"
		name="$(sed -n "s/^PI_PRODUCT_NAME_$variant = //p" Config/App.xcconfig)"
		mkdir -p "build/dd-$variant/Build/Products/Release/$name.app/Contents/MacOS"
	XCODEBUILD
	chmod +x "$scratch/bin/xcodebuild"
	expect_success env TZ=America/Los_Angeles PATH="$scratch/bin:$PATH" PI_FEED_URL= PI_SPARKLE_PUBLIC_KEY= \
		${3:+PI_VARIANT="$3"} "$app/scripts/build-app.sh" >/dev/null
	[ -d "$app/build/$4/Contents/Resources/runtime" ] || fail "no app with its payload at build/$4"
	tr '\n' ' ' <"$app/said"
}

test_the_app_has_the_commits_utc_minute_and_pi_roams_version() {
	local said
	said="$(built 2026-12-10T03:14:59+01:00 1.10.0 "" "Pi Roam Dev.app")"
	[ "$said" = "PI_VARIANT=dev CURRENT_PROJECT_VERSION=202612100214 MARKETING_VERSION=1.10.0 " ] || fail "$said"
}

test_the_minute_is_the_utc_minute() {
	# Before midnight in UTC, after it in the commit's zone.
	local said
	said="$(built 2026-12-10T00:30:00+02:00 1.10.0 "" "Pi Roam Dev.app")"
	[ "$said" = "PI_VARIANT=dev CURRENT_PROJECT_VERSION=202612092230 MARKETING_VERSION=1.10.0 " ] || fail "$said"
}

test_the_public_variant_is_pi_roam_app() {
	local said
	said="$(built 2026-12-10T03:14:59Z 1.11.2 public "Pi Roam.app")"
	[ "$said" = "PI_VARIANT=public CURRENT_PROJECT_VERSION=202612100314 MARKETING_VERSION=1.11.2 " ] || fail "$said"
}

# Fails unless the app at build/$1 holds the LaunchAgent of the bundle id $2 and the product name $3.
expect_launch_agent() {
	local plist="$scratch/repo/apps/roam-mac/build/$1/Contents/Library/LaunchAgents/$2.pi-env-agent.plist" json key value
	json="$(plutil -convert json -o - "$plist")" || fail "no LaunchAgent at $plist"
	[ "$(jq -r 'keys | length' <<<"$json")" = 7 ] || fail "not 7 keys: $json"
	while IFS=$'\t' read -r key value; do
		[ "$(jq -c --arg key "$key" '.[$key]' <<<"$json")" = "$value" ] || fail "$key is not $value: $json"
	done <<-KEYS
		Label	"$2.pi-env-agent"
		BundleProgram	"Contents/MacOS/$3"
		ProgramArguments	["Contents/MacOS/$3","--pi-env-agent"]
		RunAtLoad	true
		KeepAlive	{"SuccessfulExit":false}
		ProcessType	"Background"
		AssociatedBundleIdentifiers	["$2"]
	KEYS
}

test_each_variants_app_carries_its_launch_agent() {
	built 2026-12-10T03:14:59Z 1.10.0 "" "Pi Roam Dev.app" >/dev/null
	expect_launch_agent "Pi Roam Dev.app" com.earendil.pi-roam.dev "Pi Roam Dev"
	rm -rf "$scratch/repo"
	built 2026-12-10T03:14:59Z 1.10.0 public "Pi Roam.app" >/dev/null
	expect_launch_agent "Pi Roam.app" com.earendil.pi-roam "Pi Roam"
}

test_a_pi_roam_version_of_another_form_fails() {
	local version
	for version in 1.10 1.10.0-beta.1; do
		rm -rf "$scratch/repo"
		tree "$version"
		mkdir -p "$scratch/repo/apps/roam-mac/build/runtime"
		expect_failure "version $version is not three integers" \
			env PI_FEED_URL= PI_SPARKLE_PUBLIC_KEY= "$scratch/repo/apps/roam-mac/scripts/build-app.sh"
	done
}
