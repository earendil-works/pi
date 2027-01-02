# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch): test-scripts.sh sources it first
# scripts/dmg.sh writes build/dist/<the variant's file name>.dmg, where the release workflow takes it, holding the app
# and the link to Applications on a volume named after the app: a copy of the script in a tree of its own, so nothing
# is written into this checkout, on an app holding Sparkle signed ad hoc (lib.sh).

# The script's tree at $scratch/tree and the app at $scratch/app.
dmg_tree() {
	mkdir -p "$scratch/tree/scripts" "$scratch/tree/Config"
	cp scripts/dmg.sh scripts/signing-identity.sh scripts/variant.sh scripts/bounded "$scratch/tree/scripts/"
	cp Config/App.xcconfig "$scratch/tree/Config/"
	sparkle_app "$scratch/app/Pi Roam Dev.app"
	sign_sparkle_app "$scratch/app/Pi Roam Dev.app"
}

# A stand-in `hdiutil` on $scratch/bin whose first $1 runs fail as a busy volume's do; later ones are the real one's.
stand_in_busy_hdiutil() {
	mkdir -p "$scratch/bin"
	cat >"$scratch/bin/hdiutil" <<-STANDIN
		#!/bin/bash
		echo run >>"$scratch/runs"
		[ "\$(wc -l <"$scratch/runs")" -gt $1 ] || {
			echo "hdiutil: create failed - Resource busy" >&2
			exit 1
		}
		exec /usr/bin/hdiutil "\$@"
	STANDIN
	chmod +x "$scratch/bin/hdiutil"
}

test_it_writes_build_dist_pi_roam_dev_dmg() {
	local held name
	dmg_tree
	expect_success "$scratch/tree/scripts/dmg.sh" "$scratch/app/Pi Roam Dev.app" >/dev/null
	[ -f "$scratch/tree/build/dist/Pi-Roam-Dev.dmg" ] || fail "no DMG at build/dist/Pi-Roam-Dev.dmg"
	mkdir "$scratch/volume"
	hdiutil attach -quiet -nobrowse -readonly -noautoopen -mountpoint "$scratch/volume" \
		"$scratch/tree/build/dist/Pi-Roam-Dev.dmg"
	held="$(cd "$scratch/volume" && find . -mindepth 1 -maxdepth 1 | LC_ALL=C sort | tr '\n' ' ')"
	name="$(diskutil info "$scratch/volume" | sed -n 's/^ *Volume Name: *//p')"
	hdiutil detach -quiet "$scratch/volume" || hdiutil detach -quiet -force "$scratch/volume"
	[ "$held" = "./Applications ./Pi Roam Dev.app " ] || fail "the DMG holds $held"
	[ "$name" = "Pi Roam Dev" ] || fail "the volume is named $name"
}

test_a_busy_volume_is_tried_again_and_fails_after_3_tries() {
	dmg_tree
	stand_in_sleep
	stand_in_busy_hdiutil 2
	expect_success_saying "hdiutil made no image; again" \
		env PATH="$scratch/bin:$PATH" "$scratch/tree/scripts/dmg.sh" "$scratch/app/Pi Roam Dev.app"
	[ -f "$scratch/tree/build/dist/Pi-Roam-Dev.dmg" ] || fail "no DMG after the third try"
	rm "$scratch/runs"
	stand_in_busy_hdiutil 3
	expect_failure "hdiutil made no image in 3 tries" \
		env PATH="$scratch/bin:$PATH" "$scratch/tree/scripts/dmg.sh" "$scratch/app/Pi Roam Dev.app"
	[ ! -e "$scratch/tree/build/dist/Pi-Roam-Dev.dmg" ] || fail "a DMG after 3 failed tries"
}
