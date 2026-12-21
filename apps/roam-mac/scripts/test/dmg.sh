# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch): test-scripts.sh sources it first
# scripts/dmg.sh writes build/dist/<the variant's file name>.dmg, where the release workflow takes it, holding the app
# and the link to Applications on a volume named after the app: a copy of the script in a tree of its own, so nothing
# is written into this checkout, on an app holding Sparkle signed ad hoc (lib.sh).

test_it_writes_build_dist_pi_roam_dev_dmg() {
	local held name
	mkdir -p "$scratch/tree/scripts" "$scratch/tree/Config"
	cp scripts/dmg.sh scripts/signing-identity.sh scripts/variant.sh scripts/bounded "$scratch/tree/scripts/"
	cp Config/App.xcconfig "$scratch/tree/Config/"
	sparkle_app "$scratch/app/Pi Roam Dev.app"
	sign_sparkle_app "$scratch/app/Pi Roam Dev.app"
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
