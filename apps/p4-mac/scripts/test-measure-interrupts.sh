#!/bin/sh
# Checks measure.swift's interrupts without the screen, the app or the developer's preferences (review rounds 27 and
# 28): a copy of the script with stand-ins (an app bundle that shows nothing, a `defaults` that holds a frame
# in a file, no log stream or machine readings) is interrupted (SIGTERM) at two points:
#   - while an instance is being launched, another instance of the same executable running beside it: the launched
#     instance is quit, the other is not;
#   - while the saved frames are taken away: no instance is launched after it.
# Each time the measurement exits 130 and the frame is put back. Run it after changing measure.swift.
#
#   scripts/test-measure-interrupts.sh
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
work=$(mktemp -d /tmp/pi-measure-interrupts-XXXXXX)
others=""
trap 'for pid in $others; do kill "$pid" 2>/dev/null || true; done; pkill -f "$work/Stand-in.app" 2>/dev/null || true; rm -rf "$work"' EXIT

# An app Launch Services opens (an AppKit app, which checks in with it), with no window, no Dock icon, no focus.
bundle="$work/Stand-in.app"
mkdir -p "$bundle/Contents/MacOS"
printf 'import AppKit\nNSApplication.shared.setActivationPolicy(.prohibited)\nNSApplication.shared.run()\n' >"$work/app.swift"
swiftc "$work/app.swift" -o "$bundle/Contents/MacOS/Pi" 2>/dev/null
cat >"$bundle/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Pi</string>
<key>CFBundleIdentifier</key><string>com.earendil.pi.measure-interrupts</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
PLIST

# `defaults` on a file: `export` prints the frames, `delete` and `write` change them. With `$work/interrupt-on-delete`,
# a `delete` interrupts the measurement first.
cat >"$work/defaults" <<DEFAULTS
#!/bin/sh
frames="$work/frames"
case "\$1" in
export)
	printf '<plist version="1.0"><dict>'
	[ ! -s "\$frames" ] || printf '<key>NSWindow Frame pi-AppWindow-1</key><string>%s</string>' "\$(cat "\$frames")"
	printf '</dict></plist>\n' ;;
delete)
	if [ -e "$work/interrupt-on-delete" ]; then kill -TERM "\$PPID"; /bin/sleep 0.5; fi
	: >"\$frames" ;;
write) printf '%s' "\$4" >"\$frames" ;;
esac
DEFAULTS
chmod +x "$work/defaults"

# The script with the stand-ins; with `$work/interrupt-on-open`, an open interrupts the measurement once the instance
# runs, before the launch returns it.
sed -e "s#\"/usr/bin/defaults\"#\"$work/defaults\"#g" \
	-e 's#let log = try LogLines()#let log = NoLog()#' \
	-e 's#^print(machine())#// No machine readings.#' \
	-e "s#let pid = try launched.launch { try openInstance(on: directory) }#let pid = try launched.launch { let pid = try openInstance(on: directory); if FileManager.default.fileExists(atPath: \"$work/interrupt-on-open\") { kill(getpid(), SIGTERM); Thread.sleep(forTimeInterval: 0.5) }; return pid }#" \
	"$here/measure.swift" >"$work/measure.swift"
cat >>"$work/measure.swift" <<'SWIFT'
/// No log stream: the page is never on screen.
final class NoLog {
	func stop() {}
	func time(of line: String, in pid: pid_t) -> Double? { nil }
}
SWIFT
swiftc "$work/measure.swift" -o "$work/measure" 2>/dev/null

instances() { pgrep -f "$bundle/Contents/MacOS/Pi" | tr '\n' ' '; }

# Interrupted, the measurement exits 130 with the frame put back; prints the instances running then.
interrupted() {
	printf '0 0 816 510 0 0 1470 923 ' >"$work/frames"
	set +e
	"$work/measure" "$bundle" "$work/blank" "$work/p4" 1 >/dev/null 2>"$work/stderr"
	status=$?
	set -e
	[ "$status" -eq 130 ] || { echo "FAIL: exit $status, not 130: $(cat "$work/stderr")" >&2; exit 1; }
	[ "$(cat "$work/frames")" = "0 0 816 510 0 0 1470 923 " ] || { echo "FAIL: the frame was not put back" >&2; exit 1; }
	sleep 0.3
	instances
}

# While an instance is being launched, another beside it.
"$bundle/Contents/MacOS/Pi" &
others=$!
touch "$work/interrupt-on-open"
left=$(interrupted)
rm "$work/interrupt-on-open"
[ "$left" = "$others " ] || { echo "FAIL: running after an interrupt during a launch: $left (the other: $others)" >&2; exit 1; }
echo "ok: an interrupt during a launch quits the launched instance, not another"
kill "$others"
wait "$others" 2>/dev/null || true
others=""

# While the saved frames are taken away.
touch "$work/interrupt-on-delete"
left=$(interrupted)
[ -z "$left" ] || { echo "FAIL: an instance was launched after an interrupt: $left" >&2; exit 1; }
echo "ok: an interrupt while the frames are taken away launches nothing"
