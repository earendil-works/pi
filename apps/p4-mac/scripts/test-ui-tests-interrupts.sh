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
# The work directory's path has a space, as a checkout's may. Run it after changing scripts/ui-tests (the package's
# tests run it).
#
#   scripts/test-ui-tests-interrupts.sh
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
# The physical path: the script resolves its own, and matches leftovers by it.
work=$(cd "$(mktemp -d "/tmp/pi ui-tests-interrupts-XXXXXX")" && pwd -P)
# The stand-in xcodebuilds too, which run as /bin/sleep.
trap 'pkill -KILL -f "$work/" 2>/dev/null || true
for pid in $(cat "$work/xcodebuild.pids" 2>/dev/null); do kill -KILL "$pid" 2>/dev/null || true; done
rm -rf "$work"' EXIT

lock="$work/lock"
products="$work/build/dd/Build/Products/Debug"
runner="$products/PiUITests-Runner.app/Contents/MacOS/PiUITests-Runner"
app="$products/Pi.app/Contents/MacOS/Pi"
mkdir -p "$work/scripts"

fail() {
	echo "FAIL: $*" >&2
	exit 1
}

# The script with the stand-ins and a limit of `$1` seconds; refused unless each of the six constants reads as replaced
# (else the copy would run the real xcodebuild, lock and testmanagerd).
copy() {
	sed -e "s#^my \$LIMIT = .*#my \$LIMIT = $1;#" \
		-e 's#^my $GRACE = .*#my $GRACE = 2;#' \
		-e "s#^my \$LOCK = .*#my \$LOCK = \"$lock\";#" \
		-e "s#^my \$XCODEBUILD = .*#my \$XCODEBUILD = \"$work/xcodebuild\";#" \
		-e "s#^my \$TESTMANAGERD = .*#my \$TESTMANAGERD = \"$work/testmanagerd\";#" \
		-e "s#^my \$CLIENTS = .*#my \$CLIENTS = qr{\\\\Q$work/other-client\\\\E};#" \
		"$here/ui-tests" >"$work/scripts/ui-tests"
	for line in "my \$LIMIT = $1;" 'my $GRACE = 2;' "my \$LOCK = \"$lock\";" "my \$XCODEBUILD = \"$work/xcodebuild\";" \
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
}

# xcodebuild: records its pid; with `$work/wedged` it fails as on a testmanagerd that does not answer; else starts the
# runner and the app under test; with `$work/quick` it ends at once, with `$work/deaf` it ignores SIGINT, with
# `$work/loud` it first prints 400 KB.
cat >"$work/xcodebuild" <<XCODEBUILD
#!/bin/sh
echo \$\$ >>"$work/xcodebuild.pids"
if [ -e "$work/wedged" ]; then
	echo "Failure collecting logarchive: Timed out after 120.0s while initiating control session with daemon."
	exit 65
fi
for name in "$runner" "$app -PiDataDirectory /tmp/p4-mac-ui"; do
	perl -e 'use POSIX; POSIX::setsid(); exec @ARGV' bash -c 'exec -a "\$1" /bin/sleep 600' bash "\$name" \
		</dev/null >/dev/null 2>&1 &
done
[ ! -e "$work/quick" ] || exit 0
[ ! -e "$work/deaf" ] || trap '' INT
[ ! -e "$work/loud" ] || head -c 400000 /dev/zero | tr '\\0' x
exec /bin/sleep 600
XCODEBUILD
chmod +x "$work/xcodebuild"
printf '#!/bin/sh\necho "$1" >>"%s/stops"\n' "$work" >"$work/scripts/ui-test-pi.sh"
chmod +x "$work/scripts/ui-test-pi.sh"

# Waits up to `$1` tenths of a second until `$2` (a command) succeeds.
within() {
	tries=0
	until eval "$2"; do
		tries=$((tries + 1))
		[ "$tries" -le "$1" ] || return 1
		sleep 0.1
	done
}

xcodebuild_runs() {
	[ -s "$work/xcodebuild.pids" ] || return 1
	for pid in $(cat "$work/xcodebuild.pids"); do kill -0 "$pid" 2>/dev/null && return 0; done
	return 1
}
started() { [ -s "$work/xcodebuild.pids" ] && [ "$(leftovers | wc -w)" -eq 2 ]; }
lock_free() {
	perl -MFcntl=:flock -e 'open(my $f, "<", $ARGV[0]) or exit 0; exit(flock($f, LOCK_EX | LOCK_NB) ? 0 : 1)' "$lock"
}
ended() { [ -z "$(leftovers)" ] && ! xcodebuild_runs && lock_free; }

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

# A run started by a caller of its own (`$1`, a shell command running "$1" for the script), once its xcodebuild,
# runner and app run; sets `caller`.
start() {
	fresh
	perl -e 'setpgrp(0, 0); exec @ARGV' sh -c "$1" sh "$work/scripts/ui-tests" >"$work/out" 2>&1 &
	caller=$!
	within 100 started || fail "the run did not start: $(cat "$work/out")"
}

# The run ended whole within `$1` seconds, its p4 stopped once, what is not the run's still running.
ends() {
	within $(($1 * 10)) ended || fail "$2: still running after $1 s (left: $(leftovers))"
	[ "$(cat "$work/stops" 2>/dev/null)" = "stop" ] || fail "$2: the UI tests' p4 was not stopped once"
	bystanders || fail "$2: what is not the run's was stopped"
	echo "ok: $2"
}

# Forgets the stand-ins' records of the run before.
fresh() { rm -f "$work/xcodebuild.pids" "$work/stops"; }

# Runs the script directly, bounded; sets `status`.
direct() {
	set +e
	"$here/bounded" 60 "$work/scripts/ui-tests" >"$work/out" 2>&1
	status=$?
	set -e
}

copy 1800

start '"$1"; echo after'
kill -KILL "$caller"
wait "$caller" 2>/dev/null || true
ends 10 "the caller killed ends the run"

start '"$1"; echo after'
kill -KILL -- "-$caller"
wait "$caller" 2>/dev/null || true
ends 10 "the caller's process group killed ends the run"

start '"$1" 2>&1 | cat'
kill -KILL -- "-$caller"
wait "$caller" 2>/dev/null || true
ends 10 "the caller's group killed with the output's reader ends the run"

# Output and errors to a reader that holds them open and stopped reading: the relay fills it, and nothing waits on it.
mkfifo "$work/stalled"
(perl -e 'open(my $f, "<", $ARGV[0]) or die; sleep 600' "$work/stalled" </dev/null >/dev/null 2>&1 &)
touch "$work/loud"
fresh
perl -e 'setpgrp(0, 0); exec @ARGV' sh -c '"$1" >"$2" 2>&1' sh "$work/scripts/ui-tests" "$work/stalled" &
caller=$!
within 100 started || fail "the run did not start"
kill -KILL -- "-$caller"
wait "$caller" 2>/dev/null || true
ends 15 "the caller killed with its output to a reader that stopped reading ends the run"
rm "$work/loud"

touch "$work/deaf"
start '"$1"; echo after'
kill -KILL "$caller"
wait "$caller" 2>/dev/null || true
ends 15 "an xcodebuild deaf to SIGINT is killed after the grace"
grep -q "did not end within 2 s of SIGINT" "$work/out" ||
	fail "the kill after the grace was not said: $(cat "$work/out")"
rm "$work/deaf"

# The script itself as the job: interrupted with its group (Ctrl-C), terminated alone, killed alone.
for signal in INT TERM KILL; do
	fresh
	perl -e 'setpgrp(0, 0); exec { $ARGV[0] } @ARGV' "$work/scripts/ui-tests" >"$work/out" 2>&1 &
	front=$!
	within 100 started || fail "the run did not start: $(cat "$work/out")"
	if [ "$signal" = INT ]; then kill -INT -- "-$front"; else kill "-$signal" "$front"; fi
	set +e
	wait "$front" 2>/dev/null
	status=$?
	set -e
	case $signal in
	INT) [ "$status" -eq 130 ] && ended || fail "interrupted: exit $status, left: $(leftovers)" ;;
	TERM) [ "$status" -eq 143 ] && ended || fail "terminated: exit $status, left: $(leftovers)" ;;
	esac
	ends 10 "the script sent SIG$signal ends the run"
done

start '"$1"; echo after'
direct
[ "$status" -eq 1 ] && grep -q "another run holds" "$work/out" ||
	fail "a second run was not refused: $status $(cat "$work/out")"
started || fail "the refused run touched the first"
kill -KILL "$caller"
wait "$caller" 2>/dev/null || true
ends 10 "a second run is refused while one holds the lock"

copy 3
fresh
direct
[ "$status" -eq 124 ] || fail "a run over the limit exited $status, not 124: $(cat "$work/out")"
ends 1 "a run over the limit is ended, exit 124"
copy 1800

touch "$work/quick"
fresh
direct
[ "$status" -eq 0 ] || fail "a run that ended by itself exited $status: $(cat "$work/out")"
ends 1 "what an xcodebuild that ended by itself left is stopped"
rm "$work/quick"

# A run whose supervisor was killed: its xcodebuild (in a group of its own, naming its build/dd) and its runner run on.
stale="$work/stale/build/dd"
named "$stale/Build/Products/Debug/PiUITests-Runner.app/Contents/MacOS/PiUITests-Runner"
(perl -e 'setpgrp(0, 0); exec @ARGV' perl -e 'sleep 600' -- -derivedDataPath "$stale" </dev/null >/dev/null 2>&1 &)
within 50 'pgrep -f -- "-derivedDataPath $stale" >/dev/null' || fail "the stale xcodebuild did not start"
printf '%s\n%s\n%s\n' 99999 "$stale" "$(pgrep -f -- "-derivedDataPath $stale")" >"$lock"
touch "$work/quick"
fresh
direct
[ "$status" -eq 0 ] || fail "a run after one that did not clean up failed: $(cat "$work/out")"
grep -q "ended without cleaning up" "$work/out" || fail "the run that did not clean up was not said: $(cat "$work/out")"
within 20 '! pgrep -f "^$stale/" >/dev/null && ! pgrep -f -- "-derivedDataPath $stale" >/dev/null' ||
	fail "the run that did not clean up still runs"
ends 1 "a run whose supervisor was killed is stopped by the next"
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
within 50 '! pgrep -fx "$work/testmanagerd 600" >/dev/null' || fail "testmanagerd still runs"
grep -q "initiating control session" "$work/out" || fail "xcodebuild's output was not relayed: $(cat "$work/out")"
lock_free || fail "the lock was not released"
echo "ok: a testmanagerd that does not answer is killed once no other test process runs"
