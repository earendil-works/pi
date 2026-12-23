# shellcheck shell=bash
# What the release scripts' tests share (scripts/test-scripts.sh sources it, from apps/roam-mac): a scratch folder that
# goes with the test, an app holding Sparkle as the Release build embeds it, expectations on a script's outcome, and
# stand-ins of `sleep` and of dl.

scratch="$(mktemp -d "${TMPDIR:-/tmp}/pi-roam-mac-script-test.XXXXXX")"
trap 'chmod -R u+rwx "$scratch" 2>/dev/null; rm -rf "$scratch"' EXIT
# A command that fails a test by `set -e` says which, where: else a quiet one (a `codesign >/dev/null 2>&1`) ends the
# test with nothing said.
set -E
trap 'echo "failed ($?): $BASH_COMMAND, ${BASH_SOURCE[0]}:$LINENO" >&2' ERR

# The test fails, saying why.
fail() {
	echo "$*" >&2
	exit 1
}

# Runs the command after $1, which must fail, saying $1.
expect_failure() {
	local said message="$1"
	shift
	if said="$("$@" 2>&1)"; then fail "succeeded, expected to fail saying: $message"$'\n'"$said"; fi
	grep -qF -- "$message" <<<"$said" || fail "did not say: $message"$'\n'"$said"
}

# Runs the command given, which must succeed; prints what it said.
expect_success() {
	local said
	said="$("$@" 2>&1)" || fail "failed: $*"$'\n'"$said"
	echo "$said"
}

# Runs the command after $1, which must succeed saying $1. Not `expect_success … | grep -q`: grep stops reading at the
# first match, and the echo then fails on the closed pipe, which pipefail reports as the pipeline's failure.
expect_success_saying() {
	local said message="$1"
	shift
	said="$(expect_success "$@")"
	grep -qF -- "$message" <<<"$said" || fail "did not say: $message"$'\n'"$said"
}

# A Pi Roam Dev.app at $1 holding Sparkle.framework as the Release build embeds it (Sparkle's package artifact, without
# Headers, Modules and PrivateHeaders) and the checkout's Info.plist with the channel's feed and key and the app's
# bundle id and executable, the dev variant's.
sparkle_app() {
	local app="$1" framework="$1/Contents/Frameworks/Sparkle.framework" part
	mkdir -p "$1/Contents/Frameworks" "$1/Contents/MacOS"
	ditto PiKit/.build/artifacts/sparkle/Sparkle/Sparkle.xcframework/macos-arm64_x86_64/Sparkle.framework "$framework"
	for part in Headers Modules PrivateHeaders; do rm -rf "${framework:?}/$part" "$framework/Versions/B/$part"; done
	cp App/Info.plist "$app/Contents/Info.plist"
	plutil -replace SUFeedURL -string "$feed" "$app/Contents/Info.plist"
	plutil -replace SUPublicEDKey -string "$key" "$app/Contents/Info.plist"
	plutil -replace CFBundleIdentifier -string com.earendil.pi-roam.dev "$app/Contents/Info.plist"
	plutil -replace CFBundleExecutable -string "Pi Roam Dev" "$app/Contents/Info.plist"
	plutil -replace CFBundlePackageType -string APPL "$app/Contents/Info.plist"
}

# Signs ad hoc what sign-app.sh signs of the app at $1 (Sparkle inside out, then the app), with an executable for it.
sign_sparkle_app() {
	local part
	cp /usr/bin/true "$1/Contents/MacOS/Pi Roam Dev"
	grep -v '^#' scripts/pins/sparkle-code.txt | while read -r part; do
		codesign --force --sign - "$1/Contents/Frameworks/Sparkle.framework/$part" >/dev/null 2>&1
	done
	codesign --force --sign - "$1" >/dev/null 2>&1
}

# The nightly channel, as CI builds it.
feed=https://dl.earendil.com/pi-roam-mac-dev/nightly/appcast.xml
key="$(head -c 32 /dev/zero | tr '\0' '\7' | base64)"

# Ad hoc, whatever this Mac's .env says (an empty variable wins over the file).
export DEVELOPMENT_TEAM="" CODE_SIGN_IDENTITY=""

# A stand-in `sleep` on $scratch/bin, for a script run with $scratch/bin first on PATH: it records its argument in
# $scratch/slept, a line each, and sleeps 0.1 s.
stand_in_sleep() {
	mkdir -p "$scratch/bin"
	cat >"$scratch/bin/sleep" <<-STANDIN
		#!/bin/bash
		echo "\$1" >>"$scratch/slept"
		/bin/sleep 0.1
	STANDIN
	chmod +x "$scratch/bin/sleep"
}

# A stand-in of dl.earendil.com and GitHub's token endpoint serving $scratch/dl (scripts/test/stand-in-dl.py, which
# ends with the test); its origin is then $dl.
stand_in_dl() {
	mkdir -p "$scratch/dl"
	/usr/bin/python3 -I scripts/test/stand-in-dl.py "$scratch/dl" "$scratch/dl.port" >/dev/null 2>&1 &
	until [ -e "$scratch/dl.port" ]; do sleep 0.1; done
	# shellcheck disable=SC2034 # the tests' (scripts/test/*.sh), which test-scripts.sh sources after this file
	dl="http://127.0.0.1:$(cat "$scratch/dl.port")"
}
