// scripts/settle-images.sh: it waits while a disk image in the folder is attached and returns once it is not, fails
// naming it at its deadline, does not wait for images attached from elsewhere, and fails when it cannot list the
// attached images.

import Darwin
import Foundation
import Testing

@testable import PiKit

/// Each case attaches at most one image (DiskImage, three `hdiutil` steps of 240 s at most).
@Suite(.timeLimit(.minutes(15))) struct SettleImagesTests {
	@Test func `an image in the folder is waited for until it is detached`() async throws {
		try await withAttachedImage(in: "folder") { scratch, image in
			// The script's `hdiutil`, which counts its calls and detaches the image before the second, as
			// generate_appcast's detach ends while the script waits: one call more after it saw the image attached.
			let calls = scratch.appending(path: "calls")
			let hdiutil = try stub(
				"""
				echo "$1" >>"$CALLS"
				[ "$(($(wc -l <"$CALLS")))" != 2 ] || /usr/bin/hdiutil detach -quiet "$MOUNT" || exit
				exec /usr/bin/hdiutil "$@"
				""", in: scratch)
			let settled = try await settle(
				scratch.appending(path: "folder"), seconds: 60, path: hdiutil,
				environment: [
					"CALLS": calls.path(percentEncoded: false), "MOUNT": image.mount.path(percentEncoded: false),
				])
			#expect(settled.end == .exited(0), "\(settled.lastErrorLine ?? "")")
			#expect(try String(contentsOf: calls, encoding: .utf8) == "info\ninfo\n")
		}
	}

	/// Where the attached image's file lies.
	enum Attached: CaseIterable {
		case inTheFolder
		case elsewhere
	}

	@Test(arguments: Attached.allCases)
	func `an image in the folder still attached at the deadline fails it, named, one elsewhere is not waited for`(
		_ attached: Attached
	) async throws {
		try await withAttachedImage(in: attached == .inTheFolder ? "folder" : "elsewhere") { scratch, _ in
			let settled = try await settle(scratch.appending(path: "folder"), seconds: 1)
			switch attached {
			case .inTheFolder:
				#expect(settled.end == .exited(1))
				let said = String(decoding: settled.errors, as: UTF8.self)
				#expect(said.contains("folder/disk.dmg"), "said: \(said)")
			case .elsewhere:
				#expect(settled.end == .exited(0), "\(settled.lastErrorLine ?? "")")
			}
		}
	}

	@Test func `a failing hdiutil info fails the wait`() async throws {
		let scratch = try Self.scratch()
		defer { try? FileManager.default.removeItem(at: scratch) }
		let settled = try await settle(
			scratch.appending(path: "folder"), seconds: 1, path: try stub("exit 1", in: scratch))
		#expect(settled.end == .exited(1))
		#expect(String(decoding: settled.errors, as: UTF8.self).contains("hdiutil info failed"))
	}

	/// Runs settle-images.sh on `folder` with a deadline of `seconds`, with `path` (a folder) before the system's
	/// programs and `environment` added.
	private func settle(
		_ folder: URL, seconds: Int, path: URL? = nil, environment: [String: String] = [:]
	) async throws -> ChildOutcome {
		let system = "/usr/bin:/bin:/usr/sbin:/sbin"
		return try await ChildProcess.run(
			Checkout.appFolder.appending(path: "scripts/settle-images.sh"),
			[folder.path(percentEncoded: false), "\(seconds)"],
			environment: environment.merging(
				["PATH": path.map { "\($0.path(percentEncoded: false)):\(system)" } ?? system]) { $1 },
			deadline: .seconds(seconds + 60))
	}

	/// A folder in `scratch` holding an `hdiutil` that runs `script` with /bin/sh; the folder.
	private func stub(_ script: String, in scratch: URL) throws -> URL {
		let bin = scratch.appending(path: "bin", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: bin, withIntermediateDirectories: true)
		let hdiutil = bin.appending(path: "hdiutil")
		try Data("#!/bin/sh\n\(script)\n".utf8).write(to: hdiutil)
		try #require(chmod(hdiutil.path(percentEncoded: false), 0o755) == 0)
		return bin
	}

	/// A new scratch folder holding an empty `folder`, the one the script waits on.
	private static func scratch() throws -> URL {
		let scratch = FileManager.default.temporaryDirectory.appending(
			path: "settle-images-test-\(UUID())", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(
			at: scratch.appending(path: "folder", directoryHint: .isDirectory), withIntermediateDirectories: true)
		return scratch
	}

	/// A new scratch folder (`scratch()`) with an image attached from its folder `place` for `body`; the image is
	/// detached and the scratch folder removed after it.
	private func withAttachedImage(
		in place: String, _ body: (_ scratch: URL, _ image: DiskImage) async throws -> Void
	) async throws {
		let scratch = try Self.scratch()
		let image = DiskImage(in: scratch.appending(path: place, directoryHint: .isDirectory))
		defer { await image.detach { try? FileManager.default.removeItem(at: scratch) } }
		try FileManager.default.createDirectory(
			at: image.mount.deletingLastPathComponent(), withIntermediateDirectories: true)
		try await image.attach()
		try await body(scratch, image)
	}
}
