#!/usr/bin/env bash
# Lists the Mach-O files in a folder (ERNDL-1375): thin or universal, whatever their mode or name, by their content
# (`file`'s MIME type), one path per line relative to the folder, in byte order. sign-app.sh signs the payload's code
# by this list, smoke-app.sh checks each signature on it.
#
#   ./scripts/macho.sh <folder>
set -euo pipefail
cd "${1:?usage: macho.sh <folder>}"
# A universal file gets a line of its own and one per architecture, `<path> (for architecture <arch>):`: the file's
# own line is the one kept.
find . -type f -print0 | xargs -0 file -N -F $'\t' --mime-type |
	awk -F '\t' '$2 ~ /x-mach-binary/ && $1 !~ / \(for architecture [^)]*\):$/ { sub(/^\.\//, "", $1); print $1 }' |
	LC_ALL=C sort
