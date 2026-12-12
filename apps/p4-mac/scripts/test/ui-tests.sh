# shellcheck shell=bash
# scripts/ui-tests: a run never outlives its caller, and one run at a time holds the lock. The check, with its stand-ins
# (no screen, no Xcode, no p4), is scripts/test-ui-tests-interrupts.sh.

test_a_run_never_outlives_its_caller() {
	sh scripts/test-ui-tests-interrupts.sh
}
