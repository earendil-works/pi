// The move to Applications at launch (AppMove.swift), with the phase it is in at each step: from a writable volume the
// start comes at once, nothing offered; from a read-only one the person is asked first: Not Now goes on with the start;
// Move copies the app into Applications, has the moved app start once this one quit, and quits, starting nothing here
// (the windows' covers say it moves meanwhile); a move that fails is told, and the start goes on from where the app is,
// also one that finds another app at its place (p2's `Pi.app`), which is left as it is, and one whose relaunch fails,
// which does not quit. Each action is called in the phase it belongs to.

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
		/// Whether the relaunch throws `RelaunchRefused`.
		var relaunchFails = false

		init() throws {
			try FileManager.default.createDirectory(
				at: app.appending(path: "Contents"), withIntermediateDirectories: true)
			try FileManager.default.createDirectory(at: applications, withIntermediateDirectories: true)
		}

		func move() -> AppMove {
			weak var made: AppMove?
			// Each action records the phase it was called in, so a phase set after its action shows.
			let actions = AppMove.Actions(
				offer: { [self] in
					happened.append("offered while \(Self.phase(of: made))")
					return accepts
				},
				tellFailed: { [self] in happened.append("told while \(Self.phase(of: made)): \($0)") },
				relaunch: { [self] app, diskImage in
					happened.append(
						"relaunch \(app.lastPathComponent) from \(app.deletingLastPathComponent().lastPathComponent)"
							+ (diskImage.map { ", ejecting \($0.path)" } ?? "") + " while \(Self.phase(of: made))")
					if relaunchFails { throw RelaunchRefused() }
				},
				quit: { [self] in happened.append("quit while \(Self.phase(of: made))") })
			let move = AppMove(actions: actions, folder: { [applications] in applications })
			made = move
			return move
		}

		/// The phase `move` is in, by its case's name alone.
		private static func phase(of move: AppMove?) -> String {
			switch move?.phase {
			case nil: "no move"
			case .failed: "failed"
			case let phase?: "\(phase)"
			}
		}

		func done() {
			try? FileManager.default.removeItem(at: folder)
		}
	}

	/// A relaunch that did not happen.
	private struct RelaunchRefused: LocalizedError {
		var errorDescription: String? { "the relaunch was refused" }
	}

	@Test func fromAWritableVolumeTheStartComesAtOnceNothingOffered() throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		let move = fixture.move()
		#expect(move.phase == .idle)
		move.atLaunch(fixture.app, readOnly: false) { fixture.happened.append("start") }
		#expect(fixture.happened == ["start"])
		#expect(move.phase == .notNeeded)
	}

	@Test func notNowGoesOnWithTheStart() throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		fixture.accepts = false
		let move = fixture.move()
		move.atLaunch(fixture.app, readOnly: true) { fixture.happened.append("start") }
		#expect(fixture.happened == ["offered while offering", "start"])
		#expect(move.phase == .declined)
	}

	@Test func moveCopiesTheAppHasItStartOnceThisOneQuitAndQuits() async throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		let move = fixture.move()
		move.atLaunch(fixture.app, readOnly: true) { fixture.happened.append("start") }
		#expect(move.phase == .moving)
		#expect(move.phase.isMoving, "the covers say it moves")
		try await until("the app quit") { fixture.happened.last?.hasPrefix("quit") == true }
		#expect(
			fixture.happened == [
				"offered while offering", "relaunch Pi.app from Applications while relaunching",
				"quit while relaunching",
			])
		#expect(move.phase == .relaunching)
		#expect(move.phase.isMoving, "the covers say it moves until the app quit")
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
		guard case .failed(let reason) = move.phase else {
			Issue.record("the move did not fail: \(move.phase)")
			return
		}
		#expect(reason.hasPrefix("ditto: "), "ditto's last line: \(reason)")
		#expect(fixture.happened == ["offered while offering", "told while failed: \(reason)", "start"])
		#expect(!move.phase.isMoving)
	}

	@Test func aRelaunchThatFailsIsToldTheAppDoesNotQuitAndTheStartGoesOn() async throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		fixture.relaunchFails = true
		let move = fixture.move()
		move.atLaunch(fixture.app, readOnly: true) { fixture.happened.append("start") }
		try await until("the start") { fixture.happened.last == "start" }
		#expect(
			fixture.happened == [
				"offered while offering", "relaunch Pi.app from Applications while relaunching",
				"told while failed: the relaunch was refused", "start",
			])
		#expect(move.phase == .failed(reason: "the relaunch was refused"))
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
		let shown = fixture.applications.appending(path: "Pi.app").path(percentEncoded: false)
		let reason = "Another app is at \(shown). It was left as it is."
		#expect(fixture.happened == ["offered while offering", "told while failed: \(reason)", "start"])
		#expect(move.phase == .failed(reason: reason))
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
