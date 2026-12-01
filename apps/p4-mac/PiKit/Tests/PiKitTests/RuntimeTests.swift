// The copy of the payload the Pi runs from (Runtime.swift): it lands complete under the manifest's sha256 and answers
// Node's and p3's paths; a payload that differs from its manifest (a size, a file more or less, a link) leaves nothing
// under the key; a copy already there is used as it is; what a crashed copy left is cleared; copies at once make one
// folder; a missing or malformed manifest is refused.
import CryptoKit
import Foundation
import Testing
@testable import PiKit

@Suite struct RuntimeTests {
	/// A temporary folder with a payload (`payload/`) and a root for its copies (`copies/`), removed by `done`.
	private struct Fixture {
		let folder: URL
		var payload: URL { folder.appending(path: "payload", directoryHint: .isDirectory) }
		var root: URL { folder.appending(path: "copies", directoryHint: .isDirectory) }

		/// A payload holding `files` (path to content) and their manifest, as `scripts/sign-app.sh` writes it.
		init(_ files: [String: String] = Fixture.files) throws {
			folder = FileManager.default.temporaryDirectory.appending(path: "runtime-\(UUID().uuidString)")
			for (path, content) in files { try write(content, at: path) }
			let lines = files.keys.sorted().map { path in
				let data = Data(files[path]!.utf8)
				let hash = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
				return "\(hash) \(data.count) \(path)\n"
			}
			try write(lines.joined(), at: "MANIFEST")
		}

		/// The manifest's sha256: the key of the payload's copy.
		var key: String {
			get throws {
				let manifest = try Data(contentsOf: payload.appending(path: "MANIFEST"))
				return SHA256.hash(data: manifest).map { String(format: "%02x", $0) }.joined()
			}
		}

		func write(_ content: String, at path: String) throws {
			let url = payload.appending(path: path)
			try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
			try Data(content.utf8).write(to: url)
		}

		/// The names in the root, the lock aside.
		func copies() throws -> [String] {
			try FileManager.default.contentsOfDirectory(atPath: root.path(percentEncoded: false)).filter { $0 != ".lock" }
				.sorted()
		}

		func done() {
			try? FileManager.default.removeItem(at: folder)
		}

		static let files = [
			"node/bin/node": "a node",
			"p3/node_modules/@earendil-works/p3/dist/p3.js": "the command",
			"p3/node_modules/with space/a file.js": "spaced",
		]
	}

	@Test func theCopyLandsCompleteUnderTheManifestsKeyAndAnswersNodeAndP3() throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		let copy = try copyRuntime(from: fixture.payload, into: fixture.root)
		#expect(copy.key == (try fixture.key))
		#expect(copy.directory.lastPathComponent == copy.key)
		#expect(try fixture.copies() == [copy.key], "nothing but the copy, no staging folder")
		#expect(try String(contentsOf: copy.node, encoding: .utf8) == "a node")
		#expect(try String(contentsOf: copy.p3, encoding: .utf8) == "the command")
		let spaced = copy.directory.appending(path: "p3/node_modules/with space/a file.js")
		#expect(try String(contentsOf: spaced, encoding: .utf8) == "spaced")
	}

	@Test func aFileOfAnotherSizeLeavesNothingUnderTheKey() throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		try fixture.write("a longer node", at: "node/bin/node")
		#expect(throws: RuntimeCopyError.missing("node/bin/node")) {
			try copyRuntime(from: fixture.payload, into: fixture.root)
		}
		#expect(try fixture.copies() == [])
	}

	@Test func aFileTheManifestDoesNotListLeavesNothingUnderTheKey() throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		try fixture.write("more", at: "p3/extra.js")
		#expect(throws: RuntimeCopyError.unlisted("p3/extra.js")) {
			try copyRuntime(from: fixture.payload, into: fixture.root)
		}
		#expect(try fixture.copies() == [])
	}

	@Test func aLinkInPlaceOfAListedFileIsRefused() throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		// The link's own size is its target's length: 6, as the listed file's ("spaced").
		let path = "p3/node_modules/with space/a file.js"
		let file = fixture.payload.appending(path: path).path(percentEncoded: false)
		try FileManager.default.removeItem(atPath: file)
		try FileManager.default.createSymbolicLink(atPath: file, withDestinationPath: "/etc/x")
		#expect(throws: RuntimeCopyError.unlisted(path)) { try copyRuntime(from: fixture.payload, into: fixture.root) }
		#expect(try fixture.copies() == [])
	}

	@Test func aFileTheManifestListsButThePayloadLacksIsMissing() throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		try FileManager.default.removeItem(at: fixture.payload.appending(path: "p3/node_modules/with space/a file.js"))
		#expect(throws: RuntimeCopyError.missing("p3/node_modules/with space/a file.js")) {
			try copyRuntime(from: fixture.payload, into: fixture.root)
		}
		#expect(try fixture.copies() == [])
	}

	@Test func aCopyAlreadyThereIsUsedWithoutCopyingAgain() throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		let first = try copyRuntime(from: fixture.payload, into: fixture.root)
		// A file only the first copy has: a second copy would not hold it.
		try Data("kept".utf8).write(to: first.directory.appending(path: "kept"))
		let second = try copyRuntime(from: fixture.payload, into: fixture.root)
		#expect(second == first)
		#expect(FileManager.default.fileExists(atPath: first.directory.appending(path: "kept").path(percentEncoded: false)))
	}

	@Test func whatACrashedCopyLeftIsClearedByTheNextCopy() throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		let key = try fixture.key
		// A staging folder, and a folder under the key without the mark of a complete copy.
		for name in [".staging-left", key] {
			let folder = fixture.root.appending(path: name, directoryHint: .isDirectory)
			try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
			try Data("half".utf8).write(to: folder.appending(path: "half"))
		}
		let copy = try copyRuntime(from: fixture.payload, into: fixture.root)
		#expect(try fixture.copies() == [key])
		#expect(!FileManager.default.fileExists(atPath: copy.directory.appending(path: "half").path(percentEncoded: false)))
		#expect(try String(contentsOf: copy.node, encoding: .utf8) == "a node")
	}

	@Test func copiesAtOnceMakeOneFolder() throws {
		// Enough files that the copies overlap: without the lock one removes the other's staging folder, or renames
		// onto the folder the other just renamed into place.
		var files = Fixture.files
		for index in 0..<2_000 { files["p3/node_modules/many/\(index).js"] = "\(index)" }
		let fixture = try Fixture(files)
		defer { fixture.done() }
		let (payload, root) = (fixture.payload, fixture.root)
		let results = Results()
		DispatchQueue.concurrentPerform(iterations: 8) { _ in
			results.add(Result { try copyRuntime(from: payload, into: root) })
		}
		let copies = try results.all.map { try $0.get() }
		#expect(Set(copies.map(\.directory)).count == 1)
		#expect(try fixture.copies() == [try fixture.key])
	}

	/// The results of concurrent copies, collected under a lock.
	private final class Results: @unchecked Sendable {
		private let lock = NSLock()
		private var results: [Result<RuntimeCopy, any Error>] = []

		func add(_ result: Result<RuntimeCopy, any Error>) {
			lock.withLock { results.append(result) }
		}

		var all: [Result<RuntimeCopy, any Error>] { lock.withLock { results } }
	}

	@Test func aPayloadWithoutAManifestIsRefused() throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		let manifest = fixture.payload.appending(path: "MANIFEST")
		try FileManager.default.removeItem(at: manifest)
		#expect(throws: RuntimeCopyError.noManifest(manifest)) { try copyRuntime(from: fixture.payload, into: fixture.root) }
	}

	@Test func aMalformedManifestLineIsRefusedByItsNumber() throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		let manifest = try String(contentsOf: fixture.payload.appending(path: "MANIFEST"), encoding: .utf8)
		try fixture.write(manifest + "not a line\n", at: "MANIFEST")
		#expect(throws: RuntimeCopyError.badManifest(line: 4)) { try copyRuntime(from: fixture.payload, into: fixture.root) }
	}
}
