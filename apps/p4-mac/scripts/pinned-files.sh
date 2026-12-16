#!/bin/bash
# A folder's entries as scripts/pins/sparkle-files.txt pins them: `<sha256> <mode> <path>` for each file, `folder <mode>
# <path>/` for each folder, the folder itself included, and `link <target> <path>` for each link, in byte order of the
# path, its paths starting with the folder's name (the form of scripts/pins/pi-env-daemons.txt, plus links).
#
#   ./scripts/pinned-files.sh <parent folder> <folder in it>
set -euo pipefail
unset CDPATH
cd "${1:?usage: pinned-files.sh <parent folder> <folder in it>}"
folder="${2:?usage: pinned-files.sh <parent folder> <folder in it>}"
{
	find "$folder" ! -type d
	find "$folder" -type d | sed 's|$|/|'
} | LC_ALL=C sort | while IFS= read -r path; do
	if [ -L "$path" ]; then
		echo "link $(readlink "$path") $path"
	elif [ -d "$path" ]; then
		echo "folder $(stat -f %Lp "$path") $path"
	else
		echo "$(shasum -a 256 <"$path" | cut -c1-64) $(stat -f %Lp "$path") $path"
	fi
done
