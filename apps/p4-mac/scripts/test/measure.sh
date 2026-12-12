# shellcheck shell=bash
# scripts/measure.swift: an interrupt quits only the instance it launched, and admits no launch after it. The check,
# with its stand-ins (no screen, no app, no preferences of the developer's), is scripts/test-measure-interrupts.sh.

test_an_interrupt_quits_only_the_launched_instance() {
	sh scripts/test-measure-interrupts.sh
}
