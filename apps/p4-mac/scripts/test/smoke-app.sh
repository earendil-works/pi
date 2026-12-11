# scripts/smoke-app.sh's Sparkle stage (ERNDL-1383), on an app built from this checkout's commit with no payload,
# signed ad hoc as sign-app.sh signs it: Sparkle as signed lets it go on to the payload's checks; Sparkle with an
# entitled slice stops it there, before the payload is checked or copied.

# What smoke-app.sh says of the fixture app after `$@` changed it (run in the app's folder; the framework and the app
# are signed again after).
smoke() {
	sparkle_app "$scratch/Pi.app"
	mkdir -p "$scratch/Pi.app/Contents/Resources/runtime"
	echo "{\"commit\": \"$(git rev-parse --verify HEAD)-dirty\"}" >"$scratch/Pi.app/Contents/Resources/runtime/build.json"
	sign_sparkle_app "$scratch/Pi.app"
	(cd "$scratch/Pi.app" && "$@")
	codesign --force --sign - "$scratch/Pi.app/Contents/Frameworks/Sparkle.framework/Versions/B" 2>/dev/null
	codesign --force --sign - --entitlements App/Pi.entitlements "$scratch/Pi.app" 2>/dev/null
	scripts/smoke-app.sh "$scratch/Pi.app"
}

test_sparkle_as_signed_goes_on_to_the_payload() {
	expect_failure "payload-code:" smoke true
}

test_sparkle_signed_otherwise_stops_before_the_payload() {
	cat >"$scratch/entitlements.plist" <<-PLIST
		<?xml version="1.0" encoding="UTF-8"?>
		<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
		<plist version="1.0"><dict><key>com.apple.security.cs.disable-library-validation</key><true/></dict></plist>
	PLIST
	local said
	said="$(smoke codesign --force --sign - --entitlements "$scratch/entitlements.plist" \
		Contents/Frameworks/Sparkle.framework/Versions/B/Autoupdate 2>&1)" && fail "it passed"
	grep -q "sparkle-signatures: Autoupdate (.*) has entitlements" <<<"$said" || fail "no word of the entitlements: $said"
	! grep -q "payload-code:" <<<"$said" || fail "it went on to the payload: $said"
}
