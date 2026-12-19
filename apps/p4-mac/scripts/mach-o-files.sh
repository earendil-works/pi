#!/bin/bash
# The Mach-O files in a folder by content, thin or universal, whatever their mode or name: their paths in it, one per
# line, in byte order. Read by scripts/payload-code.sh (the payload's code) and scripts/sparkle-signatures.sh
# (Sparkle's). Each file's first 8 bytes decide, by the rules of macOS's `file` (its magic, /usr/share/file/magic/mach
# and cafebabe), which this once ran over every file: a minute for a payload of 34,000 files, where reading 8 bytes of
# each takes a second.
#
#   - thin: the first word, either byte order, is 0xfeedface (32-bit) or 0xfeedfacf (64-bit);
#   - universal: the first word, big-endian as such a header always is, is 0xcafebabe, or 0xcafebabf (64-bit offsets,
#     which `file` does not know yet), and the next word, the number of architectures, is 1 to 24 (`file`'s range: the
#     most CPU types there are). Java's class files start with 0xcafebabe too: their next word is a version, 45 or
#     more (`file` takes above 30 for Java), so no class file is listed.
#
# Names reach perl NUL-separated, so none is read by its characters; a name with a newline would print as two lines:
# the callers' folders hold none.
#
#   ./scripts/mach-o-files.sh <folder>
set -euo pipefail
unset CDPATH
cd "${1:?usage: mach-o-files.sh <folder>}"
find . -type f -print0 | perl -0 -ne '
	chomp;
	open(my $file, "<:raw", $_) or next;
	my $read = read($file, my $head, 8) // 0;
	close $file;
	next if $read < 4;
	my ($big, $architectures) = unpack("N N", $head . "\0" x 4);
	my $little = unpack("V", $head);
	my $thin = ($big & 0xfffffffe) == 0xfeedface || ($little & 0xfffffffe) == 0xfeedface;
	my $universal = $read == 8 && ($big == 0xcafebabe || $big == 0xcafebabf)
		&& $architectures >= 1 && $architectures <= 24;
	print substr($_, 2), "\n" if $thin || $universal;
' | LC_ALL=C sort
