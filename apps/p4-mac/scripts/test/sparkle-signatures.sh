# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/sparkle-signatures.sh (ERNDL-1383), on an app whose Sparkle is signed ad hoc as sign-app.sh signs it: that
# passes; Autoupdate with an architecture missing, one added, or entitlements on one architecture fails.

autoupdate=Contents/Frameworks/Sparkle.framework/Versions/B/Autoupdate

# Checks the fixture app, signed as sign-app.sh signs it, after `$@` changed it (run in the app's folder; the framework
# and the app are signed again after).
check() {
	sparkle_app "$scratch/Pi Roam.app"
	sign_sparkle_app "$scratch/Pi Roam.app"
	(cd "$scratch/Pi Roam.app" && "$@")
	codesign --force --sign - "$scratch/Pi Roam.app/Contents/Frameworks/Sparkle.framework/Versions/B" 2>/dev/null
	codesign --force --sign - "$scratch/Pi Roam.app" 2>/dev/null
	scripts/sparkle-signatures.sh "$scratch/Pi Roam.app"
}

test_sparkle_signed_as_sign_app_signs_it_passes() {
	local said
	said="$(expect_success check true)"
	grep -q "Sparkle's 5 Mach-O files are signed as the app is" <<<"$said" || fail "no word of the files: $said"
}

test_an_architecture_missing_fails() {
	expect_failure "Autoupdate is arm64, not arm64 and x86_64" \
		check bash -c "lipo $autoupdate -thin arm64 -output $autoupdate && codesign --force --sign - $autoupdate"
}

test_an_architecture_added_fails() {
	lipo /usr/bin/true -thin arm64e -output "$scratch/arm64e"
	expect_failure "not arm64 and x86_64" check bash -c "
		lipo $autoupdate -thin x86_64 -output x86_64 && lipo $autoupdate -thin arm64 -output arm64 &&
		lipo -create x86_64 arm64 '$scratch/arm64e' -output $autoupdate && rm x86_64 arm64 &&
		codesign --force --sign - $autoupdate"
}

test_entitlements_on_one_architecture_fail() {
	cat >"$scratch/entitlements.plist" <<-PLIST
		<?xml version="1.0" encoding="UTF-8"?>
		<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
		<plist version="1.0"><dict><key>com.apple.security.cs.disable-library-validation</key><true/></dict></plist>
	PLIST
	expect_failure "Autoupdate (x86_64) has entitlements" check bash -c "
		lipo $autoupdate -thin x86_64 -output x86_64 && lipo $autoupdate -thin arm64 -output arm64 &&
		codesign --force --sign - --entitlements '$scratch/entitlements.plist' x86_64 && codesign --force --sign - arm64 &&
		lipo -create x86_64 arm64 -output $autoupdate && rm x86_64 arm64"
}
