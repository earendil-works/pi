#!/bin/sh
# The process-Chromium test's CHROMIUM_BIN for a Chromium that never answers on DevTools (`test/browser.test.ts`):
# records each launch (its pid and arguments) in $P4_CHROMIUM_LAUNCHES, then, by $P4_LAUNCH, exits at once (`exits`)
# or lives on (`stalls`, `exec`: the same pid) without writing DevToolsActivePort.
echo "$$ $*" >> "$P4_CHROMIUM_LAUNCHES"
case "$P4_LAUNCH" in
	exits) exit 1 ;;
	stalls) exec sleep 60 ;;
esac
