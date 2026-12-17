// scripts/app-zip.sh, on a small hand-made app.

import CryptoKit
import Darwin
import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) struct AppZipTests {
	@Test func `an app unpacks with the files, links and modes it was packed with, its path printed`() async throws {
		let scratch = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: scratch) }
		let app = try makeApp(in: scratch)
		let (zip, sha256) = try await pack(app, into: scratch)
		let folder = scratch.appending(path: "out").path(percentEncoded: false)
		let unpack = try await Self.appZip(["unpack", zip.path(percentEncoded: false), sha256, folder])
		try #require(unpack.end == .exited(0), "\(unpack.lastErrorLine ?? "")")
		// The app's path, which the workflows take.
		#expect(String(decoding: unpack.output, as: UTF8.self) == "\(folder)/Pi Roam.app\n")
		let unpacked = scratch.appending(path: "out/Pi Roam.app", directoryHint: .isDirectory)
		#expect(
			FileManager.default.contentsEqual(
				atPath: app.path(percentEncoded: false), andPath: unpacked.path(percentEncoded: false)))
		#expect(try modes(of: unpacked) == modes(of: app))
		#expect(try FileManager.default.contentsOfDirectory(atPath: folder) == ["Pi Roam.app"])
	}

	@Test func `a zip with another hash is refused before anything is written`() async throws {
		let scratch = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: scratch) }
		let (zip, _) = try await pack(try makeApp(in: scratch), into: scratch)
		try await expectRefused(
			zip, String(repeating: "0", count: 64), in: scratch, saying: "is not the zip with sha256")
	}

	@Test(arguments: ["Pi Roam.app/../evil", "/private/tmp/evil", "Other.app/evil"])
	func `a zip with a name outside Pi Roam.app is refused before anything is written`(_ name: String) async throws {
		let scratch = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: scratch) }
		// A file beside the app's own whose name is as long as `name`: the zip's bytes of the one are replaced by the
		// other's (no zip tool writes such a name), in the entry's header and in the zip's directory.
		let file = String(repeating: "x", count: name.count - "Pi Roam.app/".count)
		let app = try makeApp(in: scratch)
		try Data("x".utf8).write(to: app.appending(path: file))
		let (zip, _) = try await pack(app, into: scratch)
		let renamed = try Data(contentsOf: zip).replacing(Data("Pi Roam.app/\(file)".utf8), with: Data(name.utf8))
		try renamed.write(to: zip)
		let sha256 = SHA256.hash(data: renamed).map { String(format: "%02x", $0) }.joined()
		try await expectRefused(zip, sha256, in: scratch, saying: "entries outside Pi Roam.app/: \(name)")
	}

	/// Makes `app/Pi Roam.app` in `scratch`: an executable, a plain file and a relative link to a folder, the app's own
	/// folder with a mode of its own.
	private func makeApp(in scratch: URL) throws -> URL {
		let app = scratch.appending(path: "app/Pi Roam.app", directoryHint: .isDirectory)
		let macOS = app.appending(path: "Contents/MacOS", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: macOS, withIntermediateDirectories: true)
		try writeShellScript("echo Pi Roam", to: macOS.appending(path: "Pi Roam"))
		try Data("<plist/>".utf8).write(to: app.appending(path: "Contents/Info.plist"))
		try FileManager.default.createSymbolicLink(
			atPath: app.appending(path: "Contents/Current").path(percentEncoded: false), withDestinationPath: "MacOS")
		try #require(chmod(app.path(percentEncoded: false), 0o750) == 0)
		return app
	}

	/// The mode of each entry of `folder`, itself included, by its path in it; links not followed.
	private func modes(of folder: URL) throws -> [String: Int] {
		let files = FileManager.default
		let root = folder.path(percentEncoded: false)
		var modes: [String: Int] = [:]
		for path in try [""] + files.subpathsOfDirectory(atPath: root) {
			modes[path] = try #require(files.attributesOfItem(atPath: root + path)[.posixPermissions] as? Int)
		}
		return modes
	}

	/// Expects unpacking `zip` as `sha256` to fail, saying `says`, with no folder written.
	private func expectRefused(_ zip: URL, _ sha256: String, in scratch: URL, saying says: String) async throws {
		let folder = scratch.appending(path: "out").path(percentEncoded: false)
		let unpack = try await Self.appZip(["unpack", zip.path(percentEncoded: false), sha256, folder])
		#expect(unpack.end == .exited(1))
		let said = String(decoding: unpack.errors, as: UTF8.self)
		#expect(said.contains(says), "said: \(said)")
		#expect(!FileManager.default.fileExists(atPath: folder), "nothing written")
	}

	/// Packs `app` into a zip in `scratch`; the zip and the sha256 it printed.
	private func pack(_ app: URL, into scratch: URL) async throws -> (zip: URL, sha256: String) {
		let zip = scratch.appending(path: "Pi-Roam.zip")
		let pack = try await Self.appZip(["pack", app.path(percentEncoded: false), zip.path(percentEncoded: false)])
		try #require(pack.end == .exited(0), "\(pack.lastErrorLine ?? "")")
		return (zip, String(decoding: pack.output, as: UTF8.self).trimmingCharacters(in: .newlines))
	}

	/// Runs app-zip.sh with `arguments`.
	private static func appZip(_ arguments: [String]) async throws -> ChildOutcome {
		try await ChildProcess.run(
			Checkout.appFolder.appending(path: "scripts/app-zip.sh"), arguments, environment: ["PATH": "/usr/bin:/bin"],
			keepOutput: true, deadline: .seconds(30))
	}
}
