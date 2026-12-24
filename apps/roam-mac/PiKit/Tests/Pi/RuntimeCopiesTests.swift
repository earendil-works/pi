// The app's copies of its payload for the run (RuntimeCopies.swift), on a payload the test makes (StandInRuntime,
// Support/StandInRuntime.swift): a payload is copied once a run, its copy given to every later caller, also once the
// payload changed; a failed copy is not kept, the next caller copies again; the bundle's payload is its `runtime`
// folder with a manifest, a bundle without one has none. A process is older only when it runs the Node of one of these
// copies whose build was made before the payload's, by the program the system names for its pid.

import Darwin
import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor struct RuntimeCopiesTests {
	/// The build.json of another build than the fixture's.
	private static let otherBuild =
		#"{ "commit": "def456", "committedAt": "2026-12-02T15:04:05Z", "node": "v26.13.1" }"#

	@Test func aPayloadIsCopiedOnceARunAndItsCopyGivenToEveryLaterCaller() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let copies = RuntimeCopies(root: fixture.root)
		let first = try await copies.copy(of: fixture.payload)
		// Another build in its place: a second copy would be made under another key.
		try fixture.rewrite("build.json", Self.otherBuild)
		let later = try await copies.copy(of: fixture.payload)
		#expect(later == first)
		#expect(fixture.copies == [first.key])
	}

	@Test func aFailedCopyIsNotKeptTheNextCallerCopiesAgain() async throws {
		let fixture = try StandInRuntime(differing: true)
		defer { fixture.done() }
		let copies = RuntimeCopies(root: fixture.root)
		await #expect(throws: RuntimeCopyError.self) { try await copies.copy(of: fixture.payload) }
		try fixture.rewrite("build.json", Self.otherBuild)
		let copy = try await copies.copy(of: fixture.payload)
		#expect(copy.build.commit == "def456")
		#expect(fixture.copies == [copy.key])
	}

	@Test func theBundlesPayloadIsItsRuntimeFolderWithAManifest() throws {
		let folder = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: folder) }
		let bundle = folder.appending(path: "Pi Roam.app", directoryHint: .isDirectory)
		let runtime = bundle.appending(path: "Contents/Resources/runtime", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: runtime, withIntermediateDirectories: true)
		let app = try #require(Bundle(url: bundle))
		#expect(RuntimeCopies.payload(in: app) == nil, "no manifest, no payload")
		try Data().write(to: runtime.appending(path: "MANIFEST"))
		let payload = try #require(RuntimeCopies.payload(in: app))
		#expect(payload.resolvingSymlinksInPath().path == runtime.resolvingSymlinksInPath().path)
	}

	/// The fixture's payload was built at 2026-12-01T15:04:05Z.
	@Test(arguments: [
		("2026-12-01T15:04:04Z", true), ("2026-12-01T15:04:05Z", false), ("2026-12-02T00:00:00Z", false),
	])
	func aProcessIsOlderWhenItsCopysBuildWasMadeBeforeThePayloads(_ committedAt: String, _ older: Bool) async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let server = try OlderServer(fixture, committedAt: committedAt)
		defer { server.socket.close() }
		#expect(await fixture.stoodInCopies().runsOlder(4242, than: fixture.payload) == older)
	}

	@Test func aProcessThatRunsNoCopyOfTheAppsIsNeverOlder() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let server = try OlderServer(fixture, committedAt: "2026-11-30T00:00:00Z")
		defer { server.socket.close() }
		// The command-line install's Node, a file beside the copy's Node, and a process that is gone.
		let node = fixture.root.appending(path: "older-4242/node/bin/node")
		for program in [URL(filePath: "/opt/pi/older-4242/node/bin/node"), node.appending(path: "deeper"), nil] {
			let copies = RuntimeCopies(root: fixture.root) { _ in program }
			#expect(await !copies.runsOlder(4242, than: fixture.payload), "\(String(describing: program))")
		}
	}

	@Test func theSystemNamesTheProgramOfAProcess() throws {
		let program = try #require(systemProgram(of: getpid()))
		let own = try #require(Bundle.main.executableURL)
		#expect(program.resolvingSymlinksInPath().path == own.resolvingSymlinksInPath().path)
		#expect(systemProgram(of: 0x7fff_fff0) == nil, "no such process")
	}
}
