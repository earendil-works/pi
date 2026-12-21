#!/bin/bash
# A pi-env folder's daemons (ERNDL-1376): `<sha256> <mode> <path>` for each file in its bin/ and `folder <mode> <path>/`
# for each folder, bin/ included, in byte order of the path. sign-app.sh compares the payload's pi-env with the daemons
# the run built (CI's env-daemons.yml artifacts, laid out as pi-env's bin/) this way before the first signature.
#
#   ./scripts/pi-env-daemons.sh <pi-env folder>
set -euo pipefail
unset CDPATH
cd "${1:?usage: pi-env-daemons.sh <pi-env folder>}"
{
	find bin -type f
	find bin -type d | sed 's|$|/|'
} | LC_ALL=C sort | while IFS= read -r path; do
	case "$path" in
		*/) echo "folder $(stat -f %Lp "$path") $path" ;;
		*) echo "$(shasum -a 256 <"$path" | cut -c1-64) $(stat -f %Lp "$path") $path" ;;
	esac
done
