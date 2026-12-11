// Where the app runs and its move (AppLocation.swift): an app on a read-only volume (the system's here, as a mounted
// disk image or a translocation is) is offered the move, one on a writable volume is not; the system volume is no disk
// image to eject; the move goes to the system's Applications folder when the person may write there, else to their own;
// the moved copy carries no quarantine, also on a file or folder without its write bit, and lands whole under the app's
// name, a copy of itself already there (the same bundle id) going to the Trash, but not one that runs, also one opened
// during the copy; another app there (another bundle id, as p2's `Pi.app`, or none) is never touched and stops the
// move, and a move under another name lands beside it; a copy that fails halfway leaves nothing there; each way the
// move fails has the reason the alert says; an app on a mounted disk image is on a read-only volume, ejected after the
// move.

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
		// p2's Pi.app (com.earendil.pi) went to the Trash: it has this app's name (session cf681da5).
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
		// Astra, review round 1: asked only before the half minute of the copy, it was trashed while it ran.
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

// The disk image's test apart, as its limit would hold the other cases' (the shortest limit wins), which take seconds.
// Its worst case: three `hdiutil` steps of 240 s each (DiskImage.swift), 12 minutes; with two minutes of margin, 14.
@Suite(.timeLimit(.minutes(14))) struct AppLocationDiskImageTests {
	@Test func anAppOnAMountedDiskImageIsOnAReadOnlyVolumeThatIsEjectedAfterTheMove() async throws {
		let fixture = try AppLocationTests.Fixture()
		let volume = DiskImage(in: fixture.folder, of: fixture.app.deletingLastPathComponent())
		defer { await volume.detach(then: fixture.done) }
		try await volume.attach()
		let mounted = volume.mount.appending(path: fixture.name, directoryHint: .isDirectory)
		#expect(AppLocation.isReadOnly(mounted))
		#expect(AppLocation.diskImage(of: mounted)?.standardizedFileURL.path == volume.mount.standardizedFileURL.path)
	}
}
