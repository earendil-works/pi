// The relaunch (Relaunch.swift) of a stand-in app Launch Services opens, after a process the test starts and ends, and
// the eject of a disk image (DiskImage.swift).

import Darwin
import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) struct RelaunchTests {
	@Test func `The relaunch opens the app once the given process ended, from a session of its own`() async throws {
		let folder = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: folder) }
		let standIn = try StandInApp(in: folder)
		defer { await standIn.end() }
		let waitedFor = try WaitedFor()
		defer { waitedFor.end() }
		let relaunched = try await Relaunch.arrange(standIn.app, ejecting: nil, after: waitedFor.pid)
		let shell = await RelaunchShell(relaunched)
		defer { await shell.end() }
		#expect(getsid(shell.pid) == shell.pid, "it leads a session of its own")
		try await shell.waits()
		#expect(!standIn.opened, "nothing opened while the process runs")
		waitedFor.end()
		try await shell.ended()
		try await until("the app's marker, which it writes as it starts") { standIn.opened }
	}
}

// The disk image's tests apart, as their limit would hold the other case's (the shortest limit wins), which takes
// seconds. A test's worst case: three `hdiutil` steps of 240 s each (DiskImage.swift), 12 minutes; with two minutes of
// margin, 14.
@Suite(.timeLimit(.minutes(14))) struct RelaunchDiskImageTests {
	@Test func `The relaunch ejects the disk image once the process it waits for has ended`() async throws {
		let folder = try temporaryDirectory()
		let volume = DiskImage(in: folder)
		defer { await volume.detach { try? FileManager.default.removeItem(at: folder) } }
		try await volume.attach()
		let waitedFor = try WaitedFor()
		defer { waitedFor.end() }
		// No app there: `open` fails and starts nothing, and the eject follows all the same.
		let app = folder.appending(path: "Missing.app", directoryHint: .isDirectory)
		let relaunched = try await Relaunch.arrange(app, ejecting: volume.mount, after: waitedFor.pid)
		let shell = await RelaunchShell(relaunched)
		defer { await shell.end() }
		try await shell.waits()
		#expect(volume.isAttached, "attached while the process runs")
		waitedFor.end()
		try await shell.ended()
		#expect(!volume.isAttached)
	}

	@Test func `Past its limit the relaunch neither opens the app nor ejects while the given process runs`()
		async throws
	{
		let folder = try temporaryDirectory()
		let volume = DiskImage(in: folder)
		defer { await volume.detach { try? FileManager.default.removeItem(at: folder) } }
		try await volume.attach()
		let standIn = try StandInApp(in: folder)
		defer { await standIn.end() }
		let waitedFor = try WaitedFor()
		defer { waitedFor.end() }
		let relaunched = try await Relaunch.arrange(
			standIn.app, ejecting: volume.mount, after: waitedFor.pid, waitingAtMost: .milliseconds(400))
		let shell = await RelaunchShell(relaunched)
		defer { await shell.end() }
		try await shell.ended()
		// `open` returns once the app is launched: the shell's end is late enough to look for it.
		#expect(try await pids(["-f", standIn.name]).isEmpty, "nothing launched")
		#expect(volume.isAttached)
	}
}

/// An app Launch Services can open, in `folder`: its executable, a shell script, writes a marker as it starts, then
/// becomes a minute's `sleep` under its own name (one process, which `end` finds by it); no Dock icon
/// (`LSUIElement`), a name and a bundle id of its own.
private struct StandInApp {
	/// Its executable's name, which no other process has.
	let name = "StandIn-\(UUID().uuidString)"
	let app: URL
	private let marker: String

	init(in folder: URL) throws {
		app = folder.appending(path: "\(name).app", directoryHint: .isDirectory)
		marker = folder.appending(path: "opened").path(percentEncoded: false)
		let macOS = app.appending(path: "Contents/MacOS", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: macOS, withIntermediateDirectories: true)
		let executable = macOS.appending(path: name).path(percentEncoded: false)
		let script = "#!/bin/bash\necho $$ > '\(marker)'\nexec -a \"$0\" /bin/sleep 60\n"
		try Data(script.utf8).write(to: URL(filePath: executable))
		try #require(chmod(executable, 0o755) == 0)
		let info: [String: Any] = [
			"CFBundleExecutable": name, "CFBundleIdentifier": "com.earendil.pi.test.\(UUID().uuidString)",
			"CFBundlePackageType": "APPL", "LSUIElement": true,
		]
		try PropertyListSerialization.data(fromPropertyList: info, format: .xml, options: 0)
			.write(to: app.appending(path: "Contents/Info.plist"))
	}

	/// Whether it started: its marker is there.
	var opened: Bool { FileManager.default.fileExists(atPath: marker) }

	/// Ends it, if it runs, and takes it out of Launch Services' records.
	///
	/// Found by its name: launched, it may not have written its marker yet. One launched later still ends itself
	/// after its minute.
	func end() async {
		for pid in (try? await pids(["-f", name])) ?? [] where pid > 1 { kill(pid, SIGKILL) }
		_ = try? await ChildProcess.run(
			Self.lsregister, ["-u", app.path(percentEncoded: false)], deadline: .seconds(30))
	}

	/// Launch Services' own tool for its records.
	private static let lsregister = URL(
		filePath: "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/"
			+ "Support/lsregister")
}

/// A process the relaunch waits for, as for the app it relaunches after: `/bin/sleep`, in a group of its own.
private final class WaitedFor {
	let pid: pid_t
	private var ended = false

	init() throws {
		pid = try ChildProcess.spawn("/bin/sleep", ["600"], leading: .group)
	}

	/// Ends it and reaps it, as a zombie still runs to `kill -0`; once only, as its pid may be another's after.
	func end() {
		guard !ended else { return }
		ended = true
		kill(pid, SIGKILL)
		waitpid(pid, nil, 0)
	}
}

/// The relaunch's shell, this process's child: watched and reaped here, on the main actor `until` waits on.
@MainActor private final class RelaunchShell {
	let pid: pid_t
	private var reaped = false

	init(_ pid: pid_t) {
		self.pid = pid
	}

	/// Returns once the shell waits for its process (its `sleep`); fails at once when it ended before.
	func waits() async throws {
		try await until("the shell waits for its process (its `sleep`), or ended") {
			if isOver() { return true }
			return try await !pids(["-P", String(pid), "-x", "sleep"]).isEmpty
		}
		try #require(!reaped, "the shell ended before the process it waits for")
	}

	/// Returns once the shell ended, reaped.
	func ended() async throws {
		try await until("the shell's end") { isOver() }
	}

	/// Ends what is left of the shell's session (its group: an `open` or `hdiutil` it started too) and reaps it,
	/// recording an issue if it was not reaped within 5 s.
	func end() async {
		guard !reaped else { return }
		kill(-pid, SIGKILL)
		let pid = pid
		// In a task of its own, as the test may be cancelled: its sleeps would return at once.
		reaped = await Task.detached {
			for _ in 0..<500 {
				if waitpid(pid, nil, WNOHANG) == pid { return true }
				try? await Task.sleep(for: .milliseconds(10))
			}
			return false
		}.value
		if !reaped { Issue.record("the relaunch's shell \(pid) was not reaped within 5 s of its SIGKILL") }
	}

	/// Whether the shell ended, reaping it.
	private func isOver() -> Bool {
		if !reaped { reaped = waitpid(pid, nil, WNOHANG) == pid }
		return reaped
	}
}

/// The pids `pgrep` finds with `arguments`.
private func pids(_ arguments: [String]) async throws -> [pid_t] {
	let found = try await ChildProcess.run(
		URL(filePath: "/usr/bin/pgrep"), arguments, keepOutput: true, deadline: .seconds(30))
	return String(decoding: found.output, as: UTF8.self).split(separator: "\n").compactMap { pid_t($0) }
}
