#!/bin/bash
# The Mach-O files in a folder, found by content whatever their mode or name: their paths in it, one per line, in byte
# order. Read by scripts/payload-code.sh and scripts/sparkle-signatures.sh. A file's first 8 bytes decide, by the rules
# of macOS's `file` (/usr/share/file/magic/mach and cafebabe), as scripts/contents.ts finds them too:
#
#   - thin (one architecture): the first word, either byte order, is 0xfeedface or 0xfeedfacf;
#   - universal (several): the first word, big-endian, is 0xcafebabe or 0xcafebabf and the next, the number of
#     architectures, 1 to 24. Java class files also start with 0xcafebabe, with a version of 45 or more next.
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
