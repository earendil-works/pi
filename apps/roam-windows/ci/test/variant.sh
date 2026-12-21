# shellcheck shell=bash
# Package/variant.sh, as CI's scripts read it: each variant's values as Package/variants.conf defines them, the variant
# dev when PI_VARIANT is unset; another variant, or a value variants.conf does not give, fails, saying so.

# shellcheck source=Package/variant.sh
source Package/variant.sh

test_each_variant_has_its_file_name() {
	PI_VARIANT=dev load_variant
	[ "$variant $file_name" = "dev Pi-Roam-Dev" ] || fail "dev: $variant $file_name"
	PI_VARIANT=public load_variant
	[ "$variant $file_name" = "public Pi-Roam" ] || fail "public: $variant $file_name"
}

test_no_variant_is_dev() {
	unset PI_VARIANT
	load_variant
	[ "$variant $file_name" = "dev Pi-Roam-Dev" ] || fail "unset: $variant $file_name"
}

test_a_value_is_the_variants() {
	[ "$(variant_value NAME dev)" = Earendil.PiRoamDev ] || fail "dev's name: $(variant_value NAME dev)"
	[ "$(variant_value NAME public)" = Earendil.PiRoam ] || fail "public's name: $(variant_value NAME public)"
}

test_another_variant_or_a_missing_value_fails() {
	PI_VARIANT=stable expect_failure "variant: stable is not dev or public" load_variant
	expect_failure "variant: variants.conf has no PI_NOTHING_dev" variant_value NOTHING dev
}
