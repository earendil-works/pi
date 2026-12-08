#!/bin/sh
# The process-Chromium test's CHROMIUM_BIN (`test/browser.test.ts`): records each launch (its pid and arguments) in
# $P4_CHROMIUM_LAUNCHES, then runs the real one ($P4_REAL_CHROMIUM) in its place (`exec`: the same pid).
echo "$$ $*" >> "$P4_CHROMIUM_LAUNCHES"
exec "$P4_REAL_CHROMIUM" "$@"
