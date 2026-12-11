# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/smoke-app.sh's Sparkle stage (ERNDL-1383), on an app built from this checkout's commit with no payload,
# signed ad hoc as sign-app.sh signs it: Sparkle signed otherwise fails the smoke test with sparkle-signatures.sh's
# word as its last, so smoke-app.sh runs that check and fails by its failure (a check whose failure it ignored would
# say the same, then fail later on the missing payload).

test_sparkle_signed_otherwise_fails() {
	cat >"$scratch/entitlements.plist" <<-PLIST
		<?xml version="1.0" encoding="UTF-8"?>
		<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
		<plist version="1.0"><dict><key>com.apple.security.cs.disable-library-validation</key><true/></dict></plist>
	PLIST
	local app="$scratch/Pi.app"
	sparkle_app "$app"
	mkdir -p "$app/Contents/Resources/runtime"
	echo "{\"commit\": \"$(git rev-parse --verify HEAD)-dirty\"}" >"$app/Contents/Resources/runtime/build.json"
	sign_sparkle_app "$app"
	codesign --force --sign - --entitlements "$scratch/entitlements.plist" \
		"$app/Contents/Frameworks/Sparkle.framework/Versions/B/Autoupdate" 2>/dev/null
	codesign --force --sign - "$app/Contents/Frameworks/Sparkle.framework/Versions/B" 2>/dev/null
	codesign --force --sign - --entitlements App/Pi.entitlements "$app" 2>/dev/null
	local said
	if said="$(scripts/smoke-app.sh "$app" 2>&1)"; then fail "it passed: $said"; fi
	case "$(tail -1 <<<"$said")" in
		"sparkle-signatures: Autoupdate ("*") has entitlements: "*) ;;
		*) fail "it did not fail by Sparkle's entitlements: $said" ;;
	esac
}
