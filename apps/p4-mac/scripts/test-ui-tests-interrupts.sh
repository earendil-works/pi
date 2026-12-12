#!/bin/sh
# Checks that a run of scripts/ui-tests never outlives its caller, without the screen, Xcode or the UI tests' p4: a copy
# of the script runs a stand-in xcodebuild, which starts a stand-in runner and app under test from build/dd's products
# in a session of their own (as launchd starts XCUITest's runner and the app), and a stand-in ui-test-pi.sh that records
# its stop. Each case checks that the run ended whole (no stand-in xcodebuild, runner or app left, the lock free, the p4
# stopped once), and that what is not the run's survives (an app opened by hand from build/dd, a build tool naming it):
#   - the caller killed (SIGKILL), the script left running; the caller's process group killed, also with the output
#     going through a pipe whose reader dies with it, and with output and errors going to a reader that stopped reading;
#   - an xcodebuild that ignores SIGINT, its caller killed: SIGKILL after the grace;
#   - the script's group interrupted (Ctrl-C: exit 130), the script terminated (exit 143), each ended whole by the time
#     the script returns; the script alone killed (SIGKILL);
#   - a run longer than the limit: exit 124; a second run while one holds the lock: refused, the first untouched;
#   - an xcodebuild that ended by itself with the runner left: the runner stopped;
#   - a run whose supervisor was killed: its xcodebuild and runner stopped by the next run;
#   - a run that failed on a testmanagerd that does not answer: the stand-in testmanagerd killed, or, while another test
#     process runs, left running with what to do.
# The work directory's path has a space, as a checkout's may. Every wait is for its event, with no limit of its own; the
# one hang guard, GUARD, fails a check still waiting after that long, naming what it waited for. Run it after changing
# scripts/ui-tests (scripts/test-scripts.sh runs it).
#
#   scripts/test-ui-tests-interrupts.sh
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
# The physical path: the script resolves its own, and matches leftovers by it.
work=$(cd "$(mktemp -d "/tmp/pi ui-tests-interrupts-XXXXXX")" && pwd -P)
# Everything the check started, the stand-in xcodebuilds too (which run as /bin/sleep), and the guard.
clean_up() {
	pkill -KILL -f "$work/" 2>/dev/null || true
	if [ -f "$work/xcodebuild.pids" ]; then
		while read -r pid; do kill -KILL "$pid" 2>/dev/null || true; done <"$work/xcodebuild.pids"
	fi
	kill "$guard" 2>/dev/null || true
	rm -rf "$work"
}
trap clean_up EXIT

lock="$work/lock"
products="$work/build/dd/Build/Products/Debug"
runner="$products/PiUITests-Runner.app/Contents/MacOS/PiUITests-Runner"
app="$products/Pi.app/Contents/MacOS/Pi"
mkdir -p "$work/scripts"

fail() {
	echo "FAIL: $*" >&2
	exit 1
}

# The one hang guard (seconds; the check takes about 25 s): a regression that leaves a wait waiting fails here, below
# the 300 s scripts/test-scripts.sh gives a test, so this guard and the cleanup run first.
GUARD=240
waiting="the start"
trap 'fail "still waiting after $GUARD s for $waiting (left from the run: $(leftovers))"' TERM
perl -e 'sleep $ARGV[0]; kill "TERM", $ARGV[1]' "$GUARD" $$ </dev/null >/dev/null 2>&1 &
guard=$!

# The script with the stand-ins and a limit of `$1` seconds; refused unless each of the seven constants reads as
# replaced (else the copy would run the real xcodebuild, lock and testmanagerd).
copy() {
	sed -e "s#^my \$LIMIT = .*#my \$LIMIT = $1;#" \
		-e "s#^my \$GRACE = .*#my \$GRACE = 2;#" \
		-e "s#^my \$STALLED = .*#my \$STALLED = 1;#" \
		-e "s#^my \$LOCK = .*#my \$LOCK = \"$lock\";#" \
		-e "s#^my \$XCODEBUILD = .*#my \$XCODEBUILD = \"$work/xcodebuild\";#" \
		-e "s#^my \$TESTMANAGERD = .*#my \$TESTMANAGERD = \"$work/testmanagerd\";#" \
		-e "s#^my \$CLIENTS = .*#my \$CLIENTS = qr{\\\\Q$work/other-client\\\\E};#" \
		"$here/ui-tests" >"$work/scripts/ui-tests"
	for line in "my \$LIMIT = $1;" "my \$GRACE = 2;" "my \$STALLED = 1;" "my \$LOCK = \"$lock\";" \
		"my \$XCODEBUILD = \"$work/xcodebuild\";" \
		"my \$TESTMANAGERD = \"$work/testmanagerd\";" "my \$CLIENTS = qr{\\Q$work/other-client\\E};"; do
		grep -qxF "$line" "$work/scripts/ui-tests" || fail "the copy does not read: $line"
	done
	chmod +x "$work/scripts/ui-tests"
}

# A process named `$1` (its whole command line) that waits, in a session of its own, as launchd starts one; started
# from a subshell, so it is no job of this script's (whose end the shell would report).
named() {
	(perl -e 'use POSIX; POSIX::setsid(); exec @ARGV' bash -c 'exec -a "$1" /bin/sleep 600' bash "$1" \
		</dev/null >/dev/null 2>&1 &)
	name=$1
	within "$name to start" pgrep -qfx "$name 600"
}

# xcodebuild: records its pid; with `$work/wedged` it fails as on a testmanagerd that does not answer; with
# `$work/loud` it prints 400 KB; then starts the runner and the app under test; with `$work/quick` it ends at once,
# with `$work/deaf` it ignores SIGINT. Each before the run counts as started (its runner and app running), so a case
# acting on a started run always finds it so.
cat >"$work/xcodebuild" <<XCODEBUILD
#!/bin/sh
[ ! -e "$work/deaf" ] || trap '' INT
echo \$\$ >>"$work/xcodebuild.pids"
if [ -e "$work/wedged" ]; then
	echo "Failure collecting logarchive: Timed out after 120.0s while initiating control session with daemon."
	exit 65
fi
[ ! -e "$work/loud" ] || head -c 400000 /dev/zero | tr '\\0' x
for name in "$runner" "$app -PiDataDirectory /tmp/p4-mac-ui"; do
	perl -e 'use POSIX; POSIX::setsid(); exec @ARGV' bash -c 'exec -a "\$1" /bin/sleep 600' bash "\$name" \
		</dev/null >/dev/null 2>&1 &
done
# As with XCUITest, the runner and the app run before xcodebuild can end: a scan for leftovers before they started
# would miss them (the race a quick run had on a loaded runner).
until pgrep -fx "$runner 600" >/dev/null && pgrep -fx "$app -PiDataDirectory /tmp/p4-mac-ui 600" >/dev/null; do
	sleep 0.1
done
[ ! -e "$work/quick" ] || exit 0
exec /bin/sleep 600
XCODEBUILD
chmod +x "$work/xcodebuild"
cat >"$work/scripts/ui-test-pi.sh" <<UITESTPI
#!/bin/sh
echo "\$1" >>"$work/stops"
UITESTPI
chmod +x "$work/scripts/ui-test-pi.sh"

# Waits until the command after `$1` succeeds, polling; `$1` says what for, should the guard end the check meanwhile.
within() {
	waiting=$1
	shift
	until "$@"; do sleep 0.1; done
}

# Whether no process's command line matches `$@` (pgrep's options and pattern).
none() { ! pgrep -q "$@"; }

xcodebuild_runs() {
	[ -s "$work/xcodebuild.pids" ] || return 1
	while read -r pid; do
		if kill -0 "$pid" 2>/dev/null; then return 0; fi
	done <"$work/xcodebuild.pids"
	return 1
}
started() { [ -s "$work/xcodebuild.pids" ] && [ "$(leftovers | wc -w)" -eq 2 ]; }
lock_free() {
	perl -MFcntl=:flock -e 'open(my $f, "<", $ARGV[0]) or exit 0; exit(flock($f, LOCK_EX | LOCK_NB) ? 0 : 1)' "$lock"
}
ended() { [ -z "$(leftovers)" ] && ! xcodebuild_runs && lock_free; }

# The run that did not clean up stopped: its runner and its xcodebuild both gone.
stale_stopped() { none -f "^$stale/" && none -f -- "-derivedDataPath $stale"; }

# What is not the run's, which it must leave running: an app opened by hand from build/dd, a build tool naming it.
named "$app"
(perl -e 'sleep 600' -- -o "$app" </dev/null >/dev/null 2>&1 &)
bystanders() { [ "$(pgrep -fx "$app 600" | wc -l)" -eq 1 ] && pgrep -f -- "-o $app" >/dev/null; }
# The run's processes from build/dd still running: all but the app opened by hand.
leftovers() {
	pgrep -f "^$products/" | while read -r pid; do
		[ "$(ps -o command= -p "$pid")" = "$app 600" ] || printf '%s ' "$pid"
	done
}

# A run started by a caller of its own, once its xcodebuild, runner and app run; sets `caller`. The caller is a shell
# that goes on after the script; with `piped`, one that pipes the script's output to a reader that dies with it.
start() {
	fresh
	case ${1:-} in
		piped)
			perl -e 'setpgrp(0, 0); exec @ARGV' sh -c '"$1" 2>&1 | cat' sh "$work/scripts/ui-tests" >"$work/out" 2>&1 &
			;;
		*)
			perl -e 'setpgrp(0, 0); exec @ARGV' sh -c '"$1"; echo after' sh "$work/scripts/ui-tests" >"$work/out" 2>&1 &
			;;
	esac
	caller=$!
	within "the run to start" started
}

# The run ended whole, its p4 stopped once, what is not the run's still running.
ends() {
	within "the run to end whole ($1)" ended
	[ "$(cat "$work/stops" 2>/dev/null)" = "stop" ] || fail "$1: the UI tests' p4 was not stopped once"
	bystanders || fail "$1: what is not the run's was stopped"
	echo "ok: $1"
}

# Forgets the stand-ins' records of the run before.
fresh() { rm -f "$work/xcodebuild.pids" "$work/stops"; }

# Runs the script directly and waits for it (in the background: the guard's trap runs during `wait`); sets `status`.
direct() {
	waiting="the script to return"
	"$work/scripts/ui-tests" >"$work/out" 2>&1 &
	set +e
	wait "$!"
	status=$?
	set -e
}

copy 1800

start
kill -KILL "$caller"
wait "$caller" 2>/dev/null || true
ends "the caller killed ends the run"

start
kill -KILL -- "-$caller"
wait "$caller" 2>/dev/null || true
ends "the caller's process group killed ends the run"

start piped
kill -KILL -- "-$caller"
wait "$caller" 2>/dev/null || true
ends "the caller's group killed with the output's reader ends the run"

# Output and errors to a reader that holds them open and stopped reading: the relay fills it, and nothing waits on it.
mkfifo "$work/stalled"
(perl -e 'open(my $f, "<", $ARGV[0]) or die; sleep 600' "$work/stalled" </dev/null >/dev/null 2>&1 &)
touch "$work/loud"
fresh
perl -e 'setpgrp(0, 0); exec @ARGV' sh -c '"$1" >"$2" 2>&1' sh "$work/scripts/ui-tests" "$work/stalled" &
caller=$!
within "the run to start" started
kill -KILL -- "-$caller"
wait "$caller" 2>/dev/null || true
ends "the caller killed with its output to a reader that stopped reading ends the run"
rm "$work/loud"

touch "$work/deaf"
start
kill -KILL "$caller"
wait "$caller" 2>/dev/null || true
ends "an xcodebuild deaf to SIGINT is killed after the grace"
grep -q "did not end within 2 s of SIGINT" "$work/out" ||
	fail "the kill after the grace was not said: $(cat "$work/out")"
rm "$work/deaf"

# The script itself as the job: interrupted with its group (Ctrl-C), terminated alone, killed alone.
for signal in INT TERM KILL; do
	fresh
	perl -e 'setpgrp(0, 0); exec { $ARGV[0] } @ARGV' "$work/scripts/ui-tests" >"$work/out" 2>&1 &
	front=$!
	within "the run to start" started
	if [ "$signal" = INT ]; then kill -INT -- "-$front"; else kill "-$signal" "$front"; fi
	waiting="the script to return"
	set +e
	wait "$front" 2>/dev/null
	status=$?
	set -e
	case $signal in
		INT) if [ "$status" -ne 130 ] || ! ended; then fail "interrupted: exit $status, left: $(leftovers)"; fi ;;
		TERM) if [ "$status" -ne 143 ] || ! ended; then fail "terminated: exit $status, left: $(leftovers)"; fi ;;
	esac
	ends "the script sent SIG$signal ends the run"
done

start
direct
if [ "$status" -ne 1 ] || ! grep -q "another run holds" "$work/out"; then
	fail "a second run was not refused: $status $(cat "$work/out")"
fi
started || fail "the refused run touched the first"
kill -KILL "$caller"
wait "$caller" 2>/dev/null || true
ends "a second run is refused while one holds the lock"

copy 3
fresh
direct
[ "$status" -eq 124 ] || fail "a run over the limit exited $status, not 124: $(cat "$work/out")"
ends "a run over the limit is ended, exit 124"
copy 1800

touch "$work/quick"
fresh
direct
[ "$status" -eq 0 ] || fail "a run that ended by itself exited $status: $(cat "$work/out")"
ends "what an xcodebuild that ended by itself left is stopped"
rm "$work/quick"

# A run whose supervisor was killed: its xcodebuild (in a group of its own, naming its build/dd) and its runner run on.
stale="$work/stale/build/dd"
named "$stale/Build/Products/Debug/PiUITests-Runner.app/Contents/MacOS/PiUITests-Runner"
(perl -e 'setpgrp(0, 0); exec @ARGV' perl -e 'sleep 600' -- -derivedDataPath "$stale" </dev/null >/dev/null 2>&1 &)
within "the stale xcodebuild to start" pgrep -qf -- "-derivedDataPath $stale"
printf '%s\n%s\n%s\n' 99999 "$stale" "$(pgrep -f -- "-derivedDataPath $stale")" >"$lock"
touch "$work/quick"
fresh
direct
[ "$status" -eq 0 ] || fail "a run after one that did not clean up failed: $(cat "$work/out")"
grep -q "ended without cleaning up" "$work/out" || fail "the run that did not clean up was not said: $(cat "$work/out")"
within "the run that did not clean up to be stopped" stale_stopped
ends "a run whose supervisor was killed is stopped by the next"
rm "$work/quick"

# A testmanagerd that does not answer: killed once no other test process runs, else left with what to do.
touch "$work/wedged"
named "$work/testmanagerd"
named "$work/other-client"
fresh
direct
[ "$status" -eq 65 ] || fail "a wedged run exited $status, not 65: $(cat "$work/out")"
pgrep -fx "$work/testmanagerd 600" >/dev/null || fail "testmanagerd was killed while another test process ran"
grep -q "other test processes run" "$work/out" || fail "what to do was not said: $(cat "$work/out")"
pkill -fx "$work/other-client 600"
direct
[ "$status" -eq 65 ] || fail "a wedged run exited $status, not 65: $(cat "$work/out")"
grep -q "killed it" "$work/out" || fail "testmanagerd was not killed: $(cat "$work/out")"
within "testmanagerd to be killed" none -fx "$work/testmanagerd 600"
grep -q "initiating control session" "$work/out" || fail "xcodebuild's output was not relayed: $(cat "$work/out")"
lock_free || fail "the lock was not released"
echo "ok: a testmanagerd that does not answer is killed once no other test process runs"
