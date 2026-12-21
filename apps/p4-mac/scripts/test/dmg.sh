# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch): test-scripts.sh sources it first
# scripts/dmg.sh writes build/dist/Pi-Roam.dmg, where the release workflow takes it: a copy of the script in a tree of
# its own, so nothing is written into this checkout, on an app holding Sparkle signed ad hoc (lib.sh).

test_it_writes_build_dist_pi_roam_dmg() {
	mkdir -p "$scratch/tree/scripts" "$scratch/tree/Config"
	cp scripts/dmg.sh scripts/signing-identity.sh scripts/bounded "$scratch/tree/scripts/"
	cp Config/App.xcconfig "$scratch/tree/Config/"
	sparkle_app "$scratch/app/Pi Roam.app"
	sign_sparkle_app "$scratch/app/Pi Roam.app"
	expect_success "$scratch/tree/scripts/dmg.sh" "$scratch/app/Pi Roam.app" >/dev/null
	[ -f "$scratch/tree/build/dist/Pi-Roam.dmg" ] || fail "no DMG at build/dist/Pi-Roam.dmg"
}
