# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/sign-app.sh's signing policy, on an app holding Sparkle as the Release build embeds it: a special file, a link
# leaving its folder, a folder another account cannot enter, and for a release the update policy (values and their
# types) each fail it. With a payload of the listed code, small programs of their architectures, a Node the copied
# scripts pin and the variant's LaunchAgent, it signs ad hoc and checks every signature; native code anywhere else, a
# listed file of another architecture, a changed Node, a missing or changed LaunchAgent, or an app of the other variant
# fails it.

# What sign-app.sh says of the fixture app after `$@` changed it (run in the app's folder), signed as the environment
# says.
sign() {
	sparkle_app "$scratch/Pi Roam Dev.app"
	(cd "$scratch/Pi Roam Dev.app" && "$@")
	scripts/sign-app.sh "$scratch/Pi Roam Dev.app"
}

test_an_app_as_built_reaches_the_payload_check() {
	expect_failure "runtime is missing" sign true
}

test_a_special_file_fails() {
	expect_failure "the bundle holds a special file" sign mkfifo Contents/pipe
}

test_an_absolute_link_fails() {
	expect_failure "Contents/tmp points outside its folder: /tmp" sign ln -s /tmp Contents/tmp
}

test_a_link_climbing_out_of_its_folder_fails() {
	expect_failure "Contents/up points outside its folder: ../.." sign ln -s ../.. Contents/up
}

test_a_folder_another_account_cannot_enter_fails() {
	expect_failure "Contents/Frameworks is 700: another account cannot enter it" sign chmod 700 Contents/Frameworks
}

# Signs as a release of team ABCDE12345, with the channel given as `$1` and `$2`, by a stand-in identity: `security`
# first on the PATH, which shows a self-signed certificate of that team, as signing-identity.sh asks for it.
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
		release https://dl.earendil.com/pi-roam-mac-dev/stable/appcast.xml "$key" true
}

test_a_release_whose_feed_is_not_https_with_a_host_fails() {
	local url
	for url in http://dl.earendil.com/pi-roam-mac-dev/nightly/appcast.xml https://:443/appcast.xml; do
		rm -rf "$scratch/Pi Roam Dev.app"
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

# Signs the fixture app with a payload of scripts/pins/payload-code.txt's files, each a small program of its
# architecture, a pi-env daemon of Linux and the variant's LaunchAgent as build-app.sh writes it, by a copy of the
# scripts whose pins name that Node, after `$@` changed it (run in the app's folder).
sign_payload() {
	local runtime="$scratch/Pi Roam Dev.app/Contents/Resources/runtime" tree="$scratch/tree" path architecture
	sparkle_app "$scratch/Pi Roam Dev.app"
	cp /usr/bin/true "$scratch/Pi Roam Dev.app/Contents/MacOS/Pi Roam Dev"
	echo 'int main(void) { return 0; }' >"$scratch/main.c"
	while IFS=$'\t' read -r path _ architecture; do
		mkdir -p "$(dirname "$runtime/$path")"
		cc -arch "$architecture" -o "$runtime/$path" "$scratch/main.c"
	done < <(grep -v -e '^#' -e '^$' scripts/pins/payload-code.txt)
	mkdir -p "$runtime/pi-roam/node_modules/@earendil-works/pi-env/bin/pi-env-linux-x64"
	printf '\177ELF\2\1\1' >"$runtime/pi-roam/node_modules/@earendil-works/pi-env/bin/pi-env-linux-x64/pi-env"
	(
		source scripts/variant.sh
		source scripts/launch-agent.sh
		load_variant
		load_launch_agent
		mkdir -p "$scratch/Pi Roam Dev.app/$(dirname "$launch_agent_file")"
		launch_agent >"$scratch/Pi Roam Dev.app/$launch_agent_file"
	)
	mkdir -p "$tree/App"
	cp -R scripts Config "$tree/"
	cp App/Info.plist App/Pi.entitlements "$tree/App/"
	(cd "$scratch/Pi Roam Dev.app" && "$@")
	sed -i '' "s/^NODE_BINARY_SHA256=.*/NODE_BINARY_SHA256=$(shasum -a 256 <"$runtime/node/bin/node" | cut -c1-64)/" \
		"$tree/scripts/pins/pins.env"
	"$tree/scripts/sign-app.sh" "$scratch/Pi Roam Dev.app"
}

test_a_payload_as_listed_is_signed_and_its_signatures_checked() {
	local said
	said="$(expect_success sign_payload true)"
	grep -q '^signed .*/Pi Roam Dev.app (-)$' <<<"$said" || fail "$said"
	grep -q '^[0-9a-f]\{64\} [0-9]* node/bin/node$' "$scratch/Pi Roam Dev.app/Contents/Resources/runtime/MANIFEST" ||
		fail "no MANIFEST line for Node"
	codesign -d --entitlements - --xml "$scratch/Pi Roam Dev.app/Contents/Resources/runtime/node/bin/node" 2>/dev/null |
		grep -q com.apple.security.cs.allow-jit || fail "Node has not its entitlements"
}

test_native_code_where_none_belongs_fails() {
	expect_failure "native code where none belongs (mach-o): Contents/Resources/tool" \
		sign_payload cp /usr/bin/true Contents/Resources/tool
}

test_a_daemon_of_another_system_outside_pi_envs_bin_fails() {
	expect_failure "native code where none belongs (elf): Contents/Resources/runtime/lib.so" \
		sign_payload bash -c "printf '\177ELF\2\1\1' >Contents/Resources/runtime/lib.so"
}

test_a_listed_file_of_another_architecture_fails() {
	expect_failure "pi-roam/node_modules/@esbuild/darwin-arm64/bin/esbuild is no Mach-O file of arm64" \
		sign_payload bash -c "echo 'int main(void) { return 0; }' | cc -arch x86_64 -x c - \
			-o Contents/Resources/runtime/pi-roam/node_modules/@esbuild/darwin-arm64/bin/esbuild"
}

test_a_node_other_than_the_pinned_one_fails() {
	local runtime="$scratch/Pi Roam Dev.app/Contents/Resources/runtime"
	sparkle_app "$scratch/Pi Roam Dev.app"
	mkdir -p "$runtime/node/bin"
	cp /usr/bin/true "$runtime/node/bin/node"
	expect_failure "node/bin/node is not the pinned Node" scripts/sign-app.sh "$scratch/Pi Roam Dev.app"
}

test_a_missing_or_changed_launch_agent_fails() {
	local plist=Contents/Library/LaunchAgents/com.earendil.pi-roam.dev.pi-env-agent.plist
	expect_failure "$plist is not the variant's" sign_payload rm "$plist"
	rm -rf "$scratch/Pi Roam Dev.app" "$scratch/tree"
	expect_failure "$plist is not the variant's" sign_payload plutil -replace RunAtLoad -bool NO "$plist"
}

test_an_app_of_the_other_variant_fails() {
	PI_VARIANT=public expect_failure "the app's bundle id is not com.earendil.pi-roam" sign_payload true
}
