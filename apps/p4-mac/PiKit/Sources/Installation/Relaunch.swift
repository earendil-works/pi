import Darwin
import Foundation

/// The start of the moved app once this one quit, and the eject of the disk image it ran from.
enum Relaunch {
	/// Has the app at `app` start once the process `pid` ended, then `diskImage` ejected, if any; neither happens when
	/// `pid` still runs after `limit`.
	///
	/// A shell does it, in a session of its own, so the app's end does not end it (launchd ends what is left in an
	/// app's process group). A process still running after `limit` is the old app that did not quit (a hung quit, an
	/// alert up): an `open` then would bring it forward or start the moved one beside it, and it may still use the disk
	/// image. Another process given the old app's pid in a poll's 0.2 s would look the same; that does not happen in
	/// practice, and the shell cannot tell them apart. Off the caller's actor (`@concurrent`): the spawn is a system
	/// call the main actor need not wait for.
	///
	/// - Returns: The shell's pid.
	@discardableResult @concurrent static func arrange(
		_ app: URL, ejecting diskImage: URL?, after pid: pid_t = getpid(), waitingAtMost limit: Duration = .seconds(60)
	) async throws -> pid_t {
		let script = """
			n=0; while kill -0 "$1" 2>/dev/null; do [ "$n" -lt "$4" ] || exit 1; sleep 0.2; n=$((n + 1)); done
			/usr/bin/open "$2"
			[ -z "$3" ] || /usr/bin/hdiutil detach -quiet "$3"
			"""
		let tries = Int(limit / .milliseconds(200))
		return try ChildProcess.spawn(
			"/bin/sh",
			[
				"-c", script, "sh", String(pid), app.standardizedFileURL.path,
				diskImage?.standardizedFileURL.path ?? "", String(tries),
			],
			leading: .session)
	}
}
