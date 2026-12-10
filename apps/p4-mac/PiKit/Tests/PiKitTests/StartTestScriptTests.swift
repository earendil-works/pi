// The end-to-end start test's cleanup (scripts/start-test.swift's `clean`, which start-test.sh runs on every way out,
// also after an interrupt or a kill of the run: Astra, review round 1), with stand-ins: no screen, no Launch Services,
// nothing of the developer's runtime. It quits this run's instances (those with its data directory), no other instance
// of the app, and waits for an instance whose launch was under way, not for one Launch Services refused; a launch
// still unanswered after the wait fails it and keeps the copy (it may yet start the app); it removes the runtime's
// copy the run made only once the Pi on the data directory stopped, and keeps it, failing, when the Pi did not stop; a
// copy the run did not make stays. A run that cannot keep its record of the launches launches nothing.
import CryptoKit
import Darwin
import Foundation
import Testing

@Suite(.serialized, .timeLimit(.minutes(5))) struct StartTestScriptTests {
	/// The checkout's app folder, from this file's place in it.
	private static let appFolder = URL(filePath: #filePath).deletingLastPathComponent()
		.appending(path: "../../..", directoryHint: .isDirectory).standardized

	/// start-test.swift compiled once for the suite, in a folder of its own.
	private static let compiled: Result<URL, any Error> = Result {
		let folder = FileManager.default.temporaryDirectory.appending(path: "start-test-\(UUID().uuidString)")
		try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
		let binary = folder.appending(path: "start-test")
		let swiftc = Process()
		swiftc.executableURL = URL(filePath: "/usr/bin/xcrun")
		swiftc.arguments = [
			"swiftc", appFolder.appending(path: "scripts/start-test.swift").path(percentEncoded: false),
			appFolder.appending(path: "PiKit/Sources/PiKit/Runtime.swift").path(percentEncoded: false), "-o",
			binary.path(percentEncoded: false),
		]
		try swiftc.run()
		swiftc.waitUntilExit()
		guard swiftc.terminationStatus == 0 else { throw CocoaError(.executableLoad) }
		return binary
	}

	/// Compiles a program that sleeps a minute, whatever its arguments, to `executable`.
	static func sleeper(at executable: URL) throws {
		let source = executable.deletingLastPathComponent().appending(path: "sleeper.c")
		try Data("#include <unistd.h>\nint main(void) { sleep(60); return 0; }\n".utf8).write(to: source)
		let clang = Process()
		clang.executableURL = URL(filePath: "/usr/bin/xcrun")
		clang.arguments = ["clang", source.path(percentEncoded: false), "-o", executable.path(percentEncoded: false)]
		try clang.run()
		clang.waitUntilExit()
		try FileManager.default.removeItem(at: source)
		guard clang.terminationStatus == 0 else { throw CocoaError(.executableLoad) }
	}

	/// A stand-in app (its executable a program that sleeps), a stand-in runtime copy whose Node answers `stop` with
	/// `stopAnswer` and its status, and a state folder, in a temporary folder; `instances` started by `start`.
	private final class Fixture {
		let folder = FileManager.default.temporaryDirectory.appending(path: "start-test-clean-\(UUID().uuidString)")
			.resolvingSymlinksInPath()
		var app: URL { folder.appending(path: "Pi.app", directoryHint: .isDirectory) }
		var data: URL { folder.appending(path: "pi", directoryHint: .isDirectory) }
		var state: URL { folder.appending(path: "state", directoryHint: .isDirectory) }
		var copy: URL { folder.appending(path: "Runtime/\(String(repeating: "c", count: 64))", directoryHint: .isDirectory) }
		private(set) var instances: [Process] = []

		init(stopAnswer: String = "stopped", stopStatus: Int32 = 0, madeCopy: Bool = true) throws {
			let executable = app.appending(path: "Contents/MacOS/Pi")
			try FileManager.default.createDirectory(
				at: executable.deletingLastPathComponent(), withIntermediateDirectories: true)
			// A program of its own: a copy of a system one is killed at its start (its signature is a platform one's).
			try StartTestScriptTests.sleeper(at: executable)
			// The app's payload's manifest names a copy no one has: the computed copy is never this test's.
			let runtime = app.appending(path: "Contents/Resources/runtime")
			try FileManager.default.createDirectory(at: runtime, withIntermediateDirectories: true)
			try Data(UUID().uuidString.utf8).write(to: runtime.appending(path: "MANIFEST"))
			let node = copy.appending(path: "node/bin/node")
			try FileManager.default.createDirectory(at: node.deletingLastPathComponent(), withIntermediateDirectories: true)
			try Data("#!/bin/sh\necho '\(stopAnswer)'\nexit \(stopStatus)\n".utf8).write(to: node)
			#expect(chmod(node.path(percentEncoded: false), 0o755) == 0)
			try FileManager.default.createDirectory(at: state, withIntermediateDirectories: true)
			FileManager.default.createFile(atPath: state.appending(path: "launches").path(percentEncoded: false), contents: nil)
			if madeCopy { try Data(copy.path(percentEncoded: false).utf8).write(to: state.appending(path: "made-copy")) }
		}

		/// Starts an instance of the stand-in app on the data directory `on` (the run's by default), as Launch Services
		/// would, with the arguments the run gives.
		@discardableResult func start(on directory: URL? = nil) throws -> Process {
			let instance = Process()
			instance.executableURL = app.appending(path: "Contents/MacOS/Pi")
			instance.arguments = [
				"-PiDataDirectory", (directory ?? data).path(percentEncoded: false), "-ApplePersistenceIgnoreState", "YES",
			]
			try instance.run()
			instances.append(instance)
			return instance
		}

		/// Writes `lines` into the state's record of the launches, as the run does.
		func record(_ lines: String...) throws {
			try Data(lines.map { "\($0)\n" }.joined().utf8).write(to: state.appending(path: "launches"))
		}

		/// Starts `clean`, its standard output to `output` if given.
		func clean(output: Pipe? = nil) throws -> Process {
			let clean = Process()
			if let output { clean.standardOutput = output }
			clean.executableURL = try StartTestScriptTests.compiled.get()
			clean.arguments = [
				"clean", app.path(percentEncoded: false), data.path(percentEncoded: false), state.path(percentEncoded: false),
			]
			clean.standardError = FileHandle.nullDevice
			try clean.run()
			return clean
		}

		/// Runs `clean` to its end: whether it succeeded.
		func cleaned() throws -> Bool {
			let clean = try clean()
			clean.waitUntilExit()
			return clean.terminationStatus == 0
		}

		var copyThere: Bool { FileManager.default.fileExists(atPath: copy.path(percentEncoded: false)) }

		func done() {
			for instance in instances where instance.isRunning { instance.terminate() }
			try? FileManager.default.removeItem(at: folder)
		}
	}

	@Test func itQuitsTheRunsInstanceStopsThePiAndRemovesTheCopyTheRunMade() throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		let instance = try fixture.start()
		try fixture.record("launch", "pid \(instance.processIdentifier)")
		#expect(try fixture.cleaned())
		instance.waitUntilExit()
		#expect(instance.terminationReason == .uncaughtSignal, "quit by the cleanup")
		#expect(!fixture.copyThere)
	}

	@Test func anInstanceOfAnotherDataDirectoryStays() throws {
		// Astra, review round 1, recheck: every instance of the bundle was quit, a person's own too.
		let fixture = try Fixture()
		defer { fixture.done() }
		let other = try fixture.start(on: fixture.folder.appending(path: "another pi", directoryHint: .isDirectory))
		#expect(try fixture.cleaned())
		#expect(other.isRunning)
	}

	@Test func anInstanceWhoseLaunchWasUnderWayIsWaitedForAndQuit() throws {
		// Astra, review rounds 1 and 2: an instance Launch Services was still opening when the run ended escaped the
		// cleanup, and so did one whose pid could not be written.
		let fixture = try Fixture()
		defer { fixture.done() }
		try fixture.record("launch")
		let output = Pipe()
		let clean = try fixture.clean(output: output)
		// The instance comes once the cleanup waits for it, as Launch Services' would.
		let said = output.fileHandleForReading.availableData
		#expect(String(decoding: said, as: UTF8.self).contains("waiting for 1 launch(es) under way"))
		let late = try fixture.start()
		clean.waitUntilExit()
		#expect(clean.terminationStatus == 0)
		late.waitUntilExit()
		#expect(late.terminationReason == .uncaughtSignal, "quit by the cleanup")
	}

	@Test func aLaunchStillUnansweredAfterTheWaitFailsTheCleanupAndKeepsTheCopy() throws {
		// Astra, review round 3: the wait's end counted as a clean end, and the copy went while a launch could still start
		// the app.
		let fixture = try Fixture(stopAnswer: "not running")
		defer { fixture.done() }
		try fixture.record("launch")
		// It waits the cleanup's whole 30 s for the launch: there is no other wait to set (no test modes).
		#expect(try !fixture.cleaned())
		#expect(fixture.copyThere)
	}

	@Test func aLaunchLaunchServicesRefusedIsNotWaitedFor() throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		try fixture.record("launch", "failed")
		let started = Date()
		#expect(try fixture.cleaned())
		#expect(Date().timeIntervalSince(started) < 20, "no wait for an instance that never comes")
		#expect(!fixture.copyThere)
	}

	@Test func aRunThatCannotKeepItsRecordLaunchesNothing() throws {
		// Astra, review round 2: a launch whose record failed was left running. The record comes first.
		let fixture = try Fixture()
		defer { fixture.done() }
		// The state is a file: nothing can be written into it.
		let state = fixture.folder.appending(path: "a file")
		try Data().write(to: state)
		let run = Process()
		run.executableURL = try Self.compiled.get()
		run.arguments = [
			"run", fixture.app.path(percentEncoded: false), fixture.data.path(percentEncoded: false),
			state.path(percentEncoded: false),
		]
		let errors = Pipe()
		run.standardError = errors
		try run.run()
		run.waitUntilExit()
		#expect(run.terminationStatus == 1)
		let said = String(decoding: errors.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
		#expect(said.contains("no record of the launches"), "it failed before any launch: \(said)")
	}

	@Test func aPiThatDidNotStopKeepsTheCopyAndFailsTheCleanup() throws {
		let fixture = try Fixture(stopAnswer: "p4: the server on x does not answer", stopStatus: 1)
		defer { fixture.done() }
		#expect(try !fixture.cleaned())
		#expect(fixture.copyThere, "the Pi may run from it")
	}

	@Test func aCopyTheRunDidNotMakeStays() throws {
		let fixture = try Fixture(madeCopy: false)
		defer { fixture.done() }
		#expect(try fixture.cleaned())
		#expect(fixture.copyThere)
	}
}
