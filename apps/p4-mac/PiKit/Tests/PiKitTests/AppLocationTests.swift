// Where the app runs and its move (AppLocation.swift): an app on a read-only volume (the system's here, as a mounted disk
// image or a translocation is) is offered the move, one on a writable volume is not; the system volume is no disk image
// to eject; the move goes to the system's Applications folder when the person may write there, else to their own; the
// moved copy carries no quarantine, also on a file or folder without its write bit, and lands whole under the app's
// name, an app already there going to the Trash, but not one that runs, also one opened during the copy; a copy that
// fails halfway leaves nothing there; an app on a mounted disk image is on a read-only volume, ejected after the move.
import Darwin
import Foundation
import Testing
@testable import PiKit

@Suite(.timeLimit(.minutes(1))) struct AppLocationTests {
	/// A temporary folder with an app (`Pi-<id>.app`, quarantined) and a destination folder, removed by `done`.
	private struct Fixture {
		let folder = FileManager.default.temporaryDirectory.appending(path: "app-location-\(UUID().uuidString)")
			.resolvingSymlinksInPath()
		let name = "Pi-\(UUID().uuidString).app"
		var app: URL { folder.appending(path: "volume/\(name)", directoryHint: .isDirectory) }
		var destination: URL { folder.appending(path: "Applications", directoryHint: .isDirectory) }
		var moved: URL { destination.appending(path: name, directoryHint: .isDirectory) }

		init() throws {
			let binary = app.appending(path: "Contents/MacOS/Pi")
			try FileManager.default.createDirectory(at: binary.deletingLastPathComponent(), withIntermediateDirectories: true)
			try FileManager.default.createDirectory(at: destination, withIntermediateDirectories: true)
			try Data("the app".utf8).write(to: binary)
			for url in [app, binary] { #expect(quarantine(url)) }
		}

		/// Marks `url` as downloaded, as Safari does.
		func quarantine(_ url: URL) -> Bool {
			let value = "0083;00000000;Safari;"
			return setxattr(url.path(percentEncoded: false), "com.apple.quarantine", value, value.utf8.count, 0, XATTR_NOFOLLOW) == 0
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
		#expect(AppLocation.isReadOnly(URL(filePath: "/System/Applications/Calculator.app", directoryHint: .isDirectory)))
		let fixture = try Fixture()
		defer { fixture.done() }
		#expect(!AppLocation.isReadOnly(fixture.app))
	}

	@Test func anAppOnAMountedDiskImageIsOnAReadOnlyVolumeThatIsEjectedAfterTheMove() async throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		let image = fixture.folder.appending(path: "Pi.dmg")
		let mount = fixture.folder.appending(path: "mnt", directoryHint: .isDirectory)
		let hdiutil = URL(filePath: "/usr/bin/hdiutil")
		let source = fixture.app.deletingLastPathComponent().path(percentEncoded: false)
		// hdiutil says why it fails (a busy image service, a slow machine): no `-quiet`, its last line in the failure.
		let made = try await ChildProcess.run(
			hdiutil, ["create", "-srcfolder", source, "-format", "UDZO", image.path(percentEncoded: false)],
			deadline: .seconds(240))
		try #require(made.end == .exited(0), "hdiutil create: \(made.end) \(made.lastErrorLine ?? "")")
		let attached = try await ChildProcess.run(
			hdiutil, ["attach", "-nobrowse", "-mountpoint", mount.path(percentEncoded: false), image.path(percentEncoded: false)],
			deadline: .seconds(240))
		try #require(attached.end == .exited(0), "hdiutil attach: \(attached.end) \(attached.lastErrorLine ?? "")")
		let mounted = mount.appending(path: fixture.name, directoryHint: .isDirectory)
		let readOnly = AppLocation.isReadOnly(mounted)
		let diskImage = AppLocation.diskImage(of: mounted)?.standardizedFileURL.path
		// Detached before the checks count, awaited: a `defer` could only block a thread for it.
		_ = try? await ChildProcess.run(
			hdiutil, ["detach", "-force", mount.path(percentEncoded: false)], deadline: .seconds(240))
		#expect(readOnly)
		#expect(diskImage == mount.standardizedFileURL.path)
	}

	@Test func theSystemVolumeIsNoDiskImageToEject() {
		#expect(AppLocation.diskImage(of: URL(filePath: "/System/Applications/Calculator.app", directoryHint: .isDirectory)) == nil)
	}

	@Test func theMoveGoesToTheSystemsApplicationsWhenWritableElseThePersonsOwn() throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		#expect(try AppLocation.applicationsFolder(system: fixture.destination, home: fixture.folder) == fixture.destination)
		let own = try AppLocation.applicationsFolder(
			system: URL(filePath: "/System/Applications", directoryHint: .isDirectory), home: fixture.folder)
		#expect(own == fixture.folder.appending(path: "Applications", directoryHint: .isDirectory))
		var isFolder: ObjCBool = false
		#expect(FileManager.default.fileExists(atPath: own.path(percentEncoded: false), isDirectory: &isFolder) && isFolder.boolValue)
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
		#expect(fixture.quarantine(file))
		let folder = fixture.app.appending(path: "Contents/MacOS", directoryHint: .isDirectory)
		#expect(fixture.quarantine(folder))
		#expect(chmod(file.path(percentEncoded: false), 0o444) == 0)
		#expect(chmod(folder.path(percentEncoded: false), 0o555) == 0)
		let moved = try await AppLocation.move(fixture.app, into: fixture.destination, isRunning: { _ in false })
		let copies = [moved.appending(path: "Contents/locked"), moved.appending(path: "Contents/MacOS", directoryHint: .isDirectory)]
		#expect(copies.map(quarantined) == [false, false])
		let modes = try copies.map { try FileManager.default.attributesOfItem(atPath: $0.path(percentEncoded: false))[.posixPermissions] as? Int }
		#expect(modes == [0o444, 0o555])
		// The fixture's removal needs its folders writable again.
		for url in [folder, copies[1]] { chmod(url.path(percentEncoded: false), 0o755) }
	}

	@Test func anAppAlreadyThereGoesToTheTrash() async throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		try FileManager.default.createDirectory(at: fixture.moved, withIntermediateDirectories: true)
		try Data("older".utf8).write(to: fixture.moved.appending(path: "older"))
		_ = try await AppLocation.move(fixture.app, into: fixture.destination, isRunning: { _ in false })
		#expect(!FileManager.default.fileExists(atPath: fixture.moved.appending(path: "older").path(percentEncoded: false)))
		#expect(fixture.destinationNames == [fixture.name])
	}

	@Test func anAppAlreadyThereThatRunsStopsTheMove() async throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		try FileManager.default.createDirectory(at: fixture.moved, withIntermediateDirectories: true)
		await #expect(throws: AppMoveError.running(fixture.moved)) {
			try await AppLocation.move(fixture.app, into: fixture.destination, isRunning: { $0 == fixture.moved })
		}
		#expect(fixture.destinationNames == [fixture.name], "the running app stays, and nothing else came")
	}

	@Test func anAppThereThatWasOpenedDuringTheCopyStopsTheMove() async throws {
		// Astra, review round 1: asked only before the half minute of the copy, it was trashed while it ran.
		let fixture = try Fixture()
		defer { fixture.done() }
		try FileManager.default.createDirectory(at: fixture.moved, withIntermediateDirectories: true)
		try Data("running".utf8).write(to: fixture.moved.appending(path: "running"))
		var asked = 0
		await #expect(throws: AppMoveError.running(fixture.moved)) {
			try await AppLocation.move(fixture.app, into: fixture.destination, isRunning: { _ in
				asked += 1
				return asked > 1
			})
		}
		#expect(asked == 2, "asked before the copy and again before the replacement")
		#expect(fixture.destinationNames == [fixture.name], "the running app stays, the copy is gone")
		#expect(FileManager.default.fileExists(atPath: fixture.moved.appending(path: "running").path(percentEncoded: false)))
	}

	@Test func aCopyThatFailsHalfwayLeavesNothingThere() async throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		// A file `ditto` cannot read: it copies the rest, then fails.
		let unreadable = fixture.app.appending(path: "Contents/unreadable")
		try Data("secret".utf8).write(to: unreadable)
		#expect(chmod(unreadable.path(percentEncoded: false), 0o000) == 0)
		await #expect(throws: AppMoveError.self) {
			try await AppLocation.move(fixture.app, into: fixture.destination, isRunning: { _ in false })
		}
		#expect(fixture.destinationNames == [])
	}
}
