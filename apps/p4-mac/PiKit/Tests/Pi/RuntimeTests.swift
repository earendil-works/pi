// The copies of the payload the Pi runs from (Runtime.swift), made from a payload and a manifest the test writes into a
// temporary folder, as `scripts/sign-app.sh` writes them.

import CryptoKit
import Foundation
import Synchronization
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) final class RuntimeTests {
	/// A temporary folder with a payload (`payload/`) and a root for its copies (`copies/`), removed by `done`.
	fileprivate struct Fixture {
		let folder = FileManager.default.temporaryDirectory.appending(path: "runtime-\(UUID().uuidString)")
		var payload: URL { folder.appending(path: "payload", directoryHint: .isDirectory) }
		var root: URL { folder.appending(path: "copies", directoryHint: .isDirectory) }

		/// A payload holding `Fixture.files`, its Node executable, and their manifest.
		init() throws {
			try write(Self.files)
			try #require(chmod(payload.appending(path: "node/bin/node").path(percentEncoded: false), 0o755) == 0)
		}

		/// Writes `files` (path to content) into the payload, and their manifest.
		func write(_ files: [String: String]) throws {
			for (path, content) in files { try write(content, at: path) }
			try writeManifest(files)
		}

		/// The manifest of `files`, as `scripts/sign-app.sh` writes it.
		func writeManifest(_ files: [String: String]) throws {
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
			try FileManager.default.createDirectory(
				at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
			try Data(content.utf8).write(to: url)
		}

		/// Adds `line` to the manifest as it is.
		func appendToManifest(_ line: String) throws {
			let manifest = try String(contentsOf: payload.appending(path: "MANIFEST"), encoding: .utf8)
			try write(manifest + line, at: "MANIFEST")
		}

		/// The names in the root, the lock aside.
		func copies() throws -> [String] {
			try FileManager.default.contentsOfDirectory(atPath: root.path(percentEncoded: false)).filter {
				$0 != ".lock"
			}
			.sorted()
		}

		func copy() throws -> RuntimeCopy {
			let (payload, root) = (payload, root)
			return try bounded { try copyRuntime(from: payload, into: root) }
		}

		/// Removes the folder, also what a test left read-only or immutable in it (a copy, also one renamed to a
		/// staging name, a staging folder, a folder outside the root): every entry made removable first, so the removal
		/// does not depend on the code under test.
		func done() {
			let entries = FileManager.default.enumerator(at: folder, includingPropertiesForKeys: [.isDirectoryKey])
			while let entry = entries?.nextObject() as? URL {
				let path = entry.path(percentEncoded: false)
				lchflags(path, 0)
				// A folder, never a link's target: a link's own resource values say it is no folder.
				if (try? entry.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true { chmod(path, 0o755) }
			}
			try? FileManager.default.removeItem(at: folder)
		}

		static let files = [
			"build.json": #"{ "commit": "abc123", "committedAt": "2026-12-01T15:04:05Z", "node": "v26.13.1" }"#,
			"node/bin/node": "a node",
			"p4/node_modules/@earendil-works/p4/dist/p4.js": "the command",
			"p4/node_modules/with space/a file.js": "spaced",
			// A dependency's own file of that name is a payload file like any other: only the root's is the manifest.
			"p4/node_modules/some-dependency/MANIFEST": "not ours",
		]
	}

	private let fixture: Fixture

	init() throws {
		fixture = try Fixture()
	}

	deinit {
		fixture.done()
	}

	@Test func theCopyLandsUnderTheManifestsKeyAndAnswersItsBuildNodeAndP4() throws {
		let copy = try fixture.copy()
		#expect(copy.key == (try fixture.key))
		#expect(copy.directory.lastPathComponent == copy.key)
		#expect(try fixture.copies() == [copy.key], "nothing but the copy, no staging folder")
		#expect(copy.build.commit == "abc123")
		#expect(copy.build.committedAt == Date(timeIntervalSince1970: 1_796_137_445))
		#expect(copy.build.node == "v26.13.1")
		#expect(try String(contentsOf: copy.node, encoding: .utf8) == "a node")
		#expect(try String(contentsOf: copy.p4, encoding: .utf8) == "the command")
		let spaced = copy.directory.appending(path: "p4/node_modules/with space/a file.js")
		#expect(try String(contentsOf: spaced, encoding: .utf8) == "spaced")
	}

	/// A payload that differs from its manifest.
	enum Damage: CaseIterable {
		case fileOfAnotherSize, unlistedFile, linkInPlaceOfAFile, nodeNotExecutable, missingFile, folderInPlaceOfAFile

		/// Damages the payload of `fixture`; answers the error its copy throws.
		fileprivate func apply(to fixture: Fixture) throws -> RuntimeCopyError {
			let spaced = "p4/node_modules/with space/a file.js"
			let file = fixture.payload.appending(path: spaced)
			switch self {
			case .fileOfAnotherSize:
				try fixture.write("a longer node", at: "node/bin/node")
				return .differs("node/bin/node")
			case .unlistedFile:
				try fixture.write("more", at: "p4/extra.js")
				return .unlisted("p4/extra.js")
			case .linkInPlaceOfAFile:
				// The link's own size is its target's length: 6, as the listed file's ("spaced").
				try FileManager.default.removeItem(at: file)
				try FileManager.default.createSymbolicLink(
					atPath: file.path(percentEncoded: false), withDestinationPath: "/etc/x")
				return .unlisted(spaced)
			case .nodeNotExecutable:
				let node = fixture.payload.appending(path: "node/bin/node").path(percentEncoded: false)
				try #require(chmod(node, 0o644) == 0)
				return .notExecutable("node/bin/node")
			case .missingFile:
				try FileManager.default.removeItem(at: file)
				return .missing(spaced)
			case .folderInPlaceOfAFile:
				try FileManager.default.removeItem(at: file)
				try FileManager.default.createDirectory(at: file, withIntermediateDirectories: true)
				return .missing(spaced)
			}
		}
	}

	@Test(arguments: Damage.allCases)
	func `A payload that differs from its manifest leaves nothing under the key`(_ damage: Damage) throws {
		let error = try damage.apply(to: fixture)
		#expect(throws: error) { try fixture.copy() }
		#expect(try fixture.copies() == [])
	}

	@Test(arguments: [
		"not a line",
		"\(String(repeating: "0", count: 64)) 1 /etc/passwd",
		"\(String(repeating: "0", count: 64)) 1 p4/../../outside",
		"\(String(repeating: "0", count: 64)) 1 p4//double",
		"\(String(repeating: "0", count: 64)) 6 node/bin/node",
		"\(String(repeating: "g", count: 64)) 1 p4/nonhex",
	])
	func aManifestLineThatIsMalformedOrLeavesThePayloadIsRefusedByItsNumber(line: String) throws {
		try fixture.appendToManifest(line + "\n")
		#expect(throws: RuntimeCopyError.badManifest(line: 6)) { try fixture.copy() }
		#expect(try fixture.copies() == [])
	}

	@Test func aPayloadWithoutAManifestIsRefused() throws {
		let manifest = fixture.payload.appending(path: "MANIFEST")
		try FileManager.default.removeItem(at: manifest)
		#expect(throws: RuntimeCopyError.noManifest(manifest)) { try fixture.copy() }
	}

	@Test func aPayloadWithoutItsBuildIsRefusedAndLeavesNothingUnderTheKey() throws {
		var files = Fixture.files
		files["build.json"] = "{}"
		try fixture.write(files)
		#expect(throws: RuntimeCopyError.noBuild) { try fixture.copy() }
		#expect(try fixture.copies() == [])
	}

	@Test(arguments: ["build.json", "node/bin/node", "p4/node_modules/@earendil-works/p4/dist/p4.js"])
	func aManifestWithoutTheBuildNodeOrP4IsRefused(path: String) throws {
		var files = Fixture.files
		files[path] = nil
		try fixture.writeManifest(files)
		#expect(throws: RuntimeCopyError.incompleteManifest(path)) { try fixture.copy() }
		#expect(try fixture.copies() == [])
	}

	@Test func aCopyAlreadyThereIsUsedWithoutCopyingAgain() throws {
		let first = try fixture.copy()
		// A file only the first copy has: a second copy would not hold it.
		try Data("kept".utf8).write(to: first.directory.appending(path: "kept"))
		let second = try fixture.copy()
		#expect(second == first)
		#expect(
			FileManager.default.fileExists(atPath: first.directory.appending(path: "kept").path(percentEncoded: false)))
	}

	@Test func aNewPayloadsCopyLeavesTheOtherCopiesAlone() throws {
		let old = try fixture.copy()
		var files = Fixture.files
		files["node/bin/node"] = "a newer node"
		try fixture.write(files)
		let new = try fixture.copy()
		#expect(new.key != old.key)
		#expect(try fixture.copies() == [new.key, old.key].sorted())
		#expect(try String(contentsOf: old.node, encoding: .utf8) == "a node")
		#expect(try String(contentsOf: new.node, encoding: .utf8) == "a newer node")
	}

	@Test func aRemovedCopyIsGoneAndItsKeyIsCopiedAnew() throws {
		let first = try fixture.copy()
		try Data("kept".utf8).write(to: first.directory.appending(path: "kept"))
		let root = fixture.root
		try bounded { try removeRuntimeCopy(first.key, from: root) }
		#expect(try fixture.copies() == [])
		let again = try fixture.copy()
		#expect(again == first)
		#expect(
			!FileManager.default.fileExists(atPath: again.directory.appending(path: "kept").path(percentEncoded: false))
		)
	}

	@Test(arguments: ["../outside", "Current", String(repeating: "A", count: 64)])
	func aKeyThatIsNoKeyIsNotRemoved(key: String) throws {
		let outside = fixture.root.deletingLastPathComponent().appending(path: "outside", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: outside, withIntermediateDirectories: true)
		_ = try fixture.copy()
		let root = fixture.root
		#expect(throws: RuntimeCopyError.notAKey(key)) {
			try bounded { try removeRuntimeCopy(key, from: root) }
		}
		#expect(FileManager.default.fileExists(atPath: outside.path(percentEncoded: false)))
		let none = fixture.folder.appending(path: "no-root", directoryHint: .isDirectory)
		#expect(throws: RuntimeCopyError.notAKey(key), "also without a root") {
			try bounded { try removeRuntimeCopy(key, from: none) }
		}
	}

	@Test func aCopyWithAReadOnlyFolderIsRemoved() throws {
		let copy = try fixture.copy()
		try #require(chmod(copy.directory.appending(path: "node/bin").path(percentEncoded: false), 0o555) == 0)
		let root = fixture.root
		try bounded { try removeRuntimeCopy(copy.key, from: root) }
		#expect(try fixture.copies() == [])
	}

	@Test func aPayloadReplacedWhileItIsCopiedLeavesNothingUnderTheKeyItWasReadAs() throws {
		// The manifest as the copy read it before waiting for the lock; the app replaced meanwhile (an update).
		let read = try Data(contentsOf: fixture.payload.appending(path: "MANIFEST"))
		var files = Fixture.files
		files["build.json"] = #"{ "commit": "def456", "committedAt": "2026-12-02T15:04:05Z", "node": "v26.13.1" }"#
		try fixture.write(files)
		let (payload, root) = (fixture.payload, fixture.root)
		#expect(throws: RuntimeCopyError.changed) {
			try bounded { try copyRuntime(manifest: read, from: payload, into: root) }
		}
		#expect(try fixture.copies() == [])
		#expect(try fixture.copy().build.commit == "def456", "the next copy is the payload as it is then")
	}

	@Test func whatACrashLeftInAStagingFolderIsClearedByTheNextCopy() throws {
		// A copy that stopped half done, and a removal that stopped half done.
		for name in [".staging-copy", ".staging-removal"] {
			let folder = fixture.root.appending(path: name, directoryHint: .isDirectory)
			try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
			try Data("half".utf8).write(to: folder.appending(path: "half"))
		}
		let copy = try fixture.copy()
		#expect(try fixture.copies() == [copy.key])
	}

	@Test func aReadOnlyStagingFolderNeverStopsACopy() throws {
		let copy = try fixture.copy()
		let inner = fixture.root.appending(path: ".staging-left/inner", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: inner, withIntermediateDirectories: true)
		try Data("half".utf8).write(to: inner.appending(path: "half"))
		try #require(chmod(inner.path(percentEncoded: false), 0o555) == 0)
		try #require(chmod(inner.deletingLastPathComponent().path(percentEncoded: false), 0o555) == 0)
		#expect(try fixture.copy() == copy)
		#expect(try fixture.copies() == [copy.key])
	}

	@Test func clearingAStagingFolderChangesNoModeOutsideIt() throws {
		// Outside: a read-only folder and a read-only file. In a staging folder made read-only: a link to the folder
		// and a hard link to the file.
		let outside = fixture.folder.appending(path: "outside", directoryHint: .isDirectory)
		let file = outside.appending(path: "file")
		try FileManager.default.createDirectory(at: outside, withIntermediateDirectories: true)
		try Data("mine".utf8).write(to: file)
		let staging = fixture.root.appending(path: ".staging-left", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: staging, withIntermediateDirectories: true)
		try FileManager.default.createSymbolicLink(at: staging.appending(path: "folder"), withDestinationURL: outside)
		try FileManager.default.linkItem(at: file, to: staging.appending(path: "file"))
		try #require(chmod(file.path(percentEncoded: false), 0o444) == 0)
		try #require(chmod(outside.path(percentEncoded: false), 0o555) == 0)
		try #require(chmod(staging.path(percentEncoded: false), 0o555) == 0)
		_ = try fixture.copy()
		var status = stat()
		#expect(stat(outside.path(percentEncoded: false), &status) == 0 && status.st_mode & 0o777 == 0o555)
		#expect(stat(file.path(percentEncoded: false), &status) == 0 && status.st_mode & 0o777 == 0o444)
	}

	@Test func aStagingNameThatIsALinkChangesNoModeOutside() throws {
		// A staging name that is a link to a read-only folder outside, made immutable so its removal fails and the
		// cleanup takes its second way.
		let outside = fixture.folder.appending(path: "outside", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: outside, withIntermediateDirectories: true)
		try #require(chmod(outside.path(percentEncoded: false), 0o555) == 0)
		try FileManager.default.createDirectory(at: fixture.root, withIntermediateDirectories: true)
		let link = fixture.root.appending(path: ".staging-link").path(percentEncoded: false)
		try FileManager.default.createSymbolicLink(
			atPath: link, withDestinationPath: outside.path(percentEncoded: false))
		try #require(lchflags(link, UInt32(UF_IMMUTABLE)) == 0)
		_ = try fixture.copy()
		var status = stat()
		#expect(stat(outside.path(percentEncoded: false), &status) == 0 && status.st_mode & 0o777 == 0o555)
	}

	@Test func copiesAtOnceMakeOneFolder() throws {
		// Enough files that the copies overlap: without the lock one removes the other's staging folder, or renames
		// onto the folder the other just renamed into place.
		var files = Fixture.files
		for index in 0..<2_000 { files["p4/node_modules/many/\(index).js"] = "\(index)" }
		try fixture.write(files)
		let (payload, root) = (fixture.payload, fixture.root)
		let results = Recorded<Result<RuntimeCopy, any Error>>()
		let copying = DispatchGroup()
		for _ in 0..<8 {
			DispatchQueue.global().async(group: copying) {
				results.add(Result { try copyRuntime(from: payload, into: root) })
			}
		}
		// Bounded (README, "How the tests are written"): a lock left held fails here; copies still blocked on it are
		// left behind once the test failed.
		try #require(copying.wait(timeout: .now() + 30) == .success, "the copies ended")
		let copies = try results.all.map { try $0.get() }
		#expect(Set(copies.map(\.directory)).count == 1)
		#expect(try fixture.copies() == [try fixture.key])
	}

	@Test func theCopysExecutablesCarryNoQuarantineThePayloadHas() throws {
		let node = fixture.payload.appending(path: "node/bin/node").path(percentEncoded: false)
		try #require(quarantine(node))
		let copy = try fixture.copy()
		#expect(!isQuarantined(copy.node.path(percentEncoded: false)))
		#expect(isQuarantined(node), "the payload keeps it")
	}

	@Test func theRootIsKeptOutOfTimeMachine() throws {
		_ = try fixture.copy()
		#expect(try fixture.root.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true)
	}
}

// The disk image's test apart, as its limit would hold the other cases' (the shortest limit wins), which take seconds.
// Its worst case: three `hdiutil` steps of 240 s each (DiskImage.swift) and two copies of 30 s each (`bounded`), 13
// minutes; with two minutes of margin, 15.
@Suite(.timeLimit(.minutes(15))) struct RuntimeDiskImageTests {
	@Test func aCopyAcrossVolumesIsCheckedByEveryHash() async throws {
		let fixture = try RuntimeTests.Fixture()
		// A payload on a volume of its own (a disk image), the copies on the temporary folder's: no clone, a copy file
		// by file. A file changed after the manifest, at the same size, is found by its hash.
		let volume = DiskImage(in: fixture.folder)
		defer { await volume.detach(then: fixture.done) }
		try await volume.attach()
		let payload = volume.mount.appending(path: "payload", directoryHint: .isDirectory)
		try FileManager.default.copyItem(at: fixture.payload, to: payload)
		try Data("b node".utf8).write(to: payload.appending(path: "node/bin/node"))
		#expect(throws: RuntimeCopyError.differs("node/bin/node")) {
			try bounded { try copyRuntime(from: payload, into: fixture.root) }
		}
		#expect(try fixture.copies() == [])
		try Data("a node".utf8).write(to: payload.appending(path: "node/bin/node"))
		let copy = try bounded { try copyRuntime(from: payload, into: fixture.root) }
		#expect(try String(contentsOf: copy.node, encoding: .utf8) == "a node")
	}
}

/// Runs `work` (a copy, a removal) on a thread of its own and returns what it gave, failing the test unless it ended
/// within 30 s: a runtime lock left held (`flock`) would block the test's own thread, which the suite's time limit
/// cannot end (README, "How the tests are written").
///
/// A call still blocked is left behind once the test failed.
private func bounded<T: Sendable>(
	sourceLocation: SourceLocation = #_sourceLocation, _ work: @escaping @Sendable () throws -> T
) throws -> T {
	let outcome = Recorded<Result<T, any Error>>()
	let ended = DispatchSemaphore(value: 0)
	// A thread of its own, not a dispatch queue's: with the suite's tests all waiting here, a queue's workers do not
	// grow to run each call (measured: every test timed out).
	Thread.detachNewThread {
		outcome.add(Result { try work() })
		ended.signal()
	}
	try #require(ended.wait(timeout: .now() + 30) == .success, "it ended within 30 s", sourceLocation: sourceLocation)
	return try #require(outcome.all.first, sourceLocation: sourceLocation).get()
}

/// What threads recorded, in order.
private final class Recorded<Element: Sendable>: Sendable {
	private let elements = Mutex<[Element]>([])

	func add(_ element: Element) {
		elements.withLock { $0.append(element) }
	}

	var all: [Element] { elements.withLock { $0 } }
}
