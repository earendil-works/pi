// The move to Applications at launch (AppMove.swift), with the phase it is in at each step, on an app in a temporary
// folder and actions the test records.

import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor final class AppMoveTests {
	/// An app in a temporary folder and an Applications folder beside it, removed by `done`; what the person was
	/// asked and told, and what the move did.
	@MainActor private final class Fixture {
		let folder = FileManager.default.temporaryDirectory.appending(path: "app-move-\(UUID().uuidString)")
			.resolvingSymlinksInPath()
		var app: URL { folder.appending(path: "volume/Pi Roam.app", directoryHint: .isDirectory) }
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
				tellFailed: { [self] failure in
					happened.append("told while \(Self.phase(of: made)): \(failure.title) \(failure.detail)")
				},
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

		/// The phase `move` is in, by its case's name, and why the app stays by its case's name alone.
		private static func phase(of move: AppMove?) -> String {
			switch move?.phase {
			case nil: "no move"
			case .idle: "idle"
			case .moving: "moving"
			case .relaunching: "relaunching"
			case .staying(let stay)?: "staying, \(name(of: stay))"
			}
		}

		/// Why the app stays, by its case's name alone.
		static func name(of stay: AppMove.Stay) -> String {
			switch stay {
			case .notNeeded: "not needed"
			case .declined: "declined"
			case .failed(.move): "move failed"
			case .failed(.relaunch): "relaunch failed"
			}
		}

		/// What `atLaunch` goes on with: the launch, and why the app stays.
		func goOn(_ stay: AppMove.Stay) {
			happened.append("go on, \(Self.name(of: stay))")
		}

		func done() {
			try? FileManager.default.removeItem(at: folder)
		}
	}

	private let fixture: Fixture

	init() throws {
		fixture = try Fixture()
	}

	isolated deinit {
		fixture.done()
	}

	/// A relaunch that did not happen.
	private struct RelaunchRefused: LocalizedError {
		var errorDescription: String? { "the relaunch was refused" }
	}

	@Test func `from a writable volume the launch goes on at once, nothing offered`() throws {
		let move = fixture.move()
		#expect(move.phase == .idle)
		move.atLaunch(fixture.app, readOnly: false, then: fixture.goOn)
		#expect(fixture.happened == ["go on, not needed"])
		#expect(move.phase == .staying(.notNeeded))
	}

	@Test func `Not Now goes on with the launch`() throws {
		fixture.accepts = false
		let move = fixture.move()
		move.atLaunch(fixture.app, readOnly: true, then: fixture.goOn)
		#expect(fixture.happened == ["offered while idle", "go on, declined"])
		#expect(move.phase == .staying(.declined))
	}

	@Test func moveCopiesTheAppHasItStartOnceThisOneQuitAndQuits() async throws {
		let move = fixture.move()
		move.atLaunch(fixture.app, readOnly: true, then: fixture.goOn)
		#expect(move.phase == .moving)
		#expect(move.phase.isMoving, "the covers say it moves")
		try await until("the app quit") { fixture.happened.last?.hasPrefix("quit") == true }
		#expect(
			fixture.happened == [
				"offered while idle", "relaunch Pi Roam.app from Applications while relaunching",
				"quit while relaunching",
			])
		#expect(move.phase == .relaunching)
		#expect(move.phase.isMoving, "the covers say it moves until the app quit")
		#expect(
			FileManager.default.fileExists(
				atPath: fixture.applications.appending(path: "Pi Roam.app").path(percentEncoded: false)))
	}

	@Test func `a move that fails is told, and the launch goes on`() async throws {
		// A folder that cannot be written to: the copy fails.
		try #require(chmod(fixture.applications.path(percentEncoded: false), 0o555) == 0)
		defer { chmod(fixture.applications.path(percentEncoded: false), 0o755) }
		let move = fixture.move()
		move.atLaunch(fixture.app, readOnly: true, then: fixture.goOn)
		try await until("the launch goes on") { fixture.happened.last?.hasPrefix("go on") == true }
		guard case .staying(.failed(.move(let reason))) = move.phase else {
			Issue.record("the move did not fail: \(move.phase)")
			return
		}
		#expect(reason.hasPrefix("ditto: "), "ditto's last line: \(reason)")
		#expect(
			fixture.happened == [
				"offered while idle",
				"told while staying, move failed: \(AppName.display) couldn't be moved to Applications. \(reason)",
				"go on, move failed",
			])
		#expect(!move.phase.isMoving)
	}

	@Test func `a relaunch that fails is told as its own failure, the app does not quit, and the launch goes on`()
		async throws
	{
		fixture.relaunchFails = true
		let relaunch = AppMove.Failure.relaunch
		let move = fixture.move()
		move.atLaunch(fixture.app, readOnly: true, then: fixture.goOn)
		try await until("the launch goes on") { fixture.happened.last?.hasPrefix("go on") == true }
		#expect(
			fixture.happened == [
				"offered while idle", "relaunch Pi Roam.app from Applications while relaunching",
				"told while staying, relaunch failed: \(relaunch.title) \(relaunch.detail)",
				"go on, relaunch failed",
			])
		#expect(move.phase == .staying(.failed(.relaunch)))
	}

	@Test(arguments: [
		(
			AppMove.Failure.move(reason: "ditto: No space left on device"),
			"\(AppName.display) couldn't be moved to Applications.",
			"ditto: No space left on device"
		),
		(
			.relaunch, "Pi Roam was moved to Applications, but couldn't reopen automatically.",
			"Pi Roam keeps running from where it is now. Next time, open Pi Roam from Applications."
		),
	])
	func `each failure's alert says it in its own words`(failure: AppMove.Failure, title: String, detail: String) {
		#expect(failure.title == title)
		#expect(failure.detail == detail)
	}
}
