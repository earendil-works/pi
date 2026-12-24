// The app's copies of its payload for this run (Runtime.swift's `copyRuntime`), which the start of the Pi
// (LocalPi.swift) and the pi-roam This Mac's source runs (PiRoamCommand.swift) share: a payload is copied when first
// needed, once per run, and a second caller while it is copied waits for that copy. A failed copy is not kept: the next
// caller (the cover's Try Again, the next refresh) copies again.
//
// Kept for the run: nothing removes a copy while the app runs (pruning is the updater's, ERNDL-1385, and is to take the
// copy the running app uses into account), and `copyRuntime` of a copy there still takes the lock and reads its build,
// for nothing.

import Darwin
import Foundation

/// The copies of the app's payload, made once per run.
@MainActor
final class RuntimeCopies {
	/// Where the copies live.
	nonisolated let root: URL
	/// Each payload's copy, made or being made.
	private var copies: [URL: Task<RuntimeCopy, any Error>] = [:]

	/// The program a process runs.
	private nonisolated let programOf: @Sendable (pid_t) -> URL?

	/// The copies in `root`, `programOf` saying which program a process runs (the system's answer; a test's own).
	init(root: URL, programOf: @escaping @Sendable (pid_t) -> URL? = systemProgram) {
		self.root = root
		self.programOf = programOf
	}

	/// The copies the app makes, in `~/Library/Application Support/Pi/runtime/`.
	static func forApp() -> RuntimeCopies {
		let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
		return RuntimeCopies(root: support.appending(path: "Pi/runtime", directoryHint: .isDirectory))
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

	/// Whether a process runs from an older copy: `pid` from one whose build was made before the one of `payload`.
	///
	/// No for a Pi Roam run from anywhere else (the command-line install, a checkout), which the app never replaces.
	/// Asked of the process, not of Pi Roam: a server of any earlier version is told so too.
	@concurrent func runsOlder(_ pid: pid_t, than payload: URL) async -> Bool {
		// `<root>/<key>/node/bin/node`, by real paths, as the system names a program.
		guard let program = programOf(pid)?.resolvingSymlinksInPath().pathComponents, program.count > 4,
			Array(program.dropLast(4)) == root.resolvingSymlinksInPath().pathComponents
		else { return false }
		let copy = root.appending(path: program[program.count - 4], directoryHint: .isDirectory)
		guard let running = try? runtimeBuild(in: copy), let bundled = try? runtimeBuild(in: payload) else {
			return false
		}
		return running.committedAt < bundled.committedAt
	}

	/// `copyRuntime` of `payload` into `root`, off the main actor (`@concurrent`): it takes the lock, clones and checks
	/// every file, blocking its thread.
	@concurrent private static func copy(_ payload: URL, into root: URL) async throws -> RuntimeCopy {
		try copyRuntime(from: payload, into: root)
	}
}

/// The program the process `pid` runs, as the system names it; none for a process that is gone or another user's.
nonisolated func systemProgram(of pid: pid_t) -> URL? {
	var buffer = [UInt8](repeating: 0, count: 4 * Int(MAXPATHLEN))
	let length = Int(proc_pidpath(pid, &buffer, UInt32(buffer.count)))
	guard length > 0 else { return nil }
	return URL(filePath: String(decoding: buffer.prefix(length), as: UTF8.self), directoryHint: .notDirectory)
}
