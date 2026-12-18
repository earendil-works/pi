# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/sign-app.sh's checks before its first signature (ERNDL-1383), on an app holding Sparkle as the Release build
# embeds it, with no payload: an app as built gets past them to the payload's check; the links, Sparkle's pins and the
# folders above it, and for a release the update policy (values and their types), each fail it otherwise; a pi-env folder
# without bin/ fails it at once. With a payload of a Node and a pi-env daemon, signed by a copy of the scripts pinning
# that Node, against a pi-env folder of that daemon, a changed Node or daemon fails it.

# What sign-app.sh says of the fixture app after `$@` changed it (run in the app's folder), signed as the environment
# says.
sign() {
	sparkle_app "$scratch/Pi Roam.app"
	mkdir -p "$scratch/pi-env/bin"
	(cd "$scratch/Pi Roam.app" && "$@")
	scripts/sign-app.sh "$scratch/Pi Roam.app" "$scratch/pi-env"
}

test_a_pi_env_folder_without_bin_fails() {
	sparkle_app "$scratch/Pi Roam.app"
	expect_failure "has no bin/ of pi-env's daemons" scripts/sign-app.sh "$scratch/Pi Roam.app" "$scratch"
}

framework=Contents/Frameworks/Sparkle.framework

test_an_app_as_built_reaches_the_payload_check() {
	expect_failure "runtime is missing" sign true
}

test_a_link_besides_the_list_fails() {
	expect_failure "the bundle's links are not scripts/pins/bundle-links.txt's" sign ln -s /tmp Contents/Resources
}

test_a_listed_link_pointing_elsewhere_fails() {
	expect_failure "$framework/Versions/Current does not point to B" \
		sign bash -c "rm $framework/Versions/Current && ln -s /tmp $framework/Versions/Current"
}

test_a_special_file_fails() {
	expect_failure "the bundle holds a special file" sign mkfifo Contents/pipe
}

test_a_changed_sparkle_file_fails() {
	expect_failure "Sparkle.framework is not what scripts/pins/sparkle-files.txt pins" \
		sign bash -c "printf x >>$framework/Versions/B/Updater.app/Contents/Info.plist"
}

test_a_sparkle_file_with_another_mode_fails() {
	expect_failure "Sparkle.framework is not what scripts/pins/sparkle-files.txt pins" \
		sign chmod 644 "$framework/Versions/B/Autoupdate"
}

test_a_missing_or_extra_sparkle_file_fails() {
	expect_failure "Sparkle.framework is not what scripts/pins/sparkle-files.txt pins" \
		sign rm -r "$framework/Versions/B/Resources/de.lproj"
	rm -rf "$scratch/Pi Roam.app"
	expect_failure "Sparkle.framework is not what scripts/pins/sparkle-files.txt pins" \
		sign touch "$framework/Versions/B/Resources/extra"
}

test_a_folder_another_account_cannot_enter_fails() {
	expect_failure "Contents/Frameworks is 700: another account cannot enter it" sign chmod 700 Contents/Frameworks
}

# Signs as a release of team ABCDE12345, with the channel given as `$1` and `$2`, by a stand-in identity: `security`
# first on the PATH, which shows a self-signed certificate of that team, as release-env.sh asks for it.
release() {
	local certificate="$scratch/certificate.pem" sha1
	/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 1 -keyout "$scratch/key.pem" -out "$certificate" \
		-subj "/CN=Developer ID Application: Test (ABCDE12345)/OU=ABCDE12345/O=Test/C=US" 2>/dev/null
	sha1="$(/usr/bin/openssl x509 -in "$certificate" -noout -fingerprint -sha1 | sed 's/.*=//; s/://g')"
	mkdir -p "$scratch/bin"
	cat >"$scratch/bin/security" <<-SECURITY
		#!/bin/sh
		case "\$1" in
			find-certificate) echo "SHA-1 hash: $sha1"; cat "$certificate" ;;
			find-identity) echo '  1) $sha1 "Developer ID Application: Test (ABCDE12345)"' ;;
		esac
	SECURITY
	chmod +x "$scratch/bin/security"
	PATH="$scratch/bin:$PATH" DEVELOPMENT_TEAM=ABCDE12345 CODE_SIGN_IDENTITY="Developer ID Application" \
		PI_FEED_URL="$1" PI_SPARKLE_PUBLIC_KEY="$2" sign "${@:3}"
}

test_a_release_with_the_channel_reaches_the_payload_check() {
	expect_failure "runtime is missing" release "$feed" "$key" true
}

test_a_release_without_the_channel_fails() {
	expect_failure "PI_FEED_URL is no https URL with a host" release "" "" true
}

test_a_release_of_another_channel_fails() {
	expect_failure "the app's feed is not PI_FEED_URL" \
		release https://dl.earendil.com/pi-mac-dev/stable/appcast.xml "$key" true
}

test_a_release_whose_feed_is_not_https_with_a_host_fails() {
	local url
	for url in http://dl.earendil.com/pi-mac-dev/nightly/appcast.xml https://:443/appcast.xml; do
		rm -rf "$scratch/Pi Roam.app"
		expect_failure "PI_FEED_URL is no https URL with a host" release "$url" "$key" true
	done
}

test_a_release_whose_key_is_no_key_fails() {
	expect_failure "PI_SPARKLE_PUBLIC_KEY is no 32-byte key in base64" release "$feed" "$(echo short | base64)" true
}

test_a_release_whose_key_is_no_string_fails() {
	expect_failure "the app's key is not PI_SPARKLE_PUBLIC_KEY, as a string" \
		release "$feed" "$key" plutil -replace SUPublicEDKey -data "$key" Contents/Info.plist
}

test_a_release_whose_feed_ends_in_a_newline_fails() {
	expect_failure "the app's feed is not PI_FEED_URL, as a string" \
		release "$feed" "$key" plutil -replace SUFeedURL -string "$feed"$'\n' Contents/Info.plist
}

test_a_release_with_a_sparkle_setting_of_another_type_fails() {
	expect_failure "the app's SUAutomaticallyUpdate is not App/Info.plist's" \
		release "$feed" "$key" plutil -replace SUAutomaticallyUpdate -string true Contents/Info.plist
}

test_a_release_with_another_sparkle_key_fails() {
	expect_failure "the app's Sparkle keys are not App/Info.plist's" \
		release "$feed" "$key" plutil -insert SUAllowsAutomaticUpdates -bool NO Contents/Info.plist
}

test_a_release_with_a_sparkle_setting_changed_fails() {
	expect_failure "the app's SUAutomaticallyUpdate is not App/Info.plist's" \
		release "$feed" "$key" plutil -replace SUAutomaticallyUpdate -bool NO Contents/Info.plist
}

test_a_release_with_another_key_fails() {
	expect_failure "the app's key is not PI_SPARKLE_PUBLIC_KEY" \
		release "$feed" "$(head -c 32 /dev/zero | tr '\0' '\10' | base64)" true
}

# Signs the fixture app with a payload of just a Node and one pi-env daemon, by a copy of the scripts whose pins name
# that Node, against a pi-env folder of that daemon, after `$@` changed it (run in the app's folder).
sign_payload() {
	local runtime="$scratch/Pi Roam.app/Contents/Resources/runtime" tree="$scratch/tree"
	local pi_env="$runtime/pi-roam/node_modules/@earendil-works/pi-env"
	sparkle_app "$scratch/Pi Roam.app"
	mkdir -p "$runtime/node/bin" "$pi_env/bin/pi-env-darwin-arm64" "$tree/App"
	cp /usr/bin/true "$runtime/node/bin/node"
	echo daemon >"$pi_env/bin/pi-env-darwin-arm64/pi-env"
	chmod 755 "$pi_env/bin/pi-env-darwin-arm64/pi-env"
	cp -R scripts Config "$tree/"
	cp App/Info.plist App/Pi.entitlements "$tree/App/"
	sed -i '' "s/^NODE_BINARY_SHA256=.*/NODE_BINARY_SHA256=$(shasum -a 256 <"$runtime/node/bin/node" | cut -c1-64)/" \
		"$tree/scripts/pins/pins.env"
	mkdir -p "$scratch/pi-env"
	cp -Rp "$pi_env/bin" "$scratch/pi-env/"
	(cd "$scratch/Pi Roam.app" && "$@")
	"$tree/scripts/sign-app.sh" "$scratch/Pi Roam.app" "$scratch/pi-env"
}

test_a_payload_as_pinned_reaches_the_code_check() {
	expect_failure "payload-code:" sign_payload true
}

test_a_changed_node_fails() {
	expect_failure "node/bin/node is not the pinned Node" \
		sign_payload bash -c "printf x >>Contents/Resources/runtime/node/bin/node"
}

test_a_changed_daemon_fails() {
	expect_failure "pi-env's daemons are not those of " sign_payload bash -c \
		"printf x >>Contents/Resources/runtime/pi-roam/node_modules/@earendil-works/pi-env/bin/pi-env-darwin-arm64/pi-env"
}
