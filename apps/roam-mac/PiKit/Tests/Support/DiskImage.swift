// A disk image the tests attach for a volume of its own (AppLocationTests, RuntimeTests), made and attached with
// `hdiutil`, and detached on every way out before the folder holding it is removed.

import Darwin
import Foundation
import Testing

@testable import PiKit

/// A disk image in `folder`, attached at `mount` in the same folder: a writable 8 MB HFS+ volume, or a read-only image
/// of `source`, as a downloaded app's disk image is.
struct DiskImage {
	let image: String
	let mount: URL
	let source: URL?

	init(in folder: URL, of source: URL? = nil) {
		image = folder.appending(path: "disk.dmg").path(percentEncoded: false)
		mount = folder.appending(path: "mounted", directoryHint: .isDirectory)
		self.source = source
	}

	/// Makes the image and attaches it at `mount`.
	///
	/// Each `hdiutil` step has 240 s, as ERNDL-1220 set it for a busy image service or a slow machine; a test that
	/// attaches one is in a suite whose time limit fits its three steps. No `-quiet`: hdiutil says why it failed, and
	/// its last line goes into the failure.
	func attach() async throws {
		let create =
			if let source {
				["create", "-srcfolder", source.path(percentEncoded: false), "-format", "UDZO", image]
			} else {
				["create", "-size", "8m", "-fs", "HFS+", "-volname", "disk-image-test", image]
			}
		try Self.check(await ChildProcess.run(Self.hdiutil, create, deadline: Self.step), create)
		let attach = ["attach", "-nobrowse", "-mountpoint", mount.path(percentEncoded: false), image]
		try Self.check(await ChildProcess.run(Self.hdiutil, attach, deadline: Self.step), attach)
	}

	/// Detaches it if it is attached (also after an `attach` that mounted it and then failed), then runs `cleanup`,
	/// which removes the folder holding it; a failed detach records an issue and keeps the folder, saying where.
	///
	/// For a test's cleanup, so it also runs once the test was cancelled.
	func detach(then cleanup: () -> Void) async {
		do {
			try await detach()
			cleanup()
		} catch {
			Issue.record(error, "the disk image stays attached at \(mount.path(percentEncoded: false))")
		}
	}

	/// Whether a volume is attached at `mount`: the mount point is on another device than the folder holding it.
	var isAttached: Bool {
		var point = stat()
		var folder = stat()
		return stat(mount.path(percentEncoded: false), &point) == 0
			&& stat(mount.deletingLastPathComponent().path(percentEncoded: false), &folder) == 0
			&& point.st_dev != folder.st_dev
	}

	private func detach() async throws {
		guard isAttached else { return }
		let detach = ["detach", "-force", mount.path(percentEncoded: false)]
		// In a task of its own: a cancelled caller ends its program at once.
		let outcome = try await Task { try await ChildProcess.run(Self.hdiutil, detach, deadline: Self.step) }.value
		try Self.check(outcome, detach)
	}

	private static let hdiutil = URL(filePath: "/usr/bin/hdiutil")

	private static let step = Duration.seconds(240)

	/// Throws unless `hdiutil` with `arguments` exited 0.
	private static func check(_ outcome: ChildOutcome, _ arguments: [String]) throws {
		guard outcome.end == .exited(0) else {
			throw Failed(
				description:
					"hdiutil \(arguments.joined(separator: " ")) ended \(outcome.end): \(outcome.lastErrorLine ?? "")")
		}
	}

	/// What failed, said as it is.
	struct Failed: Error, CustomStringConvertible {
		let description: String
	}
}
