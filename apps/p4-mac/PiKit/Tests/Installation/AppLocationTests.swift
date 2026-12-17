// Where the app runs and its move (AppLocation.swift), on stand-in apps in a temporary folder and on disk images
// (DiskImage.swift) as a read-only volume.

import Darwin
import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) final class AppLocationTests {
	/// A temporary folder with an app (`Pi-<id>.app`, quarantined), a destination folder and a stand-in Trash, removed
	/// by `done`.
	fileprivate struct Fixture {
		let folder = FileManager.default.temporaryDirectory.appending(path: "app-location-\(UUID().uuidString)")
			.resolvingSymlinksInPath()
		let name: String
		var app: URL { folder.appending(path: "volume/\(name)", directoryHint: .isDirectory) }
		var destination: URL { folder.appending(path: "Applications", directoryHint: .isDirectory) }
		var moved: URL { destination.appending(path: name, directoryHint: .isDirectory) }
		var trash: URL { folder.appending(path: "Trash", directoryHint: .isDirectory) }

		/// The app's bundle id, as this app's (`com.earendil.pi.dev`) is: its own copies have it.
		static let bundleID = "com.earendil.pi.dev"

		/// A fixture of an app named `name`.
		init(name: String = "Pi-\(UUID().uuidString).app") throws {
			self.name = name
			let binary = app.appending(path: "Contents/MacOS/Pi")
			try FileManager.default.createDirectory(
				at: binary.deletingLastPathComponent(), withIntermediateDirectories: true)
			try FileManager.default.createDirectory(at: destination, withIntermediateDirectories: true)
			try FileManager.default.createDirectory(at: trash, withIntermediateDirectories: true)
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

		/// The app's name in the destination folder from before the rename to Pi Roam.
		var former: URL { destination.appending(path: AppLocation.formerName, directoryHint: .isDirectory) }

		/// An app under the former name in the destination folder: a copy of this app (`bundleID`, by default) or
		/// another, holding a file `marker`.
		func formerApp(bundleID: String = Fixture.bundleID, marker: String) throws {
			try Self.info(at: former, bundleID: bundleID)
			try Data(marker.utf8).write(to: former.appending(path: marker))
		}

		/// Whether the app at the destination still holds its file `marker`.
		func stillThere(_ marker: String) -> Bool {
			FileManager.default.fileExists(atPath: moved.appending(path: marker).path(percentEncoded: false))
		}

		/// The names in the destination folder.
		var destinationNames: [String] {
			(try? FileManager.default.contentsOfDirectory(atPath: destination.path(percentEncoded: false))) ?? []
		}

		/// Moves the app into the destination folder, `isRunning` saying whether an app runs at a path, into the
		/// stand-in Trash what goes to the Trash.
		@concurrent func move(isRunning: (URL) -> Bool = { _ in false }) async throws -> URL {
			try await AppLocation.move(app, into: destination, isRunning: isRunning) { [trash] in
				try FileManager.default.moveItem(at: $0, to: trash.appending(path: $0.lastPathComponent))
			}
		}

		func done() {
			try? FileManager.default.removeItem(at: folder)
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
		let moved = try await fixture.move()
		#expect(moved.standardizedFileURL == fixture.moved.standardizedFileURL)
		#expect(fixture.destinationNames == [fixture.name], "no staging copy left")
		let binary = moved.appending(path: "Contents/MacOS/Pi")
		#expect(try String(contentsOf: binary, encoding: .utf8) == "the app")
		let carried = [moved, binary, fixture.app].map { isQuarantined($0.path(percentEncoded: false)) }
		#expect(carried == [false, false, true], "the copy without its quarantine, the original as it was")
	}

	@Test func aCopyOfItselfAlreadyThereGoesToTheTrash() async throws {
		try fixture.occupied(marker: "older")
		_ = try await fixture.move()
		#expect(!fixture.stillThere("older"))
		#expect(fixture.destinationNames == [fixture.name])
		let trashed = fixture.trash.appending(path: "\(fixture.name)/older").path(percentEncoded: false)
		#expect(FileManager.default.fileExists(atPath: trashed))
	}

	// An app of another bundle id under this app's name never goes to the Trash; nil: a folder of that name that is no
	// app (no Info.plist, no bundle id).
	@Test(arguments: ["com.earendil.pi", nil] as [String?])
	func anotherAppThereIsLeftAsItIsAndStopsTheMove(_ bundleID: String?) async throws {
		if let bundleID {
			try fixture.occupied(bundleID: bundleID, marker: "other")
		} else {
			try FileManager.default.createDirectory(at: fixture.moved, withIntermediateDirectories: true)
			try Data("other".utf8).write(to: fixture.moved.appending(path: "other"))
		}
		await #expect(throws: AppMoveError.otherApp(fixture.moved, bundleID: bundleID)) { try await fixture.move() }
		#expect(fixture.stillThere("other"), "untouched")
		#expect(fixture.destinationNames == [fixture.name], "and nothing else came")
	}

	@Test func aCopyOfItselfThatRunsStopsTheMove() async throws {
		try fixture.occupied(marker: "running")
		await #expect(throws: AppMoveError.running(fixture.moved)) {
			try await fixture.move(isRunning: { $0 == fixture.moved })
		}
		#expect(fixture.destinationNames == [fixture.name], "the running app stays, and nothing else came")
	}

	@Test func aCopyOfItselfUnderItsNameFromBeforeTheRenameGoesToTheTrashOnceMoved() async throws {
		try fixture.formerApp(marker: "older")
		_ = try await fixture.move()
		#expect(fixture.destinationNames == [fixture.name])
		let trashed = fixture.trash.appending(path: "Pi.app/older").path(percentEncoded: false)
		#expect(FileManager.default.fileExists(atPath: trashed))
	}

	// A bundle moved under the former name, in any case (a case-insensitive volume holds one file for both), is the app
	// just moved: never trashed.
	@Test(arguments: ["Pi.app", "pi.app"])
	func anAppMovedUnderTheNameFromBeforeTheRenameStays(_ name: String) async throws {
		let named = try Fixture(name: name)
		defer { named.done() }
		let moved = try await named.move()
		#expect(FileManager.default.fileExists(atPath: moved.appending(path: "Contents/MacOS/Pi").path()))
		#expect(try FileManager.default.contentsOfDirectory(atPath: named.trash.path()) == [], "nothing trashed")
	}

	@Test func aCopyUnderTheNameFromBeforeTheRenameThatCannotGoLeavesTheMoveDone() async throws {
		try fixture.formerApp(marker: "older")
		let moved = try await AppLocation.move(
			fixture.app, into: fixture.destination, isRunning: { _ in false },
			trash: { _ in throw CocoaError(.fileWriteNoPermission) })
		#expect(moved.standardizedFileURL == fixture.moved.standardizedFileURL, "moved all the same")
		#expect(FileManager.default.fileExists(atPath: fixture.former.appending(path: "older").path()), "it stays")
	}

	@Test func aCopyOfItselfUnderItsNameFromBeforeTheRenameThatRunsStays() async throws {
		try fixture.formerApp(marker: "running")
		let former = fixture.former
		let moved = try await fixture.move(isRunning: { $0 == former })
		#expect(moved.standardizedFileURL == fixture.moved.standardizedFileURL, "moved all the same")
		#expect(Set(fixture.destinationNames) == [fixture.name, "Pi.app"], "the running app stays")
		#expect(FileManager.default.fileExists(atPath: fixture.former.appending(path: "running").path()))
	}

	// p2's `Pi.app` (bundle id `com.earendil.pi`) is another app; nil: a folder of that name that is no app.
	@Test(arguments: ["com.earendil.pi", nil] as [String?])
	func anotherAppUnderTheNameFromBeforeTheRenameStays(_ bundleID: String?) async throws {
		if let bundleID {
			try fixture.formerApp(bundleID: bundleID, marker: "other")
		} else {
			try FileManager.default.createDirectory(at: fixture.former, withIntermediateDirectories: true)
			try Data("other".utf8).write(to: fixture.former.appending(path: "other"))
		}
		_ = try await fixture.move()
		#expect(Set(fixture.destinationNames) == [fixture.name, "Pi.app"], "moved, the other app untouched")
		#expect(FileManager.default.fileExists(atPath: fixture.former.appending(path: "other").path()))
	}

	@Test func aCopyOfItselfThereThatWasOpenedDuringTheCopyStopsTheMove() async throws {
		// Asked only before the half minute of the copy, a copy opened meanwhile would go to the Trash while it runs.
		try fixture.occupied(marker: "running")
		var asked = 0
		await #expect(throws: AppMoveError.running(fixture.moved)) {
			try await fixture.move(isRunning: { _ in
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
		let error = try await #require(throws: AppMoveError.self) { try await fixture.move() }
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
		let error = try await #require(throws: AppMoveError.self) { try await fixture.move() }
		guard case .quarantineKept(let line) = error else {
			Issue.record("the move failed otherwise than by the quarantine: \(error)")
			return
		}
		#expect(line.hasSuffix("/Contents/locked: Operation not permitted"), "the file and why: \(line)")
		// The staging copy stays beside it: the immutable file stops its removal too.
		#expect(!fixture.destinationNames.contains(fixture.name), "nothing under the app's name")
	}

	/// The ways the move fails in the app's own words, and the reason the alert says for each (a failed step's line
	/// is said as given: AppMoveTests).
	private static let reasons: [(error: AppMoveError, reason: String)] = [
		(
			.running(URL(filePath: "/Applications/Pi Roam.app", directoryHint: .isDirectory)),
			"Quit the Pi Roam app in /Applications first."
		)
	]

	@Test(arguments: reasons)
	func aFailedMoveSaysItsReason(_ error: AppMoveError, _ reason: String) {
		#expect(error.localizedDescription == reason)
	}

	// The owner's words (2026-12-15): what is in the way, named as the Finder shows it, and what to do.
	@Test func anotherAppInTheWayIsNamedAsTheFinderShowsItWithWhatToDo() throws {
		// Another app under this app's name: "Pi Roam.app" in a folder "Applications", its extension hidden as the
		// Finder hides an app's.
		var other = fixture.destination.appending(path: "Pi Roam.app", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
		var hidden = URLResourceValues()
		hidden.hasHiddenExtension = true
		try other.setResourceValues(hidden)
		#expect(
			AppMoveError.otherApp(other, bundleID: "com.earendil.pi").localizedDescription
				== "Another app named “Pi Roam” is already in Applications. Move it to the Trash or rename it, then open Pi Roam again."
		)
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
}
