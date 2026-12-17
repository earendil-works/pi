# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch): test-scripts.sh sources it first
# scripts/dmg.sh's last line, `<path>: <n> bytes`, which the release workflow takes the DMG's path from (a picked commit
# from before the rename writes `build/dist/Pi.dmg`): a copy of the script in a tree of its own, so nothing is written
# into this checkout, on an app holding Sparkle signed ad hoc (lib.sh).

test_its_last_line_names_the_dmg_it_wrote() {
	mkdir -p "$scratch/tree/scripts" "$scratch/tree/Config"
	cp scripts/dmg.sh scripts/release-env.sh scripts/bounded "$scratch/tree/scripts/"
	cp Config/App.xcconfig "$scratch/tree/Config/"
	sparkle_app "$scratch/app/Pi Roam.app"
	sign_sparkle_app "$scratch/app/Pi Roam.app"
	local said last
	said="$(expect_success "$scratch/tree/scripts/dmg.sh" "$scratch/app/Pi Roam.app")"
	last="$(tail -n 1 <<<"$said")"
	[[ $last =~ ^build/dist/Pi-Roam\.dmg:\ [0-9]+\ bytes$ ]] || fail "the last line is not the DMG's: $said"
	[ -f "$scratch/tree/${last%: * bytes}" ] || fail "no DMG at the path it printed: $last"
}
