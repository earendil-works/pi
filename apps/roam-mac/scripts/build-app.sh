#!/bin/bash
# Builds Pi Roam.app as it ships, unsigned (ERNDL-1375): a Release build without code signing, with the payload
# (scripts/payload.sh, which runs first: Node and this commit's Pi Roam) in Contents/Resources/runtime. This is CI's
# build job, which holds no key (ERNDL-1089); scripts/sign-app.sh signs the result. The artifact travels as an archive
# that keeps file modes (`ditto -c -k --keepParent`), not as loose files.
#
# The update channel comes from the environment (ERNDL-1383): PI_FEED_URL, its appcast, and PI_SPARKLE_PUBLIC_KEY, its
# EdDSA public key, go into the app's Info.plist (SUFeedURL, SUPublicEDKey): both, or neither, for an app with no
# updater; one alone fails the build.
#
# The version is the commit's (ERNDL-1218, ERNDL-1384): CFBundleVersion its committer time in UTC to the minute
# (`202612100214`), which Sparkle orders builds by, the short version that day (`2026.12.10`), the one people read.
# scripts/channel.sh makes the same version from GitHub's committer time, so a change here changes it there too.
#
#   ./scripts/build-app.sh   → build/Pi Roam.app, unsigned (build/runtime must exist)
set -euo pipefail
unset CDPATH
cd "$(dirname "$0")/.."
case "${PI_FEED_URL:+feed}/${PI_SPARKLE_PUBLIC_KEY:+key}" in
	feed/ | /key) echo "build-app: PI_FEED_URL and PI_SPARKLE_PUBLIC_KEY go together: set both, or neither" >&2 && exit 1 ;;
esac
[ -d build/runtime ] || {
	echo "build-app: build/runtime is missing (scripts/payload.sh makes it)" >&2
	exit 1
}
versions="$(TZ=UTC git log -1 --format=%cd --date='format-local:%Y%m%d%H%M %Y.%m.%d')"
read -r version short_version <<<"$versions"

xcodebuild -quiet -scheme Pi -configuration Release -derivedDataPath build/dd CODE_SIGNING_ALLOWED=NO \
	PI_FEED_URL="${PI_FEED_URL:-}" PI_SPARKLE_PUBLIC_KEY="${PI_SPARKLE_PUBLIC_KEY:-}" \
	CURRENT_PROJECT_VERSION="$version" MARKETING_VERSION="$short_version" build
app="build/Pi Roam.app"
rm -rf "$app"
ditto "build/dd/Build/Products/Release/Pi Roam.app" "$app"
ditto build/runtime "$app/Contents/Resources/runtime"
echo "$app"
