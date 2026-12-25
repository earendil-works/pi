// The start's model (LocalPi.swift) with a payload the test makes, whose Node is a stand-in script: it records how it
// is run and acts as `node --version` and as `pi-roam start` (holding, failing or succeeding as the test says). A
// running Pi is used as it is, nothing copied or run; with none, the copy's Node runs once, then `pi-roam start` with
// the copy's Pi Roam, the default Pi (no `--pi`), in the login environment the model is given with the app's home
// folder as `HOME`, from the home folder, its standard output (an owner link) never read; the copy's Node, never the
// payload's; a Pi that is only starting is left to `pi-roam start`; a `pi-roam start` that cannot be spawned fails as
// not spawned; a failed start keeps Pi Roam's last line and the log it names, and Try Again starts anew; a start past
// its deadline is ended and fails; an ask while a start runs is that start; a payload that differs from its manifest
// starts nothing; a bundle without a payload starts nothing; followers are told each change in the order they began. Pi
// Roam runs on the default Pi plainly, on another with `--pi <name>`; a stop runs the copy's `pi-roam stop` in the
// app's own environment and returns once it ended, after which the Pi starts again when asked.

import Foundation
import Synchronization
import Testing

@testable import PiKit

@Suite(.serialized, .timeLimit(.minutes(1))) @MainActor struct LocalPiTests {
	/// How the stand-in records the copy's Node: its `--version`, and its `pi-roam start` of the copy's Pi Roam with
	/// `arguments`, from the home folder, in the login environment, its standard output on `/dev/null`.
	private func runs(_ fixture: StandInRuntime, starting arguments: String) throws -> [String] {
		let copy = fixture.root.appending(path: try #require(fixture.copies.first), directoryHint: .isDirectory)
		let node = copy.appending(path: "node/bin/node").path(percentEncoded: false)
		let roam = copy.appending(path: StandInRuntime.roam).path(percentEncoded: false)
		let home = URL.homeDirectory.path(percentEncoded: false)
		let cwd = home.hasSuffix("/") ? String(home.dropLast()) : home
		return ["\(node) --version", "\(node) \(roam) start\(arguments)|cwd=\(cwd)|mark=login|out=Character Device"]
	}

	/// Waits until `pi` settled: no start under way.
	private func settled(_ pi: LocalPi) async throws {
		try await until("the start settled") { pi.state != .idle && !pi.state.isStarting }
	}

	@Test func aRunningPiIsUsedAsItIsNothingCopiedOrRun() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let held = try HeldSocket(
			status:
				#"{"kind":"running","pid":4242,"workers":[],"port":8789,"version":"0.0.1","startedAt":1,"failing":[]}"#,
			command: nil)
		defer { held.close() }
		let pi = fixture.localPi(held.directory)
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .attached)
		#expect(fixture.copies == [])
		#expect(fixture.runs == [])
	}

	@Test func aRunningPiOfAnOlderCopyIsOutdatedAndRestartsFromTheAppsBuildWhenAsked() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let older = try OlderServer(fixture, committedAt: "2026-11-30T15:04:05Z")
		defer { older.socket.close() }
		let pi = fixture.localPi(older.socket.directory)
		pi.startAsked()
		try await until("the older build found") { pi.state == .outdated }
		#expect(fixture.runs == [], "nothing runs unasked")
		pi.restartAsked()
		try await settled(pi)
		#expect(pi.state == .started)
		let run = try #require(fixture.runs.last)
		#expect(run.contains("\(StandInRuntime.roam) restart --replacing 4242|"), "\(run)")
		#expect(run.contains("|mark=login|"), "in the login environment, as a start")
	}

	@Test(arguments: [LocalPiState.started, .stopped])
	func aRestartAnsweredLateReplacesNoNewerServerAndStartsNoStoppedOne(_ end: LocalPiState) async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let folder = fixture.folder.appending(path: "held", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(
			at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
		let older = try OlderServer(fixture, committedAt: "2026-11-30T15:04:05Z", in: folder)
		let pi = fixture.localPi(folder)
		pi.startAsked()
		try await until("the older build found") { pi.state == .outdated }
		older.socket.stopListening()
		// Someone else's restart put a newer build there, or their stop nothing.
		try FileManager.default.removeItem(at: folder.appending(path: "server.sock"))
		let newer =
			end == .started
			? try OlderServer(fixture, pid: 4343, committedAt: "2026-12-03T00:00:00Z", in: folder) : nil
		defer { newer?.socket.close() }
		pi.restartAsked()
		try await settled(pi)
		#expect(pi.state == end)
		#expect(!fixture.runs.contains { $0.contains(" restart ") }, "\(fixture.runs)")
	}

	@Test func aServerThatDoesNotAnswerIsNotReplaced() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		// It answers the start and the comparison, then nothing: whoever holds the socket now may be anyone.
		let answers = Mutex(2)
		try FileManager.default.createDirectory(
			at: fixture.root.appending(path: "older-4242"), withIntermediateDirectories: true)
		try Data(#"{ "commit": "old", "committedAt": "2026-11-30T00:00:00Z", "node": "v26.13.1" }"#.utf8)
			.write(to: fixture.root.appending(path: "older-4242/build.json"))
		let held = try HeldSocket { _ in
			answers.withLock { left in
				left -= 1
				return left < 0 ? nil : #"{"kind":"running","pid":4242,"port":8789,"version":"0.0.1","startedAt":1}"#
			}
		}
		defer { held.close() }
		let pi = fixture.localPi(held.directory)
		pi.startAsked()
		try await until("the older build found") { pi.state == .outdated }
		pi.restartAsked()
		try await settled(pi)
		#expect(pi.state == .failed(.notAnswering))
		#expect(!fixture.runs.contains { $0.contains(" restart ") }, "\(fixture.runs)")
	}

	@Test func theStopAnswerWaitsForARestartUnderWayThenStops() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let older = try OlderServer(fixture, committedAt: "2026-11-30T15:04:05Z")
		defer { older.socket.close() }
		let pi = fixture.localPi(older.socket.directory)
		pi.startAsked()
		try await until("the older build found") { pi.state == .outdated }
		fixture.touch(fixture.hold)
		pi.restartAsked()
		try await until("pi-roam restart runs") { fixture.runs.contains { $0.contains(" restart ") } }
		let stopping = Task { await pi.stop() }
		try FileManager.default.removeItem(at: fixture.hold)
		await stopping.value
		#expect(pi.state == .stopped)
		#expect(fixture.runs.last?.contains(" stop|") == true, "stopped after the restart: \(fixture.runs)")
	}

	@Test func withNoPiTheCopysNodeRunsOnceThenPiRoamStartsTheDefaultPiWithoutDir() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let pi = fixture.localPi()
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .started)
		#expect(fixture.copies.count == 1, "the payload's copy, under its key")
		let expected = try runs(fixture, starting: "")
		#expect(fixture.runs == expected, "the copy's Node, never the payload's")
	}

	@Test func piRoamStartRunsWithTheAppsHomeFolderAsHome() async throws {
		// The app finds the default Pi under its home folder (`CFFIXED_USER_HOME` moves it), Pi Roam under `HOME`.
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let pi = fixture.localPi(environment: ["PATH": "/usr/bin:/bin", "PI_TEST_MARK": "login", "HOME": "/elsewhere"])
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .started)
		#expect(fixture.homes == [PiRoamCommandTests.home], "the app's home, not the login shell's HOME")
	}

	@Test func aPiThatIsOnlyStartingIsLeftToPiRoamStart() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let held = try HeldSocket(status: #"{"kind":"starting","pid":4242,"workers":[]}"#, command: nil)
		defer { held.close() }
		let pi = fixture.localPi(held.directory)
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .started)
		#expect(fixture.runs.count == 2, "pi-roam start ran: it waits for a starting Pi itself")
	}

	@Test func aFailedStartShowsPiRoamsLineAndTheLogItNamesAndTryAgainStartsAnew() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		fixture.touch(fixture.fail)
		let pi = fixture.localPi()
		pi.startAsked()
		try await settled(pi)
		#expect(
			pi.state
				== .failed(
					.roam(
						line: "pi-roam: the server did not start: it exited; see /tmp/pi roam test/logs/server.log",
						log: URL(filePath: "/tmp/pi roam test/logs/server.log"))))
		try FileManager.default.removeItem(at: fixture.fail)
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .started)
		#expect(fixture.copies.count == 1, "the copy reused")
		#expect(fixture.runs.filter { $0.contains(" start|") }.count == 2)
	}

	@Test func aStartPastItsDeadlineIsEndedAndFails() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		fixture.touch(fixture.hold)
		let pi = fixture.localPi(startDeadline: .milliseconds(300))
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .failed(.timedOut))
	}

	@Test func aPiRoamStartThatCannotBeSpawnedFailsAsNotSpawned() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		// A login environment over `ARG_MAX` (the most for arguments and environment together), with a margin:
		// `posix_spawn` of the start fails with E2BIG, while the warm, in the app's own environment, runs.
		let size = Int(sysconf(_SC_ARG_MAX)) + 4096
		let oversized = ["PATH": "/usr/bin:/bin", "PI_TEST_OVERSIZED": String(repeating: "x", count: size)]
		let pi = fixture.localPi(environment: oversized)
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .failed(.notSpawned))
		#expect(fixture.runs.count == 1, "Node ran once, pi-roam start never")
	}

	@Test func anAskWhileAStartRunsIsThatStart() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		fixture.touch(fixture.hold)
		let pi = fixture.localPi()
		pi.startAsked()
		pi.startAsked()
		try await until("pi-roam start runs") { fixture.runs.count == 2 }
		pi.startAsked()
		#expect(pi.state == .starting)
		try FileManager.default.removeItem(at: fixture.hold)
		try await settled(pi)
		#expect(pi.state == .started)
		#expect(fixture.runs.filter { $0.contains(" start|") }.count == 1)
	}

	@Test func aPayloadThatDiffersFromItsManifestStartsNothing() async throws {
		let fixture = try StandInRuntime(differing: true)
		defer { fixture.done() }
		let pi = fixture.localPi()
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .failed(.copy))
		#expect(fixture.copies == [])
		#expect(fixture.runs == [])
	}

	@Test func aBundleWithoutAPayloadStartsNothing() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let pi = fixture.localPi(payload: false)
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .unavailable)
		#expect(fixture.copies == [])
		#expect(fixture.runs == [])
	}

	@Test func piRoamRunsOnTheDefaultPiPlainlyOnAnotherWithItsName() {
		let copy = RuntimeCopy(
			key: "k", directory: URL(filePath: "/r/k", directoryHint: .isDirectory),
			build: RuntimeBuild(commit: "c", committedAt: .now, node: "v26.13.1"))
		let roam = copy.roam.path(percentEncoded: false)
		#expect(LocalPi.arguments(copy, "default", "start") == [roam, "start"])
		#expect(LocalPi.arguments(copy, "default", "stop") == [roam, "stop"])
		#expect(LocalPi.arguments(copy, "dev", "start") == [roam, "--pi", "dev", "start"])
	}

	@Test func aStopRunsTheCopysPiRoamStopInTheAppsEnvironmentAndReturnsOnceItEnded() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let pi = fixture.localPi()
		await pi.stop()
		#expect(pi.state == .stopped)
		let run = try #require(fixture.runs.last)
		#expect(run.components(separatedBy: "|")[0].hasSuffix(" stop"))
		#expect(run.contains("|mark=|"), "the app's own environment, not the login shell's")
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .started, "started again")
	}

	@Test func followersAreToldEachChangeInTheOrderTheyBegan() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let pi = fixture.localPi(payload: false)
		var told: [String] = []
		let first = pi.follow { told.append("first \($0)") }
		_ = pi.follow { told.append("second \($0)") }
		pi.startAsked()
		try await settled(pi)
		pi.unfollow(first)
		pi.startAsked()
		try await settled(pi)
		#expect(
			told == [
				"first checking", "second checking", "first unavailable", "second unavailable", "second checking",
				"second unavailable",
			])
	}
}
