// scripts/settle-images.sh, against a stand-in `hdiutil` with canned `hdiutil info` answers, and once against a real
// attached image (the guard that the real answer still reads as the script parses it).

import Foundation
import Testing

@testable import PiKit

/// The real image's case has three `hdiutil` steps of 240 s at most (DiskImage).
@Suite(.timeLimit(.minutes(15))) struct SettleImagesTests {
	/// A row: the `hdiutil info` answers, one per call the script makes, and the failure it then says (nil: none).
	///
	/// The last answer stands for every call after it; a nil answer fails. `{scratch}` stands for the scratch folder,
	/// which holds the folder waited on, `folder`.
	struct Given: Sendable, CustomTestStringConvertible {
		let testDescription: String
		let answers: [String?]
		var fails: String?
	}

	// The folder is /private/tmp/… to the script (`pwd -P`); hdiutil names an image by the path it was attached with,
	// with or without macOS's /private prefix, with repeated slashes. A folder whose name only starts as the folder's
	// is another.
	@Test(arguments: [
		Given(
			testDescription: "an image in the folder, then none",
			answers: [
				"image-path      : {scratch}//folder/Pi.dmg", "image-path      : /private{scratch}/folder/Pi.dmg", "",
			]),
		Given(
			testDescription: "images elsewhere only",
			answers: ["image-path      : {scratch}/elsewhere/Pi.dmg\nimage-path      : {scratch}/folder-2/Pi.dmg"]),
		Given(testDescription: "a failing hdiutil info", answers: [nil], fails: "hdiutil info failed"),
	])
	func `it waits while an image in the folder is attached, and fails when it cannot tell`(
		_ given: Given
	) async throws {
		let scratch = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: scratch) }
		let bin = scratch.appending(path: "bin", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: bin, withIntermediateDirectories: true)
		let root = String(scratch.path(percentEncoded: false).dropLast())  // no trailing slash
		let cases = given.answers.enumerated().map { index, answer in
			let call = index == given.answers.count - 1 ? "*" : "\(index + 1)"
			let reply = answer.map { "printf '%s\\n' '\($0.replacing("{scratch}", with: root))'" } ?? "exit 1"
			return "\(call)) \(reply) ;;"
		}
		try writeShellScript(
			"echo \"$*\" >>\"$0.calls\"\ncase $(($(wc -l <\"$0.calls\"))) in\n\(cases.joined(separator: "\n"))\nesac",
			to: bin.appending(path: "hdiutil"))
		let settled = try await settle(
			scratch.appending(path: "folder"), seconds: 60, path: "\(bin.path(percentEncoded: false)):")
		#expect(settled.end == .exited(given.fails == nil ? 0 : 1), "\(settled.lastErrorLine ?? "")")
		if let fails = given.fails { #expect(String(decoding: settled.errors, as: UTF8.self).contains(fails)) }
		let calls = try String(contentsOf: bin.appending(path: "hdiutil.calls"), encoding: .utf8)
		#expect(calls == String(repeating: "info\n", count: given.answers.count))
	}

	@Test func `an image in the folder still attached at the deadline fails it, named`() async throws {
		let scratch = try temporaryDirectory()
		let folder = scratch.appending(path: "folder", directoryHint: .isDirectory)
		let image = DiskImage(in: folder)
		defer { await image.detach { try? FileManager.default.removeItem(at: scratch) } }
		try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
		try await image.attach()
		let settled = try await settle(folder, seconds: 1)
		#expect(settled.end == .exited(1))
		let said = String(decoding: settled.errors, as: UTF8.self)
		#expect(said.contains("folder/disk.dmg"), "said: \(said)")
	}

	/// Runs settle-images.sh on `folder` (made if missing) with a deadline of `seconds`, its `PATH` the system's after
	/// `path`.
	private func settle(_ folder: URL, seconds: Int, path: String = "") async throws -> ChildOutcome {
		try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
		return try await ChildProcess.run(
			Checkout.appFolder.appending(path: "scripts/settle-images.sh"),
			[folder.path(percentEncoded: false), "\(seconds)"], environment: ["PATH": path + "/usr/bin:/bin"],
			deadline: .seconds(seconds + 60))
	}
}
