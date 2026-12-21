// The app's copies of its payload for the run (RuntimeCopies.swift), on a payload the test makes (StandInRuntime,
// Support/StandInRuntime.swift): a payload is copied once a run, its copy given to every later caller, also once the
// payload changed; a failed copy is not kept, the next caller copies again; the bundle's payload is its `runtime`
// folder with a manifest, a bundle without one has none.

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
}
