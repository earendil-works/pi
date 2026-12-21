#!/bin/sh
# The process-Chromium test's CHROMIUM_BIN (`test/browser.test.ts`): records each launch (its pid and arguments) in
# $PI_ROAM_CHROMIUM_LAUNCHES, then runs the real one ($PI_ROAM_REAL_CHROMIUM) in its place (`exec`: the same pid).
echo "$$ $*" >> "$PI_ROAM_CHROMIUM_LAUNCHES"
exec "$PI_ROAM_REAL_CHROMIUM" "$@"
