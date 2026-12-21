# shellcheck shell=bash
# ci/variant.sh: each variant's names as Package/variants.conf defines them, dev when PI_VARIANT is unset; any other
# variant fails, saying so.

# shellcheck source=ci/variant.sh
source ci/variant.sh

test_each_variant_has_its_identity_and_file_name() {
	PI_VARIANT=dev load_variant
	[ "$variant $name $file_name" = "dev Earendil.PiRoamDev Pi-Roam-Dev" ] || fail "dev: $variant $name $file_name"
	PI_VARIANT=public load_variant
	[ "$variant $name $file_name" = "public Earendil.PiRoam Pi-Roam" ] || fail "public: $variant $name $file_name"
}

test_no_variant_is_dev() {
	unset PI_VARIANT
	load_variant
	[ "$variant $name $file_name" = "dev Earendil.PiRoamDev Pi-Roam-Dev" ] || fail "unset: $variant $name $file_name"
}

test_another_variant_fails() {
	PI_VARIANT=stable expect_failure "PI_VARIANT is stable, not dev or public" load_variant
}
