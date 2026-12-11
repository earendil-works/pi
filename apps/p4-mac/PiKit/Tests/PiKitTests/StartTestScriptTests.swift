// The end-to-end start test's cleanup (scripts/start-test.swift's `clean`, which start-test.sh runs on every way out,
// also after an interrupt or a kill of the run: Astra, review round 1), with stand-ins: no screen, no Launch Services,
// nothing of the developer's runtime. It quits this run's instances (those with its data directory), no other instance
// of the app, and waits for an instance whose launch was under way, not for one Launch Services refused; a launch
// still unanswered after the wait fails it and keeps the copy (it may yet start the app); it removes the runtime's
// copy the run made only once the Pi on the data directory stopped, and keeps it, failing, when the Pi did not stop; a
// copy the run did not make stays. A run that cannot keep its record of the launches launches nothing. No case times
// anything, and none blocks a thread: every program is awaited through its end.
import Darwin
import Foundation
import Testing
@testable import PiKit

@Suite(.serialized, .timeLimit(.minutes(5))) struct StartTestScriptTests {
	/// The checkout's app folder, from this file's place in it.
	private static let appFolder = URL(filePath: #filePath).deletingLastPathComponent()
		.appending(path: "../../..", directoryHint: .isDirectory).standardized

	/// start-test.swift compiled once for the suite, in a folder of its own.
	private static let compiled = Task {
		try await compile(
			["swiftc", appFolder.appending(path: "scripts/start-test.swift").path(percentEncoded: false),
			 appFolder.appending(path: "PiKit/Sources/PiKit/Runtime.swift").path(percentEncoded: false)],
			to: "start-test")
	}

	/// A program that sleeps a minute, whatever its arguments, compiled once for the suite: the stand-in app's
	/// executable (a copy of a system program would be killed at its start: its signature is a platform one's).
	private static let sleeper = Task {
		let folder = FileManager.default.temporaryDirectory.appending(path: "sleeper-\(UUID().uuidString)")
		try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
		let source = folder.appending(path: "sleeper.c")
		try Data("#include <unistd.h>\nint main(void) { sleep(60); return 0; }\n".utf8).write(to: source)
		return try await compile(["clang", source.path(percentEncoded: false)], to: "sleeper")
	}

	/// Compiles with `xcrun` and `arguments` into a new folder's `name`.
	private static func compile(_ arguments: [String], to name: String) async throws -> URL {
		let folder = FileManager.default.temporaryDirectory.appending(path: "\(name)-\(UUID().uuidString)")
		try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
		let binary = folder.appending(path: name)
		let outcome = try await ChildProcess.run(
			URL(filePath: "/usr/bin/xcrun"), arguments + ["-o", binary.path(percentEncoded: false)],
			deadline: .seconds(240))
		try #require(outcome.end == .exited(0), "compiled \(name): \(outcome.lastErrorLine ?? "")")
		return binary
	}

	/// A stand-in app (its executable the sleeper), a stand-in runtime copy whose Node answers `stop` with `stopAnswer`
	/// and its status, and a state folder, in a temporary folder; `instances` started by `start`.
	private final class Fixture {
		let folder = FileManager.default.temporaryDirectory.appending(path: "start-test-clean-\(UUID().uuidString)")
			.resolvingSymlinksInPath()
		var app: URL { folder.appending(path: "Pi.app", directoryHint: .isDirectory) }
		var data: URL { folder.appending(path: "pi", directoryHint: .isDirectory) }
		var state: URL { folder.appending(path: "state", directoryHint: .isDirectory) }
		var copy: URL { folder.appending(path: "Runtime/\(String(repeating: "c", count: 64))", directoryHint: .isDirectory) }
		private(set) var instances: [Started] = []

		init(stopAnswer: String = "stopped", stopStatus: Int32 = 0, madeCopy: Bool = true) async throws {
			let executable = app.appending(path: "Contents/MacOS/Pi")
			try FileManager.default.createDirectory(
				at: executable.deletingLastPathComponent(), withIntermediateDirectories: true)
			try FileManager.default.copyItem(at: try await StartTestScriptTests.sleeper.value, to: executable)
			// The app's payload's manifest names a copy no one has: the computed copy is never this test's.
			let runtime = app.appending(path: "Contents/Resources/runtime")
			try FileManager.default.createDirectory(at: runtime, withIntermediateDirectories: true)
			try Data(UUID().uuidString.utf8).write(to: runtime.appending(path: "MANIFEST"))
			let node = copy.appending(path: "node/bin/node")
			try FileManager.default.createDirectory(at: node.deletingLastPathComponent(), withIntermediateDirectories: true)
			try Data("#!/bin/sh\necho '\(stopAnswer)'\nexit \(stopStatus)\n".utf8).write(to: node)
			try #require(chmod(node.path(percentEncoded: false), 0o755) == 0)
			try FileManager.default.createDirectory(at: state, withIntermediateDirectories: true)
			try #require(
				FileManager.default.createFile(
					atPath: state.appending(path: "launches").path(percentEncoded: false), contents: nil))
			if madeCopy { try Data(copy.path(percentEncoded: false).utf8).write(to: state.appending(path: "made-copy")) }
		}

		/// Starts an instance of the stand-in app on the data directory `on` (the run's by default), as Launch Services
		/// would, with the arguments the run gives.
		@discardableResult func start(on directory: URL? = nil) throws -> Started {
			let instance = Process()
			instance.executableURL = app.appending(path: "Contents/MacOS/Pi")
			instance.arguments = [
				"-PiDataDirectory", (directory ?? data).path(percentEncoded: false), "-ApplePersistenceIgnoreState", "YES",
			]
			let started = try Started(instance)
			instances.append(started)
			return started
		}

		/// Writes `lines` into the state's record of the launches, as the run does.
		func record(_ lines: String...) throws {
			try Data(lines.map { "\($0)\n" }.joined().utf8).write(to: state.appending(path: "launches"))
		}

		/// Where `clean` writes its standard output, read while it runs and after.
		var cleanOutput: URL { folder.appending(path: "clean-output") }

		/// What `clean` wrote on its standard output so far.
		var cleanSaid: String { (try? String(contentsOf: cleanOutput, encoding: .utf8)) ?? "" }

		/// Where `clean` writes its standard error, which a failure quotes.
		var cleanErrors: URL { folder.appending(path: "clean-errors") }

		/// What `clean` wrote on its standard error so far.
		var cleanComplained: String { (try? String(contentsOf: cleanErrors, encoding: .utf8)) ?? "" }

		/// Starts `clean`, its standard output to `cleanOutput` and its standard error to `cleanErrors`.
		///
		/// Ended with the fixture, should the test end first.
		func clean() async throws -> Started {
			let clean = Process()
			for file in [cleanOutput, cleanErrors] {
				try #require(FileManager.default.createFile(atPath: file.path(percentEncoded: false), contents: nil))
			}
			clean.standardOutput = try FileHandle(forWritingTo: cleanOutput)
			clean.standardError = try FileHandle(forWritingTo: cleanErrors)
			clean.executableURL = try await StartTestScriptTests.compiled.value
			clean.arguments = [
				"clean", app.path(percentEncoded: false), data.path(percentEncoded: false), state.path(percentEncoded: false),
			]
			let started = try Started(clean)
			instances.append(started)
			return started
		}

		/// Runs `clean` to its end: how it ended, an exit by its status (a crash is no failure the tests expect).
		func cleaned() async throws -> ChildEnd {
			try await clean().ended("the cleanup's end")
		}

		var copyThere: Bool { FileManager.default.fileExists(atPath: copy.path(percentEncoded: false)) }

		func done() {
			for instance in instances where instance.process.isRunning { instance.process.terminate() }
			try? FileManager.default.removeItem(at: folder)
		}
	}

	@Test func itQuitsTheRunsInstanceStopsThePiAndRemovesTheCopyTheRunMade() async throws {
		let fixture = try await Fixture()
		defer { fixture.done() }
		let instance = try fixture.start()
		try fixture.record("launch", "pid \(instance.process.processIdentifier)")
		#expect(try await fixture.cleaned() == .exited(0), "\(fixture.cleanComplained)")
		#expect(try await instance.ended("the instance's end") == .signalled(SIGTERM), "quit by the cleanup")
		#expect(!fixture.copyThere)
	}

	@Test func anInstanceOfAnotherDataDirectoryStays() async throws {
		// Astra, review round 1, recheck: every instance of the bundle was quit, a person's own too.
		let fixture = try await Fixture()
		defer { fixture.done() }
		let other = try fixture.start(on: fixture.folder.appending(path: "another pi", directoryHint: .isDirectory))
		#expect(try await fixture.cleaned() == .exited(0), "\(fixture.cleanComplained)")
		#expect(other.process.isRunning)
	}

	@Test func anInstanceWhoseLaunchWasUnderWayIsWaitedForAndQuit() async throws {
		// Astra, review rounds 1 and 2: an instance Launch Services was still opening when the run ended escaped the
		// cleanup, and so did one whose pid could not be written.
		let fixture = try await Fixture()
		defer { fixture.done() }
		try fixture.record("launch")
		let clean = try await fixture.clean()
		// The instance comes once the cleanup waits for it, as Launch Services' would; a cleanup that ended without
		// waiting fails at once.
		let waiting = "waiting for 1 launch(es) under way"
		let output = fixture.cleanOutput
		try await until("the cleanup waits for the launch") {
			(try? String(contentsOf: output, encoding: .utf8))?.contains(waiting) == true || !clean.process.isRunning
		}
		try #require(fixture.cleanSaid.contains(waiting), "the cleanup waited for the launch: \(fixture.cleanSaid)")
		let late = try fixture.start()
		#expect(try await clean.ended("the cleanup's end") == .exited(0), "\(fixture.cleanComplained)")
		#expect(try await late.ended("the late instance's end") == .signalled(SIGTERM), "quit by the cleanup")
	}

	@Test func aLaunchStillUnansweredAfterTheWaitFailsTheCleanupAndKeepsTheCopy() async throws {
		// Astra, review round 3: the wait's end counted as a clean end, and the copy went while a launch could still start
		// the app.
		let fixture = try await Fixture(stopAnswer: "not running")
		defer { fixture.done() }
		try fixture.record("launch")
		// It waits the cleanup's whole 30 s for the launch: there is no other wait to set (no test modes).
		#expect(try await fixture.cleaned() == .exited(1), "\(fixture.cleanComplained)")
		#expect(fixture.copyThere)
	}

	@Test func aLaunchLaunchServicesRefusedIsNotWaitedFor() async throws {
		let fixture = try await Fixture()
		defer { fixture.done() }
		try fixture.record("launch", "failed")
		#expect(try await fixture.cleaned() == .exited(0), "\(fixture.cleanComplained)")
		#expect(!fixture.cleanSaid.contains("waiting"), "no wait for an instance that never comes")
		#expect(!fixture.copyThere)
	}

	@Test func aRunThatCannotKeepItsRecordLaunchesNothing() async throws {
		// Astra, review round 2: a launch whose record failed was left running. The record comes first.
		let fixture = try await Fixture()
		defer { fixture.done() }
		// The state is a file: nothing can be written into it.
		let state = fixture.folder.appending(path: "a file")
		try Data().write(to: state)
		let outcome = try await ChildProcess.run(
			try await Self.compiled.value,
			["run", fixture.app.path(percentEncoded: false), fixture.data.path(percentEncoded: false),
			 state.path(percentEncoded: false)],
			deadline: .seconds(240))
		#expect(outcome.end == .exited(1))
		let said = String(decoding: outcome.errors, as: UTF8.self)
		#expect(said.contains("no record of the launches"), "it failed before any launch: \(said)")
	}

	@Test func aPiThatDidNotStopKeepsTheCopyAndFailsTheCleanup() async throws {
		let fixture = try await Fixture(stopAnswer: "p4: the server on x does not answer", stopStatus: 1)
		defer { fixture.done() }
		#expect(try await fixture.cleaned() == .exited(1), "\(fixture.cleanComplained)")
		#expect(fixture.copyThere, "the Pi may run from it")
	}

	@Test func aCopyTheRunDidNotMakeStays() async throws {
		let fixture = try await Fixture(madeCopy: false)
		defer { fixture.done() }
		#expect(try await fixture.cleaned() == .exited(0), "\(fixture.cleanComplained)")
		#expect(fixture.copyThere)
	}
}

/// A process started with its end to await: `Process.waitUntilExit` would hold one of the threads async work runs on,
/// and starve the timers of other tests running beside it.
final class Started: Sendable {
	let process: Process
	private let end = Latch<ChildEnd>()

	init(_ process: Process) throws {
		self.process = process
		let end = self.end
		// Its status is read here, once it ended: Foundation raises when it is read of a process that still runs.
		process.terminationHandler = { ended in
			end.set(
				ended.terminationReason == .exit
					? .exited(ended.terminationStatus) : .signalled(ended.terminationStatus))
		}
		try process.run()
	}

	/// How it ended, once it did: its exit status, or the signal that ended it.
	///
	/// Throws when the test was cancelled first (its time limit), recording what it waited for, as `until` does; the
	/// fixture then ends the process.
	func ended(_ what: Comment, sourceLocation: SourceLocation = #_sourceLocation) async throws -> ChildEnd {
		guard let end = await end.value(within: nil) else {
			Issue.record("still waiting: \(what)", sourceLocation: sourceLocation)
			throw CancellationError()
		}
		return end
	}
}
