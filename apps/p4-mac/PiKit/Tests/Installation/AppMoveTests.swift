// The move to Applications at launch (AppMove.swift): from a writable volume the start comes at once, nothing offered;
// from a read-only one the person is asked first: Not Now goes on with the start; Move copies the app into
// Applications, has the moved app start once this one quit, and quits, starting nothing here (the windows' covers
// say it moves meanwhile); a move that fails is told, and the start goes on from where the app is, also one that finds
// another app at its place (p2's `Pi.app`), which is left as it is.

import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor struct AppMoveTests {
	/// An app in a temporary folder and an Applications folder beside it, removed by `done`; what the person was
	/// asked and told, and what the move did.
	@MainActor private final class Fixture {
		let folder = FileManager.default.temporaryDirectory.appending(path: "app-move-\(UUID().uuidString)")
			.resolvingSymlinksInPath()
		var app: URL { folder.appending(path: "volume/Pi.app", directoryHint: .isDirectory) }
		var applications: URL { folder.appending(path: "Applications", directoryHint: .isDirectory) }
		var happened: [String] = []
		var accepts = true

		init() throws {
			try FileManager.default.createDirectory(
				at: app.appending(path: "Contents"), withIntermediateDirectories: true)
			try FileManager.default.createDirectory(at: applications, withIntermediateDirectories: true)
		}

		func move() -> AppMove {
			let actions = AppMove.Actions(
				offer: { [self] in
					happened.append("offered")
					return accepts
				},
				tellFailed: { [self] in happened.append("told: \($0)") },
				relaunch: { [self] app, diskImage in
					happened.append(
						"relaunch \(app.lastPathComponent) from \(app.deletingLastPathComponent().lastPathComponent)"
							+ (diskImage.map { ", ejecting \($0.path)" } ?? ""))
				},
				quit: { [self] in happened.append("quit") })
			return AppMove(actions: actions, folder: { [applications] in applications })
		}

		func done() {
			try? FileManager.default.removeItem(at: folder)
		}
	}

	@Test func fromAWritableVolumeTheStartComesAtOnceNothingOffered() throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		fixture.move().atLaunch(fixture.app, readOnly: false) { fixture.happened.append("start") }
		#expect(fixture.happened == ["start"])
	}

	@Test func notNowGoesOnWithTheStart() throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		fixture.accepts = false
		fixture.move().atLaunch(fixture.app, readOnly: true) { fixture.happened.append("start") }
		#expect(fixture.happened == ["offered", "start"])
	}

	@Test func moveCopiesTheAppHasItStartOnceThisOneQuitAndQuits() async throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		let move = fixture.move()
		move.atLaunch(fixture.app, readOnly: true) { fixture.happened.append("start") }
		#expect(move.moving, "the covers say it moves")
		try await until("the app quit") { fixture.happened.last == "quit" }
		#expect(fixture.happened == ["offered", "relaunch Pi.app from Applications", "quit"])
		#expect(
			FileManager.default.fileExists(
				atPath: fixture.applications.appending(path: "Pi.app").path(percentEncoded: false)))
	}

	@Test func aMoveThatFailsIsToldAndTheStartGoesOn() async throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		// A folder that cannot be written to: the copy fails.
		try #require(chmod(fixture.applications.path(percentEncoded: false), 0o555) == 0)
		defer { chmod(fixture.applications.path(percentEncoded: false), 0o755) }
		let move = fixture.move()
		move.atLaunch(fixture.app, readOnly: true) { fixture.happened.append("start") }
		try await until("the start") { fixture.happened.last == "start" }
		try #require(fixture.happened.count == 3)
		#expect(fixture.happened.first == "offered")
		#expect(fixture.happened[1].hasPrefix("told: "))
		#expect(!move.moving)
	}

	@Test func anotherAppAtItsPlaceIsToldLeftAsItIsAndTheStartGoesOn() async throws {
		// p2's Pi.app (com.earendil.pi) went to the Trash (session cf681da5).
		let fixture = try Fixture()
		defer { fixture.done() }
		try Self.info(at: fixture.app, bundleID: "com.earendil.pi.dev")
		let p2 = fixture.applications.appending(path: "Pi.app", directoryHint: .isDirectory)
		try Self.info(at: p2, bundleID: "com.earendil.pi")
		let move = fixture.move()
		move.atLaunch(fixture.app, readOnly: true) { fixture.happened.append("start") }
		try await until("the start") { fixture.happened.last == "start" }
		#expect(
			fixture.happened == [
				"offered", "told: Another app is at \(p2.path(percentEncoded: false)). It was left as it is.", "start",
			])
		#expect(AppLocation.bundleID(of: p2) == "com.earendil.pi", "left as it is")
	}

	/// Writes an app's `Contents/Info.plist` at `app`, naming `bundleID`.
	private static func info(at app: URL, bundleID: String) throws {
		let contents = app.appending(path: "Contents", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: contents, withIntermediateDirectories: true)
		let plist = try PropertyListSerialization.data(
			fromPropertyList: ["CFBundleIdentifier": bundleID], format: .xml, options: 0)
		try plist.write(to: contents.appending(path: "Info.plist"))
	}
}
