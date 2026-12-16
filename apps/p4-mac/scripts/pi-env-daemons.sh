#!/bin/bash
# A pi-env package's daemons as scripts/pins/pi-env-daemons.txt pins them (ERNDL-1376): `<sha256> <mode> <path>` for
# each file in its bin/ and `folder <mode> <path>/` for each folder, bin/ included, in byte order of the path.
# sign-app.sh compares the payload's pi-env with the list before the first signature (apps/p4/scripts/install-pieces.ts
# lists the release's bin/ the same way); neither compares the package's version (the list's header says why).
# Moving the pins, from a released package (`npm pack @earendil-works/pi-env@<version>`, unpacked):
#
#   ./scripts/pi-env-daemons.sh <pi-env package folder>
set -euo pipefail
unset CDPATH
cd "${1:?usage: pi-env-daemons.sh <pi-env package folder>}"
{
	find bin -type f
	find bin -type d | sed 's|$|/|'
} | LC_ALL=C sort | while IFS= read -r path; do
	case "$path" in
		*/) echo "folder $(stat -f %Lp "$path") $path" ;;
		*) echo "$(shasum -a 256 <"$path" | cut -c1-64) $(stat -f %Lp "$path") $path" ;;
	esac
done
