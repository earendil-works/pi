#!/usr/bin/env bash
# Lists the Mach-O files in a folder (ERNDL-1375): thin or universal, whatever their mode or name, by their content
# (`file`'s MIME type), one path per line relative to the folder, in byte order. sign-app.sh signs the payload's code
# by this list, smoke-app.sh checks each signature on it.
#
#   ./scripts/macho.sh <folder>
set -euo pipefail
cd "${1:?usage: macho.sh <folder>}"
# `file -0` ends a file's own name with a NUL, so no name is read by its characters (a tab, or one that looks like the
# `<path> (for architecture <arch>):` lines a universal file adds, which carry no NUL and are skipped). A newline in a
# name splits its line: the part left names no file of the payload's code, and sign-app.sh then fails.
find . -type f -print0 | xargs -0 file -N -0 --mime-type |
	perl -ne 'print "$1\n" if m{^\./([^\0]*)\0: .*x-mach-binary}' | LC_ALL=C sort
