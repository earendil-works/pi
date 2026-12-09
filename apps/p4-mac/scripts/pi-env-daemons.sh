#!/usr/bin/env bash
# A pi-env package's daemons as scripts/pi-env-daemons.txt pins them (ERNDL-1376): `version <version>` (its
# package.json's), then `<sha256> <mode> <path>` for each file in its bin/ and `folder <mode> <path>/` for each folder,
# bin/ included, in byte order of the path. payload.sh compares the checkout's packages/env with the list before it
# builds, sign-app.sh the payload's pi-env before the first signature.
# A pi-env version changes the list, from its released package (`npm pack @earendil-works/pi-env@<version>`, unpacked):
#
#   ./scripts/pi-env-daemons.sh <pi-env package folder>
set -euo pipefail
cd "${1:?usage: pi-env-daemons.sh <pi-env package folder>}"
echo "version $(plutil -extract version raw -o - package.json)"
{ find bin -type f; find bin -type d | sed 's|$|/|'; } | LC_ALL=C sort | while IFS= read -r path; do
	case "$path" in
		*/) echo "folder $(stat -f %Lp "$path") $path" ;;
		*) echo "$(shasum -a 256 <"$path" | cut -c1-64) $(stat -f %Lp "$path") $path" ;;
	esac
done
