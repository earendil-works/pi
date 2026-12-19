# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/appcast.sh (ERNDL-1384): the channel's next appcast and deltas, with the Sparkle tools of PiKit's resolved
# package (the version scripts/pins/pins.env pins), a throwaway EdDSA key, apps holding Sparkle (lib.sh) in HFS+ DMGs as
# dmg.sh makes them, and a stand-in of dl (scripts/test/stand-in-dl.py) on which each test publishes what the script
# made, as publish.sh does. A channel's first build gets a signed feed of one item; a later one a delta from each of
# the seven newest builds, and the feed keeps the newest seven. Each refused: an old build changed on the channel; a
# feed whose signature fails; one signed with the channel's key all the same but listing a build elsewhere, by a bare
# name, with no signature of Sparkle's form, or a version twice; a feed not in the state the channel was found in; a
# build not newer than the channel's, carrying another key, following another feed, for another minimum macOS, whose
# code signature does not hold, or that breaks a rule of Sparkle's deltas; a key that is none, never said. A mount
# that comes up empty, as on CI's runner, is copied from again; one that never mounts fails, said. What these
# tests cannot reach, as generate_appcast makes none of them: a new feed whose signature fails, older items it changed
# or dropped, a delta that applies but gives another app, duplicate deltas; the script checks them anyway.

# The tests' throwaway key pair: the private seed and the public key.
source Tests/sparkle-test-key.env
secret="$SPARKLE_TEST_SEED" public="$SPARKLE_TEST_PUBLIC_KEY"
tools=PiKit/.build/artifacts/sparkle/Sparkle/bin

# The version of minute $1 of 2026-12-10, 0 to 59.
version() { printf '2026121000%02d' "$1"; }

# Starts the stand-in of dl with an empty channel `pi-mac-dev/nightly`: $feed is then its feed, $channel its folder and
# $current its version as channel.sh answers it.
stand_in_channel() {
	stand_in_dl
	feed="$dl/pi-mac-dev/nightly/appcast.xml"
	channel="$scratch/dl/pi-mac-dev/nightly"
	mkdir -p "$channel/files"
	current=none
}

# The app's name, and the name of minute $1's DMG: Pi Roam's, or with $pi_app set those of the channel's oldest builds,
# `Pi.app` in `Pi-<version>.dmg`.
app_name() {
	if [ -n "${pi_app:-}" ]; then echo Pi.app; else echo "Pi Roam.app"; fi
}
dmg_name() {
	if [ -n "${pi_app:-}" ]; then echo "Pi-$(version "$1").dmg"; else echo "Pi-Roam-$(version "$1").dmg"; fi
}

# Makes $scratch/stage-<version>/<app_name> of minute $1, for macOS $2 (26.2 by default), carrying the public key $3
# (the channel's by default) and following the feed $4 (the channel's by default); its path is then $app. It is signed
# by sign_sparkle_app (lib.sh) and packed by dmg.
app() {
	app="$scratch/stage-$(version "$1")/$(app_name)"
	sparkle_app "$app"
	mkdir -p "$app/Contents/Resources"
	echo "build $(version "$1")" >"$app/Contents/Resources/build.txt"
	plutil -replace CFBundleVersion -string "$(version "$1")" "$app/Contents/Info.plist"
	plutil -replace CFBundleShortVersionString -string 2026.12.10 "$app/Contents/Info.plist"
	plutil -replace LSMinimumSystemVersion -string "${2:-26.2}" "$app/Contents/Info.plist"
	plutil -replace SUPublicEDKey -string "${3:-$public}" "$app/Contents/Info.plist"
	plutil -replace SUFeedURL -string "${4:-$feed}" "$app/Contents/Info.plist"
}

# Packs the app of minute $1 into $scratch/<dmg_name> as dmg.sh does.
dmg() {
	local stage
	stage="$scratch/stage-$(version "$1")"
	ln -s /Applications "$stage/Applications"
	local dmg attempt said
	dmg="$scratch/$(dmg_name "$1")"
	rm -f "$dmg"
	# hdiutil create fails now and then on CI's runner ("Resource busy"): tried again, its last answer said.
	for attempt in 1 2 3 4 5; do
		said="$(hdiutil create -volname "Pi Roam" -srcfolder "$stage" -fs HFS+ -format ULFO "$dmg" 2>&1)" && break
		[ "$attempt" != 5 ] || fail "hdiutil create: $said"
		rm -f "$dmg"
		sleep 2
	done
	rm -rf "$stage"
}

# The DMG of minute $1 as CI makes it, with app's other arguments.
build() {
	app "$@"
	sign_sparkle_app "$app"
	dmg "$1"
}

# appcast.sh on the DMG of minute $1 for the channel at $current, into $scratch/out-$1 (removed first).
appcast() {
	rm -rf "$scratch/out-$1"
	SPARKLE_PRIVATE_KEY="$secret" scripts/appcast.sh "$tools" "$scratch/$(dmg_name "$1")" "$feed" "$current" \
		"$scratch/out-$1"
}

# Puts what appcast.sh made in $1 on the channel as publish.sh does: the files, then the feed; the channel is then at
# the new DMG's version.
publish() {
	local name
	while read -r name; do
		case "$name" in
			*.xml) cp "$1/archives/$name" "$channel/$name" ;;
			*) cp "$1/archives/$name" "$channel/files/$name" ;;
		esac
	done <"$1/upload"
	current="$(head -1 "$1/upload" | sed 's/^Pi-Roam-\(.*\)\.dmg$/\1/')"
}

# A channel with the builds of minutes 0 to $1 - 1, all holding Pi.app as the channel's oldest builds do: the first
# published by appcast.sh (Pi-Roam-<version>.dmg), the others by one run of generate_appcast over all of them
# (Pi-<version>.dmg).
channel_with() {
	local minute said archives="$scratch/out-0/archives"
	stand_in_channel
	pi_app=1 build 0
	pi_app=1 expect_success appcast 0 >/dev/null
	publish "$scratch/out-0"
	[ "$1" -gt 1 ] || return 0
	for ((minute = 1; minute < $1; minute++)); do
		pi_app=1 build "$minute"
		mv "$scratch/$(pi_app=1 dmg_name "$minute")" "$archives/"
	done
	mkdir -p "$scratch/home"
	said="$(printf '%s' "$secret" | CFFIXED_USER_HOME="$scratch/home" "$tools/generate_appcast" --ed-key-file - \
		--download-url-prefix "${feed%/*}/files/" --maximum-versions 7 "$archives" 2>&1)" ||
		fail "generate_appcast failed: $said"
	# Its unmounts may still be running: appcast.sh mounts the same DMGs' copies (scripts/settle-images.sh).
	scripts/settle-images.sh "$scratch"
	cp "$archives"/*.dmg "$archives"/*.delta "$channel/files/"
	cp "$archives/appcast.xml" "$channel/"
	current="$(version $(($1 - 1)))"
}

# The channel's feed as scripts/appcast-feed.py reads it.
listed() { /usr/bin/python3 -I scripts/appcast-feed.py "$channel/appcast.xml"; }

# Signs the channel's feed again with the channel's key, after a change.
sign_feed() { printf '%s' "$secret" | "$tools/sign_update" --ed-key-file - "$channel/appcast.xml" >/dev/null; }

test_the_channels_first_build_gets_a_feed_of_one_signed_item() {
	local before
	stand_in_channel
	build 0
	before="$(ls "$HOME/Library/Caches/Sparkle_generate_appcast" 2>/dev/null || true)"
	expect_success_saying "has no feed yet: the channel's first build" appcast 0
	[ "$(cat "$scratch/out-0/upload")" = "$(printf 'Pi-Roam-%s.dmg\nappcast.xml' "$(version 0)")" ] || fail "upload list"
	publish "$scratch/out-0"
	[ "$(listed | cut -f1-3)" = \
		"$(printf 'item\t%s\t%sPi-Roam-%s.dmg' "$(version 0)" "${feed%/*}/files/" "$(version 0)")" ] ||
		fail "feed: $(listed)"
	[ "$(ls "$HOME/Library/Caches/Sparkle_generate_appcast" 2>/dev/null || true)" = "$before" ] ||
		fail "generate_appcast's cache in the user's home changed"
}

test_a_build_gets_a_delta_from_each_of_the_seven_newest_builds_and_the_feed_keeps_seven() {
	local minute expected="" said
	channel_with 7
	build 7
	said="$(expect_success appcast 7)"
	# delta.sh says this once per delta it makes or checks: step 4 checks none of those step 3 made.
	[ "$(grep -c 'the old app copied' <<<"$said")" = 7 ] || fail "not 7 deltas made and checked: $said"
	for minute in 6 5 4 3 2 1 0; do expected+="Pi-Roam$(version 7)-$(version "$minute").delta"$'\n'; done
	[ "$(cat "$scratch/out-7/upload")" = "Pi-Roam-$(version 7).dmg"$'\n'"${expected}appcast.xml" ] ||
		fail "upload: $(cat "$scratch/out-7/upload")"
	publish "$scratch/out-7"
	[ "$(listed | awk -F '\t' '$1 == "item" { print $2 }' | tr '\n' ' ')" = \
		"$(for minute in 7 6 5 4 3 2 1; do printf '%s ' "$(version "$minute")"; done)" ] || fail "items: $(listed)"
	# The newest item's deltas, from each of the seven builds before it, the one the feed dropped included.
	[ "$(listed | awk -F '\t' 'NR > 1 && $1 == "item" { exit } NR > 1 { print $6 }' | sort | tr '\n' ' ')" = \
		"$(for minute in 0 1 2 3 4 5 6; do printf '%s ' "$(version "$minute")"; done)" ] || fail "deltas: $(listed)"
}

test_a_build_gets_deltas_from_builds_of_both_names_named_as_dl_takes_them() {
	local file minute expected
	channel_with 2
	build 2
	expect_success appcast 2 >/dev/null
	publish "$scratch/out-2"
	build 3
	expect_success appcast 3 >/dev/null
	expected="Pi-Roam-$(version 3).dmg"$'\n'
	for minute in 2 1 0; do expected+="Pi-Roam$(version 3)-$(version "$minute").delta"$'\n'; done
	[ "$(cat "$scratch/out-3/upload")" = "${expected}appcast.xml" ] || fail "upload: $(cat "$scratch/out-3/upload")"
	publish "$scratch/out-3"
	# Every file the feed lists by a name dl takes: the builds of both names, the deltas of both apps' names.
	while read -r file; do
		[[ "$file" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || fail "the feed lists $file"
		[ -f "$channel/files/$file" ] || fail "the feed lists $file, which the channel does not hold"
	done < <(listed | cut -f3 | sed "s|^${feed%/*}/files/||")
	listed | cut -f3 | grep -q "/Pi-$(version 1).dmg$" ||
		fail "the build holding Pi.app is not listed: $(listed)"
}

test_a_build_on_the_channel_that_changed_is_refused() {
	channel_with 1
	printf 'x' | dd of="$channel/files/Pi-Roam-$(version 0).dmg" bs=1 seek=4096 conv=notrunc 2>/dev/null
	build 1
	expect_failure "Pi-Roam-$(version 0).dmg's signature does not verify" appcast 1
}

test_a_feed_whose_signature_fails_is_refused() {
	channel_with 1
	sed -i '' 's|<title>|<title>x|' "$channel/appcast.xml"
	build 1
	expect_failure "the channel's feed $feed does not verify" appcast 1
}

test_a_feed_listing_a_build_elsewhere_is_refused_though_signed() {
	channel_with 1
	sed -i '' "s|${feed%/*}/files/|https://elsewhere.example/files/|" "$channel/appcast.xml"
	sign_feed
	build 1
	expect_failure "https://elsewhere.example/files/Pi-Roam-$(version 0).dmg is not a file of ${feed%/*}/files/" \
		appcast 1
}

test_a_feed_listing_a_build_by_a_bare_name_is_refused_though_signed() {
	channel_with 1
	sed -i '' "s|${feed%/*}/files/||" "$channel/appcast.xml"
	sign_feed
	build 1
	expect_failure "Pi-Roam-$(version 0).dmg is not a file of ${feed%/*}/files/" appcast 1
}

test_a_feed_with_a_signature_of_another_form_is_refused_though_signed() {
	channel_with 1
	sed -i '' '1,/sparkle:edSignature="/s/sparkle:edSignature="/sparkle:edSignature="--help /' "$channel/appcast.xml"
	sign_feed
	build 1
	expect_failure "Pi-Roam-$(version 0).dmg's signature --help " appcast 1
}

test_a_feed_listing_a_version_twice_is_refused_though_signed() {
	channel_with 1
	/usr/bin/python3 -c 'import re, sys; p = sys.argv[1]; s = open(p).read()
item = re.search(r"<item>.*?</item>", s, re.S).group(0); open(p, "w").write(s.replace(item, item + item, 1))' \
		"$channel/appcast.xml"
	sign_feed
	build 1
	expect_failure "the channel lists a version twice" appcast 1
}

test_a_feed_not_in_the_state_the_channel_was_found_in_is_refused() {
	channel_with 1
	build 1
	current="$(version 9)" expect_failure "newest version is not $(version 9), the channel's" appcast 1
	current=none expect_failure "answers 200, though the channel is at none" appcast 1
	rm "$channel/appcast.xml"
	expect_failure "answers 404, though the channel is at $(version 0)" appcast 1
}

test_a_build_not_newer_than_the_channels_is_refused() {
	channel_with 2
	build 1
	expect_failure "the channel already has $(version 1), not older than $(version 1)" appcast 1
	build 0
	expect_failure "the channel already has $(version 1), not older than $(version 0)" appcast 0
}

test_a_build_carrying_another_key_is_refused() {
	channel_with 1
	build 1 26.2 "$key"
	# generate_appcast leaves it unsigned.
	expect_failure "Pi-Roam-$(version 1).dmg's signature - is not in Sparkle's form" appcast 1
}

test_a_build_following_another_feed_is_refused() {
	channel_with 1
	build 1 26.2 "$public" "${feed%/*}/other.xml"
	expect_failure "the app follows ${feed%/*}/other.xml, not $feed" appcast 1
}

test_a_build_for_another_macos_is_refused() {
	channel_with 1
	build 1 27.0
	expect_failure "the channel's $(version 0) is for macOS 26.2, this build for 27.0" appcast 1
}

test_a_build_whose_signature_does_not_hold_is_refused() {
	channel_with 1
	app 1
	sign_sparkle_app "$app"
	echo changed >"$app/Contents/Resources/build.txt"
	dmg 1
	# generate_appcast skips it and writes the feed of the channel's build alone.
	expect_failure "the new feed's newest item is $(version 0)" appcast 1
}

test_a_build_breaking_a_rule_of_sparkles_deltas_is_refused() {
	local said
	channel_with 1
	app 1
	# A plain file with a code signature, kept as extended attributes, which Sparkle's deltas refuse.
	codesign --force --sign - "$app/Contents/Resources/build.txt" 2>/dev/null
	sign_sparkle_app "$app"
	dmg 1
	! said="$(appcast 1 2>&1)" || fail "succeeded: $said"
	grep -qF "no delta from $(version 0) made before generate_appcast" <<<"$said" || fail "$said"
	grep -qF "the new item's deltas start from not from each of $(version 0)" <<<"$said" || fail "$said"
}

# A `hdiutil` first on the PATH whose first $1 attaches answer success and mount nothing, as an attach answered with a
# mount about to go does on CI's runner; every other call is the real one's (generate_appcast calls /usr/bin/hdiutil).
flaky_hdiutil() {
	mkdir -p "$scratch/bin"
	echo "$1" >"$scratch/bin/misses"
	cat >"$scratch/bin/hdiutil" <<-'HDIUTIL'
		#!/bin/bash
		misses="$(dirname "$0")/misses"
		if [ "$1" = attach ] && [ "$(cat "$misses")" -gt 0 ]; then
			echo $(($(cat "$misses") - 1)) >"$misses"
			exit 0
		fi
		exec /usr/bin/hdiutil "$@"
	HDIUTIL
	chmod +x "$scratch/bin/hdiutil"
}

test_a_mount_that_goes_away_is_copied_from_again() {
	stand_in_channel
	build 0
	flaky_hdiutil 2
	PATH="$scratch/bin:$PATH" expect_success appcast 0 >/dev/null
}

test_a_dmg_that_never_mounts_fails_said() {
	stand_in_channel
	build 0
	flaky_hdiutil 9
	PATH="$scratch/bin:$PATH" expect_failure "/Pi-Roam-$(version 0).dmg in 3 tries" appcast 0
}

test_a_key_that_is_no_sparkle_key_is_refused_unsaid() {
	local not_key said
	channel_with 1
	build 1
	for not_key in "not a key but secret" "$(printf 'A%.0s' {1..88})" "$(printf 'A%.0s' {1..41})==="; do
		said="$(SPARKLE_PRIVATE_KEY="$not_key" scripts/appcast.sh "$tools" "$scratch/$(dmg_name 1)" "$feed" \
			"$current" "$scratch/out" 2>&1)" && fail "succeeded with the key $not_key"
		grep -qF "SPARKLE_PRIVATE_KEY is no Sparkle key" <<<"$said" || fail "did not refuse the key: $said"
		! grep -qF -- "$not_key" <<<"$said" || fail "said the key: $said"
		[ ! -e "$scratch/out" ] || fail "wrote its folder"
	done
}
