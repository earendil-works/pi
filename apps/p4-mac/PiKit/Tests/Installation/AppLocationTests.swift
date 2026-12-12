// Where the app runs and its move (AppLocation.swift): an app on a read-only volume (the system's here, as a mounted
// disk image or a translocation is) is offered the move, one on a writable volume is not; the system volume is no disk
// image to eject; the move goes to the system's Applications folder when the person may write there, else to their own;
// the moved copy carries no quarantine, also on a file or folder without its write bit, and lands whole under the app's
// name, a copy of itself already there (the same bundle id) going to the Trash, but not one that runs, also one opened
// during the copy; another app there (another bundle id, as p2's `Pi.app`, or none) is never touched and stops the
// move, and a move under another name lands beside it; a copy that fails halfway leaves nothing there; a file of the
// copy that keeps its quarantine stops the move and is named; each way the move fails has the reason the alert says.
// The relaunch opens the app once the process given ended, from a session of its own, and ejects the disk image. An
// app on a mounted disk image is on a read-only volume, the disk image to eject; a translocated app's is none.

import Darwin
import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) struct AppLocationTests {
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
			for url in [app, binary] { try #require(quarantine(url)) }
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

		/// Marks `url` as downloaded, as Safari does.
		func quarantine(_ url: URL) -> Bool {
			let value = "0083;00000000;Safari;"
			return setxattr(
				url.path(percentEncoded: false), "com.apple.quarantine", value, value.utf8.count, 0, XATTR_NOFOLLOW)
				== 0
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

	/// Whether `url` (a file or a folder) carries a quarantine.
	private func quarantined(_ url: URL) -> Bool {
		getxattr(url.path(percentEncoded: false), "com.apple.quarantine", nil, 0, 0, XATTR_NOFOLLOW) >= 0
	}

	@Test func anAppOnAReadOnlyVolumeIsOfferedTheMoveOneOnAWritableVolumeIsNot() throws {
		#expect(
			AppLocation.isReadOnly(URL(filePath: "/System/Applications/Calculator.app", directoryHint: .isDirectory)))
		let fixture = try Fixture()
		defer { fixture.done() }
		#expect(!AppLocation.isReadOnly(fixture.app))
	}

	@Test func theSystemVolumeIsNoDiskImageToEject() {
		#expect(
			AppLocation.diskImage(of: URL(filePath: "/System/Applications/Calculator.app", directoryHint: .isDirectory))
				== nil)
	}

	@Test func theMoveGoesToTheSystemsApplicationsWhenWritableElseThePersonsOwn() throws {
		let fixture = try Fixture()
		defer { fixture.done() }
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
		let fixture = try Fixture()
		defer { fixture.done() }
		let moved = try await AppLocation.move(fixture.app, into: fixture.destination, isRunning: { _ in false })
		#expect(moved.standardizedFileURL == fixture.moved.standardizedFileURL)
		#expect(fixture.destinationNames == [fixture.name], "no staging copy left")
		let binary = moved.appending(path: "Contents/MacOS/Pi")
		#expect(try String(contentsOf: binary, encoding: .utf8) == "the app")
		let carried = [moved, binary, fixture.app].map(quarantined)
		#expect(carried == [false, false, true], "the copy without its quarantine, the original as it was")
	}

	@Test func aFileOrFolderWithoutItsWriteBitLosesItsQuarantineAndKeepsItsMode() async throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		let file = fixture.app.appending(path: "Contents/locked")
		try Data("locked".utf8).write(to: file)
		try #require(fixture.quarantine(file))
		let folder = fixture.app.appending(path: "Contents/MacOS", directoryHint: .isDirectory)
		try #require(fixture.quarantine(folder))
		try #require(chmod(file.path(percentEncoded: false), 0o444) == 0)
		try #require(chmod(folder.path(percentEncoded: false), 0o555) == 0)
		// The fixture's removal needs the folder writable again, and its copy, if the move made one.
		defer {
			for url in [folder, fixture.moved.appending(path: "Contents/MacOS")] {
				chmod(url.path(percentEncoded: false), 0o755)
			}
		}
		let moved = try await AppLocation.move(fixture.app, into: fixture.destination, isRunning: { _ in false })
		let copies = [
			moved.appending(path: "Contents/locked"),
			moved.appending(path: "Contents/MacOS", directoryHint: .isDirectory),
		]
		#expect(copies.map(quarantined) == [false, false])
		let modes = try copies.map {
			try FileManager.default.attributesOfItem(atPath: $0.path(percentEncoded: false))[.posixPermissions] as? Int
		}
		#expect(modes == [0o444, 0o555])
	}

	@Test func aCopyOfItselfAlreadyThereGoesToTheTrash() async throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		try fixture.occupied(marker: "older")
		_ = try await AppLocation.move(fixture.app, into: fixture.destination, isRunning: { _ in false })
		#expect(!fixture.stillThere("older"))
		#expect(fixture.destinationNames == [fixture.name])
	}

	@Test func anotherAppThereIsLeftAsItIsAndStopsTheMove() async throws {
		// p2's Pi.app (com.earendil.pi) has this app's name, and never goes to the Trash.
		for bundleID in ["com.earendil.pi", nil] as [String?] {
			let fixture = try Fixture()
			defer { fixture.done() }
			if let bundleID {
				try fixture.occupied(bundleID: bundleID, marker: "p2")
			} else {
				// A folder of that name that is no app: no Info.plist, no bundle id.
				try FileManager.default.createDirectory(at: fixture.moved, withIntermediateDirectories: true)
				try Data("p2".utf8).write(to: fixture.moved.appending(path: "p2"))
			}
			await #expect(throws: AppMoveError.otherApp(fixture.moved, bundleID: bundleID)) {
				try await AppLocation.move(fixture.app, into: fixture.destination, isRunning: { _ in false })
			}
			#expect(fixture.stillThere("p2"), "untouched")
			#expect(fixture.destinationNames == [fixture.name], "and nothing else came")
		}
	}

	@Test func aMoveUnderAnotherNameLandsBesideAnotherApp() async throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		try fixture.occupied(bundleID: "com.earendil.pi", marker: "p2")
		let moved = try await AppLocation.move(
			fixture.app, into: fixture.destination, named: "Pi Next.app", isRunning: { _ in false })
		#expect(moved.lastPathComponent == "Pi Next.app")
		#expect(AppLocation.bundleID(of: moved) == Fixture.bundleID)
		#expect(fixture.stillThere("p2"))
		#expect(Set(fixture.destinationNames) == [fixture.name, "Pi Next.app"])
	}

	@Test func aCopyOfItselfThatRunsStopsTheMove() async throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		try fixture.occupied(marker: "running")
		await #expect(throws: AppMoveError.running(fixture.moved)) {
			try await AppLocation.move(fixture.app, into: fixture.destination, isRunning: { $0 == fixture.moved })
		}
		#expect(fixture.destinationNames == [fixture.name], "the running app stays, and nothing else came")
	}

	@Test func aCopyOfItselfThereThatWasOpenedDuringTheCopyStopsTheMove() async throws {
		// Asked only before the half minute of the copy, a copy opened meanwhile would go to the Trash while it runs.
		let fixture = try Fixture()
		defer { fixture.done() }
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
		let fixture = try Fixture()
		defer { fixture.done() }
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
		let fixture = try Fixture()
		// An immutable file keeps its attributes, and `ditto` copies its flag: the copy's file keeps its quarantine.
		defer {
			let walk = FileManager.default.enumerator(atPath: fixture.folder.path(percentEncoded: false))
			while let path = walk?.nextObject() as? String {
				lchflags(fixture.folder.appending(path: path).path(percentEncoded: false), 0)
			}
			fixture.done()
		}
		let locked = fixture.app.appending(path: "Contents/locked")
		try Data("locked".utf8).write(to: locked)
		try #require(fixture.quarantine(locked))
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
		let fixture = try Fixture()
		defer { fixture.done() }
		let standIn = try await StandInApp(in: fixture.folder)
		defer { await standIn.end() }
		let waitedFor = try await WaitedFor(in: fixture.folder)
		defer { waitedFor.task.cancel() }
		let relaunched = try await AppLocation.relaunch(standIn.app, ejecting: nil, after: waitedFor.pid)
		let shell = await RelaunchShell(relaunched)
		defer { await shell.end() }
		#expect(getsid(shell.pid) == shell.pid, "it leads a session of its own")
		try await shell.waits()
		#expect(!standIn.opened, "nothing opened while the process runs")
		await waitedFor.end()
		try await shell.ended()
		// `open` returns once the app is launched; its marker comes as it starts.
		try #require(try await !pids(["-f", standIn.name]).isEmpty, "the app launched")
		try await until("the app's marker") { standIn.opened }
	}

	/// An app Launch Services can open, in `folder`: an executable compiled for it writes a marker (its pid) as it
	/// starts, then waits a minute; no Dock icon (`LSUIElement`), a name and a bundle id of its own.
	private struct StandInApp {
		/// Its executable's name, which no other process has.
		let name = "StandIn-\(UUID().uuidString)"
		let app: URL
		private let marker: String

		init(in folder: URL) async throws {
			app = folder.appending(path: "\(name).app", directoryHint: .isDirectory)
			marker = folder.appending(path: "opened").path(percentEncoded: false)
			let macOS = app.appending(path: "Contents/MacOS", directoryHint: .isDirectory)
			try FileManager.default.createDirectory(at: macOS, withIntermediateDirectories: true)
			let source = folder.appending(path: "stand-in.c")
			try Data(
				#"""
				#include <stdio.h>
				#include <unistd.h>
				int main(void) {
					FILE *f = fopen(MARKER, "w");
					if (f) { fprintf(f, "%d\n", getpid()); fclose(f); }
					sleep(60);
					return 0;
				}
				"""#.utf8
			).write(to: source)
			let compiled = try await ChildProcess.run(
				URL(filePath: "/usr/bin/xcrun"),
				[
					"clang", "-DMARKER=\"\(marker)\"", source.path(percentEncoded: false), "-o",
					macOS.appending(path: name).path(percentEncoded: false),
				],
				deadline: .seconds(50))
			try #require(compiled.end == .exited(0), "compiled: \(compiled.lastErrorLine ?? "")")
			let info: [String: Any] = [
				"CFBundleExecutable": name, "CFBundleIdentifier": "com.earendil.pi.test.\(UUID().uuidString)",
				"CFBundlePackageType": "APPL", "LSUIElement": true,
			]
			try PropertyListSerialization.data(fromPropertyList: info, format: .xml, options: 0)
				.write(to: app.appending(path: "Contents/Info.plist"))
		}

		/// Whether it started: its marker holds its pid.
		var opened: Bool { pidWritten(in: marker) != nil }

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

	/// Every way the move fails, and the reason the alert says for it.
	private static let reasons: [(error: AppMoveError, reason: String)] = [
		(
			.running(URL(filePath: "/Applications/Pi.app", directoryHint: .isDirectory)),
			"Quit the Pi in /Applications first."
		),
		(
			.otherApp(URL(filePath: "/Applications/Pi.app", directoryHint: .isDirectory), bundleID: "com.earendil.pi"),
			"Another app is at /Applications/Pi.app. It was left as it is."
		),
		(
			.otherApp(URL(filePath: "/Applications/Pi.app", directoryHint: .isDirectory), bundleID: nil),
			"Another app is at /Applications/Pi.app. It was left as it is."
		),
		(.copyFailed("ditto: /Volumes/Pi/Pi.app: Permission denied"), "ditto: /Volumes/Pi/Pi.app: Permission denied"),
		(
			.quarantineKept("/Applications/.Pi.app-1/Contents: Operation not permitted"),
			"/Applications/.Pi.app-1/Contents: Operation not permitted"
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
		let waitedFor = try await WaitedFor(in: fixture.folder)
		defer { waitedFor.task.cancel() }
		// No app there: `open` fails and starts nothing, and the eject follows all the same.
		let app = fixture.folder.appending(path: "Missing.app", directoryHint: .isDirectory)
		let relaunched = try await AppLocation.relaunch(app, ejecting: volume.mount, after: waitedFor.pid)
		let shell = await RelaunchShell(relaunched)
		defer { await shell.end() }
		try await shell.waits()
		#expect(volume.isAttached, "attached while the process runs")
		await waitedFor.end()
		try await shell.ended()
		#expect(!volume.isAttached)
	}
}

/// A process the relaunch waits for, as for the app it relaunches after: run in a task that ends it when cancelled.
private struct WaitedFor {
	let pid: pid_t
	let task: Task<ChildOutcome, any Error>

	/// Starts it, its pid file in `folder`, and returns once its pid is written; fails once it ended without it.
	///
	/// A start that fails ends it before it throws: the caller has no value to end it with.
	init(in folder: URL) async throws {
		let said = folder.appending(path: "waited-for-\(UUID().uuidString)").path(percentEncoded: false)
		let over = Latch<Void>()
		let running = Task.detached {
			defer { over.set(()) }
			return try await ChildProcess.run(
				URL(filePath: "/bin/sh"), ["-c", "echo $$ > '\(said)'; exec /bin/sleep 600"], deadline: .seconds(50))
		}
		do {
			// The file is there before the pid is in it.
			try await until("the process to wait for, or its end") {
				if pidWritten(in: said) != nil { return true }
				return await over.value(within: .zero) != nil
			}
			pid = try #require(pidWritten(in: said), "the process to wait for ended without its pid")
		} catch {
			running.cancel()
			_ = await running.result
			throw error
		}
		task = running
	}

	/// Ends it and returns once it is reaped (`ChildProcess.run` reaps it).
	func end() async {
		task.cancel()
		_ = await task.result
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

/// The pid written in the file at `path`, once it is all there; never 0 or 1, which as a pid to kill would end this
/// process's group or every process of this user's.
private func pidWritten(in path: String) -> pid_t? {
	(try? String(contentsOfFile: path, encoding: .utf8))
		.flatMap { $0.hasSuffix("\n") ? pid_t($0.dropLast()) : nil }
		.flatMap { $0 > 1 ? $0 : nil }
}
