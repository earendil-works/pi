// scripts/app-zip.sh: an app holding Sparkle packs and unpacks with its links, files and modes; unpacking refuses a zip
// with another hash, and one with a name outside Pi.app/ (`..`, absolute, another folder), before anything is written.

import CryptoKit
import Foundation
import Sparkle
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) struct AppZipTests {
	@Test func `an app with Sparkle unpacks as it was packed`() async throws {
		try await withScratch { scratch in
			// Sparkle's framework as this test process loaded it: its links are what the zip must carry.
			let app = scratch.appending(path: "app/Pi.app", directoryHint: .isDirectory)
			let frameworks = app.appending(path: "Contents/Frameworks", directoryHint: .isDirectory)
			try FileManager.default.createDirectory(at: frameworks, withIntermediateDirectories: true)
			try FileManager.default.copyItem(
				at: Bundle(for: SPUUpdater.self).bundleURL, to: frameworks.appending(path: "Sparkle.framework"))
			let (zip, sha256) = try await pack(app, into: scratch)
			let folder = scratch.appending(path: "out").path(percentEncoded: false)
			let unpack = try await Self.appZip(["unpack", zip.path(percentEncoded: false), sha256, folder])
			try #require(unpack.end == .exited(0), "\(unpack.lastErrorLine ?? "")")
			#expect(try tree(of: scratch.appending(path: "out/Pi.app")) == tree(of: app))
			#expect(try FileManager.default.contentsOfDirectory(atPath: folder) == ["Pi.app"])
		}
	}

	/// What a zip is refused for.
	enum Refused: CaseIterable {
		case anotherHash
		case parentFolder
		case absolute
		case anotherFolder

		/// The name of an entry the zip holds, if that is why.
		var name: String? {
			switch self {
			case .anotherHash: nil
			case .parentFolder: "Pi.app/../evil"
			case .absolute: "/tmp/evil"
			case .anotherFolder: "Other.app/evil"
			}
		}

		/// What the refusal says.
		var says: String { name.map { "entries outside Pi.app/: \($0)" } ?? "is not the zip with sha256" }
	}

	@Test(arguments: Refused.allCases)
	func `a zip with another hash or a name outside Pi.app is refused before anything is written`(
		_ refused: Refused
	) async throws {
		try await withScratch { scratch in
			// A file whose name is as long as the one to give: the zip's bytes of the one are replaced by the other's
			// (no zip tool writes such a name), in the entry's header and in the zip's directory.
			let name = refused.name ?? "Pi.app/build.txt"
			let placeholder = "Pi.app/" + String(repeating: "x", count: name.count - "Pi.app/".count)
			let app = scratch.appending(path: "app/Pi.app", directoryHint: .isDirectory)
			let file = scratch.appending(path: "app/\(placeholder)")
			try FileManager.default.createDirectory(at: app, withIntermediateDirectories: true)
			try Data("build".utf8).write(to: file)
			let zip = try await pack(app, into: scratch).zip
			let sha256: String
			if refused.name != nil {
				let renamed = try Data(contentsOf: zip).replacing(Data(placeholder.utf8), with: Data(name.utf8))
				try renamed.write(to: zip)
				sha256 = SHA256.hash(data: renamed).map { String(format: "%02x", $0) }.joined()
			} else {
				sha256 = String(repeating: "0", count: 64)
			}
			let folder = scratch.appending(path: "out").path(percentEncoded: false)
			let unpack = try await Self.appZip(["unpack", zip.path(percentEncoded: false), sha256, folder])
			#expect(unpack.end == .exited(1))
			let said = String(decoding: unpack.errors, as: UTF8.self)
			#expect(said.contains(refused.says), "said: \(said)")
			#expect(!FileManager.default.fileExists(atPath: folder), "nothing written")
		}
	}

	/// Runs app-zip.sh with `arguments`.
	private static func appZip(_ arguments: [String]) async throws -> ChildOutcome {
		try await ChildProcess.run(
			Checkout.appFolder.appending(path: "scripts/app-zip.sh"), arguments, environment: ["PATH": "/usr/bin:/bin"],
			keepOutput: true, deadline: .seconds(30))
	}

	/// Packs `app` into a zip in `scratch`; the zip and the sha256 it printed.
	private func pack(_ app: URL, into scratch: URL) async throws -> (zip: URL, sha256: String) {
		let zip = scratch.appending(path: "Pi.zip")
		let pack = try await Self.appZip(["pack", app.path(percentEncoded: false), zip.path(percentEncoded: false)])
		try #require(pack.end == .exited(0), "\(pack.lastErrorLine ?? "")")
		return (zip, String(decoding: pack.output, as: UTF8.self).trimmingCharacters(in: .newlines))
	}

	/// A new folder for `body`, removed after it.
	private func withScratch(_ body: (URL) async throws -> Void) async throws {
		let scratch = FileManager.default.temporaryDirectory.appending(
			path: "app-zip-test-\(UUID())", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: scratch, withIntermediateDirectories: true)
		defer { try? FileManager.default.removeItem(at: scratch) }
		try await body(scratch)
	}

	/// An entry of a folder as the zip must carry it.
	enum Entry: Equatable {
		case folder(mode: Int)
		case file(mode: Int, contents: Data)
		case link(to: String)
	}

	/// Every entry under `folder`, by its path in it; links not followed.
	private func tree(of folder: URL) throws -> [String: Entry] {
		let files = FileManager.default
		let root = folder.path(percentEncoded: false)
		var entries: [String: Entry] = [:]
		for path in try files.subpathsOfDirectory(atPath: root) {
			let full = "\(root)/\(path)"
			let attributes = try files.attributesOfItem(atPath: full)
			let mode = try #require(attributes[.posixPermissions] as? Int)
			entries[path] =
				switch attributes[.type] as? FileAttributeType {
				case .typeSymbolicLink: .link(to: try files.destinationOfSymbolicLink(atPath: full))
				case .typeDirectory: .folder(mode: mode)
				default: .file(mode: mode, contents: try Data(contentsOf: URL(filePath: full)))
				}
		}
		return entries
	}
}
