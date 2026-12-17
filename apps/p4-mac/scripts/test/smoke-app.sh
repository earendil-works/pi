# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/smoke-app.sh's signature stage, on an app built from this checkout's commit, signed ad hoc as sign-app.sh
# signs it. Sparkle (ERNDL-1383): signed otherwise, it fails the smoke test with sparkle-signatures.sh's word as its
# last, so smoke-app.sh runs that check and fails by its failure (a check whose failure it ignored would say the same,
# then fail later on the missing payload). The payload's code (ERNDL-1089): the files of scripts/pins/payload-code.txt,
# each there and of its one architecture, read from the list, not found by a scan of every file; one missing or of
# another architecture fails it, named.

test_sparkle_signed_otherwise_fails() {
	cat >"$scratch/entitlements.plist" <<-PLIST
		<?xml version="1.0" encoding="UTF-8"?>
		<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
		<plist version="1.0"><dict><key>com.apple.security.cs.disable-library-validation</key><true/></dict></plist>
	PLIST
	local app="$scratch/Pi Roam.app"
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

# Pi Roam.app at $1 holding Sparkle signed as sign-app.sh signs it and a payload of the code of
# scripts/pins/payload-code.txt, each file a small program of its architecture signed with sign-app.sh's identifier
# (Node with its entitlements), less the files named after $1; the app sealed over it all.
payload_app() {
	local app="$1" runtime="$1/Contents/Resources/runtime" path suffix architecture options
	shift
	sparkle_app "$app"
	mkdir -p "$runtime"
	echo "{\"commit\": \"$(git rev-parse --verify HEAD)-dirty\"}" >"$runtime/build.json"
	echo 'int main(void) { return 0; }' >"$scratch/main.c"
	while IFS=$'\t' read -r path suffix architecture; do
		case " $* " in *" $path "*) continue ;; esac
		mkdir -p "$(dirname "$runtime/$path")"
		cc -arch "$architecture" -o "$runtime/$path" "$scratch/main.c"
		options=(--identifier "com.earendil.pi.dev.$suffix")
		if [ "$path" = node/bin/node ]; then options+=(--entitlements scripts/pins/node.entitlements); fi
		codesign --force --sign - "${options[@]}" "$runtime/$path" 2>/dev/null
	done < <(grep -v -e '^#' -e '^$' scripts/pins/payload-code.txt)
	sign_sparkle_app "$app"
	codesign --force --sign - --entitlements App/Pi.entitlements "$app" 2>/dev/null
}

test_the_payloads_listed_code_signed_as_sign_app_signs_it_passes_the_signatures() {
	local said
	payload_app "$scratch/Pi Roam.app"
	# It fails later, at the copy (no MANIFEST): past the signatures.
	said="$(scripts/smoke-app.sh "$scratch/Pi Roam.app" 2>&1)" && fail "it passed: $said"
	grep -qF "smoke: the payload's 4 Mach-O files are signed as the app is" <<<"$said" || fail "$said"
}

test_a_listed_file_missing_fails_named() {
	payload_app "$scratch/Pi Roam.app" pi-roam/node_modules/@esbuild/darwin-arm64/bin/esbuild
	expect_failure "smoke: pi-roam/node_modules/@esbuild/darwin-arm64/bin/esbuild is missing" \
		scripts/smoke-app.sh "$scratch/Pi Roam.app"
}

test_a_listed_file_of_another_architecture_fails_named() {
	local node="$scratch/Pi Roam.app/Contents/Resources/runtime/node/bin/node"
	payload_app "$scratch/Pi Roam.app"
	cc -arch x86_64 -o "$node" "$scratch/main.c"
	codesign --force --sign - --identifier com.earendil.pi.dev.node --entitlements scripts/pins/node.entitlements \
		"$node" 2>/dev/null
	codesign --force --sign - --entitlements App/Pi.entitlements "$scratch/Pi Roam.app" 2>/dev/null
	expect_failure "smoke: node/bin/node is no Mach-O file of arm64 alone" scripts/smoke-app.sh "$scratch/Pi Roam.app"
}
