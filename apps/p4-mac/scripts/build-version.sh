#!/bin/bash
# The version of a build of this checkout (ERNDL-1218, ERNDL-1384, as p2-mac numbers its builds): its commit's
# committer time in UTC, to the minute, as CFBundleVersion, which Sparkle orders builds by (scripts/appcast.sh refuses
# a build not newer than its channel's), and that day as CFBundleShortVersionString, the version people read. Prints
# both, separated by a space: `202612100214 2026.12.10`. scripts/build-app.sh passes them to xcodebuild;
# scripts/channel.sh makes the same version from GitHub's committer time, so a change here changes it there too.
#
#   ./scripts/build-version.sh
set -euo pipefail
unset CDPATH
cd "$(dirname "$0")"
TZ=UTC git log -1 --format=%cd --date='format-local:%Y%m%d%H%M %Y.%m.%d'
