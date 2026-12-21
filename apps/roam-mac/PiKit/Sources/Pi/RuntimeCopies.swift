// The app's copies of its payload for this run (Runtime.swift's `copyRuntime`), which the start of the Pi
// (LocalPi.swift) and the pi-roam This Mac's source runs (PiRoamCommand.swift) share: a payload is copied when first
// needed, once per run, and a second caller while it is copied waits for that copy. A failed copy is not kept: the next
// caller (the cover's Try Again, the next refresh) copies again.
//
// Kept for the run: nothing removes a copy while the app runs (pruning is the updater's, ERNDL-1385, and is to take the
// copy the running app uses into account), and `copyRuntime` of a copy there still takes the lock and reads its build,
// for nothing.

import Foundation

/// The copies of the app's payload, made once per run.
@MainActor
final class RuntimeCopies {
	/// Where the copies live.
	let root: URL
	/// Each payload's copy, made or being made.
	private var copies: [URL: Task<RuntimeCopy, any Error>] = [:]

	/// The copies in `root`.
	init(root: URL) {
		self.root = root
	}

	/// The copies the app makes, in the runtime folder of its folder in Application Support (`Pi.appFolder`):
	/// `~/Library/Application Support/Pi/runtime/`, the dev app's in `Pi Dev`.
	static func forApp() -> RuntimeCopies {
		let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
		return RuntimeCopies(root: support.appending(path: "\(Pi.appFolder)/runtime", directoryHint: .isDirectory))
	}

	/// The payload the bundle carries (`Contents/Resources/runtime/` with its `MANIFEST`), if any: a Release build
	/// carries one, a Debug build none.
	static func payload(in bundle: Bundle) -> URL? {
		let runtime = bundle.resourceURL?.appending(path: "runtime", directoryHint: .isDirectory)
		return runtime.flatMap {
			FileManager.default.fileExists(atPath: $0.appending(path: "MANIFEST").path(percentEncoded: false))
				? $0 : nil
		}
	}

	/// The copy of `payload`: the one made this run, the one being made, or one made now.
	func copy(of payload: URL) async throws -> RuntimeCopy {
		if let copy = copies[payload] { return try await copy.value }
		let root = root
		let copy = Task { try await Self.copy(payload, into: root) }
		copies[payload] = copy
		do {
			return try await copy.value
		} catch {
			if copies[payload] == copy { copies[payload] = nil }
			throw error
		}
	}

	/// `copyRuntime` of `payload` into `root`, off the main actor (`@concurrent`): it takes the lock, clones and checks
	/// every file, blocking its thread.
	@concurrent private static func copy(_ payload: URL, into root: URL) async throws -> RuntimeCopy {
		try copyRuntime(from: payload, into: root)
	}
}
