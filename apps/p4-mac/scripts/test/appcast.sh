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
# Also scripts/deltas.sh, whose deltas appcast.sh publishes (CI's deltas job makes them before the publish): none for a
# channel's first build; one from each newest build, published as made; a delta that cannot be made left to the
# publish; one refused that was made from another DMG of its build, for another app, or changed since; one from a build
# the feed no longer keeps not used, while the build that took its place gets one from generate_appcast.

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

# The app's name, and the name of minute $1's DMG: Pi Roam's, or with $before_rename set the ones a channel's builds had
# before the rename, `Pi.app` in `Pi-<version>.dmg`.
app_name() {
	if [ -n "${before_rename:-}" ]; then echo Pi.app; else echo "Pi Roam.app"; fi
}
dmg_name() {
	if [ -n "${before_rename:-}" ]; then echo "Pi-$(version "$1").dmg"; else echo "Pi-Roam-$(version "$1").dmg"; fi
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

# A channel with the builds of minutes 0 to $1 - 1, all from before the rename (Pi.app): the first published by
# appcast.sh (Pi-Roam-<version>.dmg), the others by one run of generate_appcast over all of them (Pi-<version>.dmg, as
# appcast.sh published them before the rename after each, in one run instead of one each).
channel_with() {
	local minute said archives="$scratch/out-0/archives"
	stand_in_channel
	before_rename=1 build 0
	before_rename=1 expect_success appcast 0 >/dev/null
	publish "$scratch/out-0"
	[ "$1" -gt 1 ] || return 0
	for ((minute = 1; minute < $1; minute++)); do
		before_rename=1 build "$minute"
		mv "$scratch/$(before_rename=1 dmg_name "$minute")" "$archives/"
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
	local minute expected=""
	channel_with 7
	build 7
	expect_success appcast 7 >/dev/null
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

test_after_the_rename_a_build_gets_deltas_from_builds_of_both_names_named_as_dl_takes_them() {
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
		fail "the build from before the rename is not listed: $(listed)"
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
	channel_with 1
	app 1
	# A plain file with a code signature, kept as extended attributes, which Sparkle's deltas refuse.
	codesign --force --sign - "$app/Contents/Resources/build.txt" 2>/dev/null
	sign_sparkle_app "$app"
	dmg 1
	expect_failure "the new item's deltas start from not from each of $(version 0)" appcast 1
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

# scripts/deltas.sh on the DMG of minute $1's app for the channel as it is now, into $scratch/deltas-$1 (removed first),
# as CI's deltas job runs it on the stapled app.
deltas() {
	rm -rf "$scratch/deltas-$1" "$scratch/app-$1"
	scripts/dmg-app.sh "$scratch/$(dmg_name "$1")" "$scratch/app-$1/Pi Roam.app"
	scripts/deltas.sh "$tools" "$scratch/app-$1/Pi Roam.app" "$feed" "$scratch/deltas-$1"
}

# appcast.sh as `appcast` runs it, given the deltas of minute $1 that `deltas` made.
appcast_with_deltas() {
	rm -rf "$scratch/out-$1"
	SPARKLE_PRIVATE_KEY="$secret" scripts/appcast.sh "$tools" "$scratch/$(dmg_name "$1")" "$feed" "$current" \
		"$scratch/out-$1" "$scratch/deltas-$1"
}

# Changes field $2 of the line for minute $3 in the deltas of minute $1 to $4.
edit_deltas() {
	awk -F '\t' -v OFS='\t' -v old="$(version "$3")" -v field="$2" -v value="$4" '$2 == old { $field = value } 1' \
		"$scratch/deltas-$1/deltas.tsv" >"$scratch/deltas.tsv"
	mv "$scratch/deltas.tsv" "$scratch/deltas-$1/deltas.tsv"
}

test_the_channels_first_build_gets_no_deltas_made_before() {
	stand_in_channel
	build 0
	expect_success_saying "has no feed yet: no deltas" deltas 0
	[ ! -s "$scratch/deltas-0/deltas.tsv" ] || fail "deltas.tsv: $(cat "$scratch/deltas-0/deltas.tsv")"
	expect_success appcast_with_deltas 0 >/dev/null
}

test_deltas_made_before_are_published_as_made_each_applying_to_its_build() {
	local minute name
	channel_with 3
	build 3
	expect_success deltas 3 >/dev/null
	[ "$(cut -f2 "$scratch/deltas-3/deltas.tsv" | tr '\n' ' ')" = "$(version 2) $(version 1) $(version 0) " ] ||
		fail "deltas.tsv: $(cat "$scratch/deltas-3/deltas.tsv")"
	# One made otherwise (another compression), which generate_appcast would not make so: published as made.
	name="Pi-Roam$(version 3)-$(version 1).delta"
	rm "$scratch/deltas-3/$name"
	scripts/dmg-app.sh "$channel/files/Pi-$(version 1).dmg" "$scratch/old-1/Pi.app"
	"$tools/BinaryDelta" create --version 4 --compression lzfse "$scratch/old-1/Pi.app" "$scratch/app-3/Pi Roam.app" \
		"$scratch/deltas-3/$name" >/dev/null
	edit_deltas 3 6 1 "$(shasum -a 256 "$scratch/deltas-3/$name" | cut -c1-64)"
	expect_success appcast_with_deltas 3 >/dev/null
	for minute in 2 1 0; do
		name="Pi-Roam$(version 3)-$(version "$minute").delta"
		cmp -s "$scratch/out-3/archives/$name" "$scratch/deltas-3/$name" || fail "$name is not the one made before"
	done
	publish "$scratch/out-3"
}

test_a_delta_made_from_another_dmg_of_a_build_is_refused() {
	channel_with 2
	build 2
	expect_success deltas 2 >/dev/null
	edit_deltas 2 3 0 "$(printf '0%.0s' {1..64})"
	expect_failure "the delta from $(version 0) was made from another DMG of $(version 0) than the channel's" \
		appcast_with_deltas 2
}

test_a_delta_made_for_another_app_is_refused() {
	channel_with 2
	build 2
	expect_success deltas 2 >/dev/null
	edit_deltas 2 4 1 "$(printf '0%.0s' {1..64})"
	expect_failure "the delta from $(version 1) was made for another app than the DMG's" appcast_with_deltas 2
}

test_a_delta_changed_after_it_was_made_is_refused() {
	channel_with 2
	build 2
	expect_success deltas 2 >/dev/null
	printf 'x' >>"$scratch/deltas-2/Pi-Roam$(version 2)-$(version 0).delta"
	expect_failure "Pi-Roam$(version 2)-$(version 0).delta is not the delta deltas.sh made" appcast_with_deltas 2
}

test_a_delta_from_a_build_the_feed_no_longer_keeps_is_not_used_and_a_newer_build_gets_one_all_the_same() {
	local upload
	channel_with 7
	build 8
	expect_success deltas 8 >/dev/null
	# Another run publishes minute 7 meanwhile: the 7 newest are minutes 1 to 7 now.
	build 7
	expect_success appcast 7 >/dev/null
	publish "$scratch/out-7"
	expect_success_saying "the delta from $(version 0) is not used" appcast_with_deltas 8
	upload="$(cat "$scratch/out-8/upload")"
	grep -qx "Pi-Roam$(version 8)-$(version 7).delta" <<<"$upload" || fail "no delta from minute 7: $upload"
	! grep -q -- "-$(version 0).delta" <<<"$upload" || fail "a delta from minute 0: $upload"
}

test_a_delta_that_cannot_be_made_before_is_left_to_the_publish() {
	channel_with 1
	app 1
	# A plain file with a code signature, kept as extended attributes, which Sparkle's deltas refuse.
	codesign --force --sign - "$app/Contents/Resources/build.txt" 2>/dev/null
	sign_sparkle_app "$app"
	dmg 1
	expect_success_saying "none from $(version 0), left to the publish job" deltas 1
	[ ! -s "$scratch/deltas-1/deltas.tsv" ] || fail "deltas.tsv: $(cat "$scratch/deltas-1/deltas.tsv")"
	expect_failure "the new item's deltas start from not from each of $(version 0)" appcast_with_deltas 1
}

test_deltas_for_an_app_following_another_feed_are_refused() {
	channel_with 1
	build 1 26.2 "$public" "${feed%/*}/other.xml"
	expect_failure "the app follows ${feed%/*}/other.xml, not $feed" deltas 1
}
