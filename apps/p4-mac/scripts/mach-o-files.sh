#!/bin/bash
# The Mach-O files in a folder by content (`file`'s MIME type), thin or universal, whatever their mode or name: their
# paths in it, one per line, in byte order. Read by scripts/payload-code.sh (the payload's code) and
# scripts/sparkle-signatures.sh (Sparkle's). `file -0` ends a file's own name with a NUL, so no name is read by its characters
# (a tab, or one that looks like the `<path> (for architecture <arch>):` lines a universal file adds, which carry no NUL
# and are skipped). A name with a newline would print as two lines: the callers' folders hold none.
#
#   ./scripts/mach-o-files.sh <folder>
set -euo pipefail
unset CDPATH
cd "${1:?usage: mach-o-files.sh <folder>}"
find . -type f -print0 | xargs -0 file -N -0 --mime-type |
	perl -ne 'print "$1\n" if m{^\./([^\0]*)\0: .*x-mach-binary}' | LC_ALL=C sort
