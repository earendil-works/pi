# shellcheck shell=bash
# The app's variant and its names (README, "Variants"), sourced by the scripts and steps that pick, check or publish a
# release (pi-roam-windows-release.yml's pick, ci/publish.sh). PI_VARIANT names it: dev (unset: dev) or public. Its
# names are Package/variants.conf's, which defines each variant once and which the packaging scripts read too:
#
#   variant    dev or public
#   name       `Earendil.PiRoamDev`: the package's identity name
#   file_name  `Pi-Roam-Dev`: the bundle's file name before `_<version>.msixbundle`, on dl.earendil.com too

# Sets the variables above from PI_VARIANT; fails, saying why, for any other variant.
# shellcheck disable=SC2034 # the variables are the sourcing script's
load_variant() {
	local config
	config="$(dirname "${BASH_SOURCE[0]}")/../Package/variants.conf"
	variant="${PI_VARIANT:-dev}"
	case "$variant" in
		dev | public) ;;
		*) echo "variant: PI_VARIANT is $variant, not dev or public" >&2 && return 1 ;;
	esac
	name="$(sed -n "s/^PI_NAME_$variant = //p" "$config")"
	file_name="$(sed -n "s/^PI_FILE_$variant = //p" "$config")"
	[ -n "$name" ] && [ -n "$file_name" ] || {
		echo "variant: $config names no identity and file name of $variant" >&2
		return 1
	}
}
