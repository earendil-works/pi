# shellcheck shell=bash
# scripts/sparkle-tools.sh's pin (scripts/pins/pins.env) is the Sparkle version PiKit depends on exactly, so an update
# that changed one and missed the other fails here.

test_the_tools_pin_is_the_sparkle_pikit_depends_on() {
	local exact pins
	exact="$(sed -nE 's|.*sparkle-project/Sparkle", exact: "([0-9.]+)".*|\1|p' PiKit/Package.swift)"
	# sparkle-tools.sh sources the file: a second assignment would win over the first.
	pins="$(sed -n 's/^SPARKLE_VERSION=//p' scripts/pins/pins.env)"
	[ -n "$exact" ] && [ "$pins" = "$exact" ] || fail "pins.env has ${pins:-no version}, PiKit ${exact:-none}"
}
