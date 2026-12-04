#!/usr/bin/env bash
# Builds Pi.app as it ships, unsigned (ERNDL-1375): a Release build without code signing, with the payload
# (scripts/payload.sh, which runs first: Node and this commit's p4) in Contents/Resources/runtime. This is CI's build
# job, which holds no key (ERNDL-1089); scripts/sign-app.sh signs the result. The artifact travels as an archive that
# keeps file modes (`ditto -c -k --keepParent`), not as loose files.
#
#   ./scripts/build-app.sh   → build/Pi.app, unsigned (build/runtime must exist)
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d build/runtime ] || { echo "build-app: build/runtime is missing (scripts/payload.sh makes it)" >&2; exit 1; }

xcodebuild -quiet -scheme Pi -configuration Release -derivedDataPath build/dd CODE_SIGNING_ALLOWED=NO build
app=build/Pi.app
rm -rf "$app"
ditto build/dd/Build/Products/Release/Pi.app "$app"
ditto build/runtime "$app/Contents/Resources/runtime"
echo "$app"
