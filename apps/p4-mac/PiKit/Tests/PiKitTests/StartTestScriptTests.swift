// The end-to-end start test's cleanup (scripts/start-test.swift's `clean`, which start-test.sh runs on every way out,
// also after an interrupt or a kill of the run: Astra, review round 1), with stand-ins: no screen, no app, nothing of
// the developer's runtime. It quits the instance the run launched; it removes the runtime's copy the run made only once
// the Pi on the data directory stopped, and keeps it, failing, when the Pi did not stop; a copy the run did not make
// stays.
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

	/// A stand-in app (its executable a copy of `sleep`) running as a launched instance, a stand-in runtime copy whose
	/// Node answers `stop` with `stopAnswer` and its status, and a state folder, in a temporary folder.
	private struct Fixture {
		let folder = FileManager.default.temporaryDirectory.appending(path: "start-test-clean-\(UUID().uuidString)")
			.resolvingSymlinksInPath()
		var app: URL { folder.appending(path: "Pi.app", directoryHint: .isDirectory) }
		var state: URL { folder.appending(path: "state", directoryHint: .isDirectory) }
		var copy: URL { folder.appending(path: "Runtime/\(String(repeating: "c", count: 64))", directoryHint: .isDirectory) }
		/// The stand-in instance the run launched.
		let instance = Process()

		init(stopAnswer: String, stopStatus: Int32, madeCopy: Bool) throws {
			let executable = app.appending(path: "Contents/MacOS/Pi")
			try FileManager.default.createDirectory(at: executable.deletingLastPathComponent(), withIntermediateDirectories: true)
			try FileManager.default.copyItem(at: URL(filePath: "/bin/sleep"), to: executable)
			// The app's payload's manifest names a copy no one has: the computed copy is never this test's.
			let runtime = app.appending(path: "Contents/Resources/runtime")
			try FileManager.default.createDirectory(at: runtime, withIntermediateDirectories: true)
			try Data(UUID().uuidString.utf8).write(to: runtime.appending(path: "MANIFEST"))
			let node = copy.appending(path: "node/bin/node")
			try FileManager.default.createDirectory(at: node.deletingLastPathComponent(), withIntermediateDirectories: true)
			try Data("#!/bin/sh\necho '\(stopAnswer)'\nexit \(stopStatus)\n".utf8).write(to: node)
			#expect(chmod(node.path(percentEncoded: false), 0o755) == 0)
			try FileManager.default.createDirectory(at: state, withIntermediateDirectories: true)
			instance.executableURL = executable
			instance.arguments = ["60"]
			try instance.run()
			try Data("\(instance.processIdentifier)\n".utf8).write(to: state.appending(path: "launched"))
			if madeCopy { try Data(copy.path(percentEncoded: false).utf8).write(to: state.appending(path: "made-copy")) }
		}

		/// Runs `clean`: whether it succeeded.
		func clean() throws -> Bool {
			let clean = Process()
			clean.executableURL = try StartTestScriptTests.compiled.get()
			clean.arguments = [
				"clean", app.path(percentEncoded: false), folder.appending(path: "pi").path(percentEncoded: false),
				state.path(percentEncoded: false),
			]
			clean.standardError = FileHandle.nullDevice
			try clean.run()
			clean.waitUntilExit()
			return clean.terminationStatus == 0
		}

		var copyThere: Bool { FileManager.default.fileExists(atPath: copy.path(percentEncoded: false)) }

		func done() {
			if instance.isRunning { instance.terminate() }
			try? FileManager.default.removeItem(at: folder)
		}
	}

	@Test func itQuitsTheLaunchedInstanceStopsThePiAndRemovesTheCopyTheRunMade() throws {
		let fixture = try Fixture(stopAnswer: "stopped", stopStatus: 0, madeCopy: true)
		defer { fixture.done() }
		#expect(try fixture.clean())
		fixture.instance.waitUntilExit()
		#expect(fixture.instance.terminationReason == .uncaughtSignal, "quit by the cleanup")
		#expect(!fixture.copyThere)
	}

	@Test func aPiThatDidNotStopKeepsTheCopyAndFailsTheCleanup() throws {
		let fixture = try Fixture(stopAnswer: "p4: the server on x does not answer", stopStatus: 1, madeCopy: true)
		defer { fixture.done() }
		#expect(try !fixture.clean())
		#expect(fixture.copyThere, "the Pi may run from it")
	}

	@Test func aCopyTheRunDidNotMakeStays() throws {
		let fixture = try Fixture(stopAnswer: "stopped", stopStatus: 0, madeCopy: false)
		defer { fixture.done() }
		#expect(try fixture.clean())
		#expect(fixture.copyThere)
	}
}
