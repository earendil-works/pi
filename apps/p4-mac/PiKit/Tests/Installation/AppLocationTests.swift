// Where the app runs, its move and its relaunch (AppLocation.swift), on stand-in apps in a temporary folder and on
// disk images (DiskImage.swift) as a read-only volume.

import Darwin
import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) final class AppLocationTests {
	/// A temporary folder with an app (`Pi-<id>.app`, quarantined) and a destination folder, removed by `done`.
	fileprivate struct Fixture {
		let folder = FileManager.default.temporaryDirectory.appending(path: "app-location-\(UUID().uuidString)")
			.resolvingSymlinksInPath()
		let name = "Pi-\(UUID().uuidString).app"
		var app: URL { folder.appending(path: "volume/\(name)", directoryHint: .isDirectory) }
		var destination: URL { folder.appending(path: "Applications", directoryHint: .isDirectory) }
		var moved: URL { destination.appending(path: name, directoryHint: .isDirectory) }

		/// The app's bundle id, as this app's (`com.earendil.pi.dev`) is: its own copies have it.
		static let bundleID = "com.earendil.pi.dev"

		init() throws {
			let binary = app.appending(path: "Contents/MacOS/Pi")
			try FileManager.default.createDirectory(
				at: binary.deletingLastPathComponent(), withIntermediateDirectories: true)
			try FileManager.default.createDirectory(at: destination, withIntermediateDirectories: true)
			try Data("the app".utf8).write(to: binary)
			try Self.info(at: app, bundleID: Self.bundleID)
			for url in [app, binary] { try #require(quarantine(url.path(percentEncoded: false))) }
		}

		/// Writes an app's `Contents/Info.plist` at `app`, naming `bundleID`.
		static func info(at app: URL, bundleID: String) throws {
			let contents = app.appending(path: "Contents", directoryHint: .isDirectory)
			try FileManager.default.createDirectory(at: contents, withIntermediateDirectories: true)
			let plist = try PropertyListSerialization.data(
				fromPropertyList: ["CFBundleIdentifier": bundleID], format: .xml, options: 0)
			try plist.write(to: contents.appending(path: "Info.plist"))
		}

		/// An app at the destination under this app's name: a copy of this app (`bundleID`, by default) or another,
		/// holding a file `marker`.
		func occupied(bundleID: String = Fixture.bundleID, marker: String) throws {
			try Self.info(at: moved, bundleID: bundleID)
			try Data(marker.utf8).write(to: moved.appending(path: marker))
		}

		/// Whether the app at the destination still holds its file `marker`.
		func stillThere(_ marker: String) -> Bool {
			FileManager.default.fileExists(atPath: moved.appending(path: marker).path(percentEncoded: false))
		}

		/// The names in the destination folder.
		var destinationNames: [String] {
			(try? FileManager.default.contentsOfDirectory(atPath: destination.path(percentEncoded: false))) ?? []
		}

		func done() {
			try? FileManager.default.removeItem(at: folder)
			// An app the move put in the Trash.
			let trash = URL.homeDirectory.appending(path: ".Trash", directoryHint: .isDirectory)
			for entry in (try? FileManager.default.contentsOfDirectory(atPath: trash.path(percentEncoded: false))) ?? []
			where entry.hasPrefix(name.replacingOccurrences(of: ".app", with: "")) {
				try? FileManager.default.removeItem(at: trash.appending(path: entry))
			}
		}
	}

	private let fixture: Fixture

	init() throws {
		fixture = try Fixture()
	}

	deinit {
		fixture.done()
	}

	@Test func anAppOnAReadOnlyVolumeIsOfferedTheMoveOneOnAWritableVolumeIsNot() throws {
		#expect(
			AppLocation.isReadOnly(URL(filePath: "/System/Applications/Calculator.app", directoryHint: .isDirectory)))
		#expect(!AppLocation.isReadOnly(fixture.app))
	}

	@Test func theSystemVolumeIsNoDiskImageToEject() {
		#expect(
			AppLocation.diskImage(of: URL(filePath: "/System/Applications/Calculator.app", directoryHint: .isDirectory))
				== nil)
	}

	@Test func theMoveGoesToTheSystemsApplicationsWhenWritableElseThePersonsOwn() throws {
		#expect(
			try AppLocation.applicationsFolder(system: fixture.destination, home: fixture.folder) == fixture.destination
		)
		let own = try AppLocation.applicationsFolder(
			system: URL(filePath: "/System/Applications", directoryHint: .isDirectory), home: fixture.folder)
		#expect(own == fixture.folder.appending(path: "Applications", directoryHint: .isDirectory))
		var isFolder: ObjCBool = false
		#expect(
			FileManager.default.fileExists(atPath: own.path(percentEncoded: false), isDirectory: &isFolder)
				&& isFolder.boolValue)
	}

	@Test func theMovedCopyCarriesNoQuarantineAndLandsWholeUnderTheAppsName() async throws {
		let moved = try await AppLocation.move(fixture.app, into: fixture.destination, isRunning: { _ in false })
		#expect(moved.standardizedFileURL == fixture.moved.standardizedFileURL)
		#expect(fixture.destinationNames == [fixture.name], "no staging copy left")
		let binary = moved.appending(path: "Contents/MacOS/Pi")
		#expect(try String(contentsOf: binary, encoding: .utf8) == "the app")
		let carried = [moved, binary, fixture.app].map { isQuarantined($0.path(percentEncoded: false)) }
		#expect(carried == [false, false, true], "the copy without its quarantine, the original as it was")
	}

	@Test func aCopyOfItselfAlreadyThereGoesToTheTrash() async throws {
		try fixture.occupied(marker: "older")
		_ = try await AppLocation.move(fixture.app, into: fixture.destination, isRunning: { _ in false })
		#expect(!fixture.stillThere("older"))
		#expect(fixture.destinationNames == [fixture.name])
	}

	// p2's Pi.app (com.earendil.pi) has this app's name, and never goes to the Trash; nil: a folder of that name that
	// is no app (no Info.plist, no bundle id).
	@Test(arguments: ["com.earendil.pi", nil] as [String?])
	func anotherAppThereIsLeftAsItIsAndStopsTheMove(_ bundleID: String?) async throws {
		if let bundleID {
			try fixture.occupied(bundleID: bundleID, marker: "p2")
		} else {
			try FileManager.default.createDirectory(at: fixture.moved, withIntermediateDirectories: true)
			try Data("p2".utf8).write(to: fixture.moved.appending(path: "p2"))
		}
		await #expect(throws: AppMoveError.otherApp(fixture.moved, bundleID: bundleID)) {
			try await AppLocation.move(fixture.app, into: fixture.destination, isRunning: { _ in false })
		}
		#expect(fixture.stillThere("p2"), "untouched")
		#expect(fixture.destinationNames == [fixture.name], "and nothing else came")
	}

	@Test func aCopyOfItselfThatRunsStopsTheMove() async throws {
		try fixture.occupied(marker: "running")
		await #expect(throws: AppMoveError.running(fixture.moved)) {
			try await AppLocation.move(fixture.app, into: fixture.destination, isRunning: { $0 == fixture.moved })
		}
		#expect(fixture.destinationNames == [fixture.name], "the running app stays, and nothing else came")
	}

	@Test func aCopyOfItselfThereThatWasOpenedDuringTheCopyStopsTheMove() async throws {
		// Asked only before the half minute of the copy, a copy opened meanwhile would go to the Trash while it runs.
		try fixture.occupied(marker: "running")
		var asked = 0
		await #expect(throws: AppMoveError.running(fixture.moved)) {
			try await AppLocation.move(
				fixture.app, into: fixture.destination,
				isRunning: { _ in
					asked += 1
					return asked > 1
				})
		}
		#expect(asked == 2, "asked before the copy and again before the replacement")
		#expect(fixture.destinationNames == [fixture.name], "the running app stays, the copy is gone")
		#expect(fixture.stillThere("running"))
	}

	@Test func aCopyThatFailsHalfwayLeavesNothingThere() async throws {
		// A file `ditto` cannot read: it copies the rest, then fails.
		let unreadable = fixture.app.appending(path: "Contents/unreadable")
		try Data("secret".utf8).write(to: unreadable)
		try #require(chmod(unreadable.path(percentEncoded: false), 0o000) == 0)
		let error = try await #require(throws: AppMoveError.self) {
			try await AppLocation.move(fixture.app, into: fixture.destination, isRunning: { _ in false })
		}
		#expect(fixture.destinationNames == [])
		guard case .copyFailed(let line) = error else {
			Issue.record("the move failed otherwise than by the copy: \(error)")
			return
		}
		#expect(line.hasPrefix("ditto: "), "ditto's last line: \(line)")
		#expect(line.hasSuffix("/Contents/unreadable: Permission denied"), "ditto's last line: \(line)")
	}

	@Test func `A file of the copy that keeps its quarantine stops the move and is named`() async throws {
		// An immutable file keeps its attributes, and `ditto` copies its flag: the copy's file keeps its quarantine.
		defer {
			let walk = FileManager.default.enumerator(atPath: fixture.folder.path(percentEncoded: false))
			while let path = walk?.nextObject() as? String {
				lchflags(fixture.folder.appending(path: path).path(percentEncoded: false), 0)
			}
		}
		let locked = fixture.app.appending(path: "Contents/locked")
		try Data("locked".utf8).write(to: locked)
		try #require(quarantine(locked.path(percentEncoded: false)))
		try #require(chflags(locked.path(percentEncoded: false), UInt32(UF_IMMUTABLE)) == 0)
		let error = try await #require(throws: AppMoveError.self) {
			try await AppLocation.move(fixture.app, into: fixture.destination, isRunning: { _ in false })
		}
		guard case .quarantineKept(let line) = error else {
			Issue.record("the move failed otherwise than by the quarantine: \(error)")
			return
		}
		#expect(line.hasSuffix("/Contents/locked: Operation not permitted"), "the file and why: \(line)")
		// The staging copy stays beside it: the immutable file stops its removal too.
		#expect(!fixture.destinationNames.contains(fixture.name), "nothing under the app's name")
	}

	@Test func `The relaunch opens the app once the given process ended, from a session of its own`() async throws {
		let standIn = try StandInApp(in: fixture.folder)
		defer { await standIn.end() }
		let waitedFor = try WaitedFor()
		defer { waitedFor.end() }
		let relaunched = try await AppLocation.relaunch(standIn.app, ejecting: nil, after: waitedFor.pid)
		let shell = await RelaunchShell(relaunched)
		defer { await shell.end() }
		#expect(getsid(shell.pid) == shell.pid, "it leads a session of its own")
		try await shell.waits()
		#expect(!standIn.opened, "nothing opened while the process runs")
		waitedFor.end()
		try await shell.ended()
		// `open` returns once the app is launched; its marker comes as it starts.
		try #require(try await !pids(["-f", standIn.name]).isEmpty, "the app launched")
		try await until("the app's marker") { standIn.opened }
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

	/// The ways the move fails in the app's own words, and the reason the alert says for each (a failed step's line
	/// is said as given: AppMoveTests).
	private static let reasons: [(error: AppMoveError, reason: String)] = [
		(
			.running(URL(filePath: "/Applications/Pi.app", directoryHint: .isDirectory)),
			"Quit the Pi in /Applications first."
		),
		(
			.otherApp(URL(filePath: "/Applications/Pi.app", directoryHint: .isDirectory), bundleID: "com.earendil.pi"),
			"Another app is at /Applications/Pi.app. It was left as it is."
		),
	]

	@Test(arguments: reasons)
	func aFailedMoveSaysItsReason(_ error: AppMoveError, _ reason: String) {
		#expect(error.localizedDescription == reason)
	}
}

// The disk image's tests apart, as their limit would hold the other cases' (the shortest limit wins), which take
// seconds. A test's worst case: three `hdiutil` steps of 240 s each (DiskImage.swift), 12 minutes; with two minutes of
// margin, 14.
@Suite(.timeLimit(.minutes(14))) struct AppLocationDiskImageTests {
	@Test func anAppOnAMountedDiskImageIsOnAReadOnlyVolumeTheDiskImageToEject() async throws {
		let fixture = try AppLocationTests.Fixture()
		let volume = DiskImage(in: fixture.folder, of: fixture.app.deletingLastPathComponent())
		defer { await volume.detach(then: fixture.done) }
		try await volume.attach()
		let mounted = volume.mount.appending(path: fixture.name, directoryHint: .isDirectory)
		#expect(AppLocation.isReadOnly(mounted))
		#expect(AppLocation.diskImage(of: mounted)?.standardizedFileURL.path == volume.mount.standardizedFileURL.path)
	}

	@Test func `A translocated app is on a read-only volume that is no disk image to eject`() async throws {
		let fixture = try AppLocationTests.Fixture()
		// Where macOS translocates an app: a read-only mount under a path with `/AppTranslocation/`.
		let translocation = fixture.folder.appending(path: "AppTranslocation", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: translocation, withIntermediateDirectories: true)
		let volume = DiskImage(in: translocation, of: fixture.app.deletingLastPathComponent())
		defer { await volume.detach(then: fixture.done) }
		try await volume.attach()
		let mounted = volume.mount.appending(path: fixture.name, directoryHint: .isDirectory)
		try #require(AppLocation.isReadOnly(mounted))
		#expect(AppLocation.diskImage(of: mounted) == nil)
	}

	@Test func `The relaunch ejects the disk image once the process it waits for has ended`() async throws {
		let fixture = try AppLocationTests.Fixture()
		let volume = DiskImage(in: fixture.folder)
		defer { await volume.detach(then: fixture.done) }
		try await volume.attach()
		let waitedFor = try WaitedFor()
		defer { waitedFor.end() }
		// No app there: `open` fails and starts nothing, and the eject follows all the same.
		let app = fixture.folder.appending(path: "Missing.app", directoryHint: .isDirectory)
		let relaunched = try await AppLocation.relaunch(app, ejecting: volume.mount, after: waitedFor.pid)
		let shell = await RelaunchShell(relaunched)
		defer { await shell.end() }
		try await shell.waits()
		#expect(volume.isAttached, "attached while the process runs")
		waitedFor.end()
		try await shell.ended()
		#expect(!volume.isAttached)
	}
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
