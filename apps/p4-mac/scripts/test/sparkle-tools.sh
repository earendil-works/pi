# shellcheck shell=bash
# scripts/sparkle-tools.sh's pin (ERNDL-1384): Sparkle is one version everywhere this checkout names it, the package
# PiKit depends on exactly (Package.swift) and resolved (Package.resolved), the framework the app embeds
# (scripts/sparkle-files.txt's header) and the command-line tools CI's publish job runs (scripts/sparkle.env), so a
# Sparkle update that changed one and missed another fails here.

test_sparkle_is_one_version() {
	local package
	package="$(sed -n 's|.*sparkle-project/Sparkle", exact: "\([0-9.]*\)".*|\1|p' PiKit/Package.swift)"
	[ -n "$package" ] || fail "PiKit/Package.swift names no exact Sparkle version"
	[ "$(plutil -extract pins.0.state.version raw -o - PiKit/Package.resolved)" = "$package" ] ||
		fail "Package.resolved is not Sparkle $package"
	[ "$(sed -n '1s/^# Sparkle \([0-9.]*\) .*/\1/p' scripts/sparkle-files.txt)" = "$package" ] ||
		fail "scripts/sparkle-files.txt is not Sparkle $package"
	[ "$(sed -n 's/^SPARKLE_VERSION=//p' scripts/sparkle.env)" = "$package" ] ||
		fail "scripts/sparkle.env is not Sparkle $package"
}
