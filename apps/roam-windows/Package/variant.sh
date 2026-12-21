# shellcheck shell=bash
# The app's variant and its values (README, "Variants") for the shell scripts that pack, check or publish the app
# (tools/vm, Package/logos.sh, ci/), as the macOS app's scripts/variant.sh. Package/variants.conf defines each variant
# once; PowerShell reads it through variant.ps1. Sourced: . Package/variant.sh
#
#   variant    dev or public: PI_VARIANT's (unset: dev)
#   file_name  `Pi-Roam-Dev`: the bundle's file name before `_<version>.msixbundle`, on dl.earendil.com too

# Prints variants.conf's value of PI_<key>_<variant> ($1, $2); fails, saying why, for a variant other than dev or
# public, or a value variants.conf does not give.
variant_value() {
	local value
	case "$2" in
		dev | public) ;;
		*) echo "variant: $2 is not dev or public" >&2 && return 1 ;;
	esac
	value="$(sed -n "s/^PI_$1_$2 = //p" "$(dirname "${BASH_SOURCE[0]}")/variants.conf")"
	[ -n "$value" ] || {
		echo "variant: variants.conf has no PI_$1_$2" >&2
		return 1
	}
	printf '%s\n' "$value"
}

# Prints the variant whose channels on dl (PI_CHANNELS_<variant>) hold channel $1; fails, saying why, for a channel of
# neither.
channel_variant() {
	local variant channels
	for variant in dev public; do
		channels="$(variant_value CHANNELS "$variant")" || return 1
		[[ " $channels " != *" $1 "* ]] || {
			echo "$variant"
			return
		}
	done
	echo "variant: $1 is a channel of neither variant" >&2
	return 1
}

# Sets the variables above from PI_VARIANT; fails, saying why, as variant_value does.
# shellcheck disable=SC2034 # the variables are the sourcing script's
load_variant() {
	variant="${PI_VARIANT:-dev}"
	file_name="$(variant_value FILE "$variant")" || return 1
}
