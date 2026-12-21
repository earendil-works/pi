#!/bin/bash
# Builds the app as it ships, unsigned (ERNDL-1375), in the variant PI_VARIANT names (scripts/variant.sh; dev by
# default): a Release build without code signing, with the payload (scripts/payload.sh, which runs first: Node and this
# commit's Pi Roam) in Contents/Resources/runtime and the variant's LaunchAgent (scripts/launch-agent.sh). This is
# CI's build job, which holds no key (ERNDL-1089); scripts/sign-app.sh signs the result. The artifact travels as an
# archive that keeps file modes (scripts/app-zip.sh), not as loose files.
#
# The update channel comes from the environment (ERNDL-1383): PI_FEED_URL, its appcast, and PI_SPARKLE_PUBLIC_KEY, its
# EdDSA public key, go into the app's Info.plist (SUFeedURL, SUPublicEDKey): both, or neither, for an app with no
# updater; one alone fails the build.
#
# The version: CFBundleVersion is the commit's committer time in UTC to the minute (`202612100214`, ERNDL-1218,
# ERNDL-1384), which Sparkle orders builds by; scripts/channel.sh makes the same version from GitHub's committer time,
# so a change here changes it there too. The short version, the one people read, is Pi Roam's (apps/roam/package.json's
# `version`, `1.10.0`), which its releases raise.
#
#   ./scripts/build-app.sh   → build/<the variant's app> (build/Pi Roam Dev.app), unsigned; build/runtime must exist
set -euo pipefail
unset CDPATH
cd "$(dirname "$0")/.."
source scripts/variant.sh
source scripts/launch-agent.sh
load_variant || exit 1
load_launch_agent
case "${PI_FEED_URL:+feed}/${PI_SPARKLE_PUBLIC_KEY:+key}" in
	feed/ | /key) echo "build-app: PI_FEED_URL and PI_SPARKLE_PUBLIC_KEY go together: set both, or neither" >&2 && exit 1 ;;
esac
[ -d build/runtime ] || {
	echo "build-app: build/runtime is missing (scripts/payload.sh makes it)" >&2
	exit 1
}
short_version="$(plutil -extract version raw -o - ../roam/package.json)"
# Apple's rule for CFBundleShortVersionString: three integers, no pre-release part.
[[ "$short_version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || {
	echo "build-app: apps/roam/package.json's version $short_version is not three integers" >&2
	exit 1
}
version="$(TZ=UTC git log -1 --format=%cd --date='format-local:%Y%m%d%H%M')"

# Derived data of the variant's own: in another variant's, Xcode keeps that variant's files in the app (its icon).
xcodebuild -quiet -scheme Pi -configuration Release -derivedDataPath "build/dd-$variant" CODE_SIGNING_ALLOWED=NO \
	PI_VARIANT="$variant" PI_FEED_URL="${PI_FEED_URL:-}" PI_SPARKLE_PUBLIC_KEY="${PI_SPARKLE_PUBLIC_KEY:-}" \
	CURRENT_PROJECT_VERSION="$version" MARKETING_VERSION="$short_version" build
app="build/$app_name"
rm -rf "$app"
ditto "build/dd-$variant/Build/Products/Release/$app_name" "$app"
ditto build/runtime "$app/Contents/Resources/runtime"
mkdir -p "$app/$(dirname "$launch_agent_file")"
launch_agent >"$app/$launch_agent_file"
echo "$app"
