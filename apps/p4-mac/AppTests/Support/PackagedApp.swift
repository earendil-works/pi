import Darwin
import Foundation
import Synchronization
import XCTest

/// The packaged app (`build/Pi.app`, else the one `PI_APP` names) in a home of its own, and the Pi it starts there.
///
/// The home is a short root `/tmp/p4app-XXXX`, as a socket's path has at most 103 bytes. The app is launched with
/// `CFFIXED_USER_HOME` set to it, so its runtime copy and its WebKit data go there, and with `-PiDataDirectory
/// <root>/pi`: its `p4 start` runs in the login shell's real `HOME`, and would start the person's own default Pi
/// without it. The runner holds `<root>/lock` (`flock`) while it lives, and the kernel lets go of it when the runner
/// ends in any way, SIGKILL included: a root whose lock is free is abandoned, and `removeAbandoned()` ends what runs
/// there and removes it.
@MainActor
final class PackagedApp {
	/// The home the app is launched in.
	let root: URL
	/// The open `<root>/lock`, which this runner holds locked.
	private let lock: Int32

	private init(root: URL, lock: Int32) {
		self.root = root
		self.lock = lock
	}

	/// The app under test: `PI_APP` (to xcodebuild: `TEST_RUNNER_PI_APP`), else this checkout's `build/Pi.app`.
	static let url = URL(
		filePath: ProcessInfo.processInfo.environment["PI_APP"]
			?? URL(filePath: #filePath).appending(path: "../../../build/Pi.app").standardized.path,
		directoryHint: .isDirectory
	).resolvingSymlinksInPath()

	/// A new root, locked by this runner.
	static func make() throws -> PackagedApp {
		var template = Array("/tmp/p4app-XXXX".utf8CString)
		guard
			let path = template.withUnsafeMutableBufferPointer({ mkdtemp($0.baseAddress).map { String(cString: $0) } })
		else {
			if errno == EPERM {
				throw Failure("the runner is sandboxed: Xcode no longer merges UITestRunner.entitlements")
			}
			throw Failure("no root in /tmp: \(String(cString: strerror(errno)))")
		}
		let lock = open(path + "/lock", O_CREAT | O_RDWR | O_CLOEXEC, 0o600)
		guard lock >= 0, flock(lock, LOCK_EX) == 0 else {
			let reason = String(cString: strerror(errno))
			try? FileManager.default.removeItem(atPath: path)
			throw Failure("no lock in \(path): \(reason)")
		}
		return PackagedApp(root: URL(filePath: path, directoryHint: .isDirectory), lock: lock)
	}

	/// Ends the app and the Pi of every root whose runner is gone, and removes the root; a root another runner holds
	/// is left as it is.
	///
	/// A root with no lock file yet is left too: its runner may be between making it and locking it.
	static func removeAbandoned() async throws {
		let tmp = URL(filePath: "/tmp", directoryHint: .isDirectory)
		for name in try FileManager.default.contentsOfDirectory(atPath: tmp.path) where name.hasPrefix("p4app-") {
			let root = tmp.appending(path: name, directoryHint: .isDirectory)
			let lock = open(root.appending(path: "lock").path, O_RDWR | O_CLOEXEC)
			guard lock >= 0 else { continue }
			guard flock(lock, LOCK_EX | LOCK_NB) == 0 else {
				close(lock)
				continue
			}
			print("removing the abandoned \(root.path)")
			try await PackagedApp(root: root, lock: lock).end()
		}
	}

	/// The app, set to launch in the root on its Pi there.
	func application() -> XCUIApplication {
		let app = XCUIApplication(url: Self.url)
		app.launchEnvironment["CFFIXED_USER_HOME"] = root.path
		app.launchArguments = ["-PiDataDirectory", data, "-ApplePersistenceIgnoreState", "YES"]
		return app
	}

	/// The Pi's data directory.
	private var data: String { root.appending(path: "pi").path }

	/// The app's runtime copy in the root: its one folder in `Pi/Runtime`, named by the payload's key.
	var copy: URL? {
		let runtime = root.appending(path: "Library/Application Support/Pi/Runtime", directoryHint: .isDirectory)
		let keys = (try? FileManager.default.contentsOfDirectory(atPath: runtime.path)) ?? []
		return keys.first { !$0.hasPrefix(".") }.map { runtime.appending(path: $0, directoryHint: .isDirectory) }
	}

	/// The one instance of the app running in the root.
	///
	/// - Throws: `Failure` unless there is exactly one.
	func instance() throws -> pid_t {
		let pids = instances()
		guard pids.count == 1 else { throw Failure("\(pids.count) instances of the app on \(data)") }
		return pids[0]
	}

	/// The processes that run the app's executable on the root's data directory: the root is this run's, so no other
	/// instance has it.
	private func instances() -> [pid_t] {
		let executable = Self.url.appending(path: "Contents/MacOS/Pi").path
		var pids = [pid_t](repeating: 0, count: 16384)
		let count = Int(proc_listallpids(&pids, Int32(pids.count * MemoryLayout<pid_t>.size)))
		return pids.prefix(max(count, 0)).filter { pid in
			guard pid > 0, path(of: pid) == executable, let arguments = arguments(of: pid) else { return false }
			return zip(arguments, arguments.dropFirst()).contains { $0 == "-PiDataDirectory" && $1 == data }
		}
	}

	/// The server pid of the Pi on the root's data directory, once both it and its supervisor run the copy's Node.
	///
	/// - Throws: `Failure` when there is no copy, `p4 status` fails or names no supervisor, or one of them runs
	///   another executable.
	func server() throws -> pid_t {
		guard let copy else { throw Failure("no runtime copy in \(root.path)") }
		let node = copy.appending(path: "node/bin/node").resolvingSymlinksInPath().path
		let status = p4(["status", "--dir", data], in: copy)
		guard status.status == 0 else { throw Failure("p4 status: \(status.output)") }
		var pids: [String: pid_t] = [:]
		for line in status.output.split(separator: "\n") {
			let fields = line.split(separator: " ")
			guard fields.count == 2, ["pid", "supervisor"].contains(fields[0]), let pid = pid_t(fields[1]) else {
				continue
			}
			guard path(of: pid) == node else {
				throw Failure(
					"the \(fields[0]) (\(pid)) runs \(path(of: pid) ?? "nothing"), not the copy's Node \(node)")
			}
			pids[String(fields[0])] = pid
		}
		guard let server = pids["pid"], pids["supervisor"] != nil else { throw Failure("p4 status: \(status.output)") }
		return server
	}

	/// Ends the app's instances in the root and stops its Pi, then removes the root and lets go of its lock.
	///
	/// - Throws: `Failure` when the Pi did not stop: the root, which holds the copy it may still run from, is kept.
	func end() async throws {
		defer { close(lock) }
		let instances = instances()
		for pid in instances { kill(pid, SIGKILL) }
		// The root goes only once they did: an instance still running could write into it again.
		let gone = XCTNSPredicateExpectation(
			predicate: NSPredicate { _, _ in instances.allSatisfy { kill($0, 0) != 0 } }, object: nil)
		guard await XCTWaiter.fulfillment(of: [gone], timeout: 30) == .completed else {
			throw Failure("the app's instances \(instances) on \(data) did not end; kept \(root.path)")
		}
		if let copy {
			let stop = p4(["stop", "--dir", data], in: copy)
			guard stop.status == 0 else { throw Failure("the Pi on \(data) did not stop (\(stop.output)); kept it") }
		}
		try FileManager.default.removeItem(at: root)
	}

	/// Runs the copy's p4 with `arguments` in the login session's `HOME` and a bare `PATH`, and waits for it: its exit
	/// status and what it printed.
	private func p4(_ arguments: [String], in copy: URL) -> (status: Int32, output: String) {
		let process = Process()
		process.executableURL = copy.appending(path: "node/bin/node")
		process.arguments = [copy.appending(path: "p4/node_modules/@earendil-works/p4/dist/p4.js").path] + arguments
		process.environment = ["HOME": NSHomeDirectory(), "PATH": "/usr/bin:/bin:/usr/sbin:/sbin"]
		let pipe = Pipe()
		process.standardOutput = pipe
		process.standardError = pipe
		guard (try? process.run()) != nil else { return (-1, "p4 did not run") }
		let output = pipe.fileHandleForReading.readDataToEndOfFile()
		process.waitUntilExit()
		let text = String(decoding: output, as: UTF8.self)
		return (process.terminationStatus, text.trimmingCharacters(in: .whitespacesAndNewlines))
	}

	/// Why the test cannot run the app.
	struct Failure: Error, CustomStringConvertible {
		let description: String

		init(_ description: String) { self.description = description }
	}
}

/// The executable `pid` runs, its links resolved; nil for a process that is gone.
private func path(of pid: pid_t) -> String? {
	var buffer = [UInt8](repeating: 0, count: 4096)
	let length = proc_pidpath(pid, &buffer, UInt32(buffer.count))
	guard length > 0 else { return nil }
	return URL(filePath: String(decoding: buffer.prefix(Int(length)), as: UTF8.self)).resolvingSymlinksInPath().path
}

/// The arguments `pid` runs with, its executable's path first (`KERN_PROCARGS2`); nil for a process this user may not
/// read.
private func arguments(of pid: pid_t) -> [String]? {
	var size = 0
	var name: [Int32] = [CTL_KERN, KERN_PROCARGS2, pid]
	guard sysctl(&name, 3, nil, &size, nil, 0) == 0, size > 4 else { return nil }
	var buffer = [UInt8](repeating: 0, count: size)
	guard sysctl(&name, 3, &buffer, &size, nil, 0) == 0, size > 4 else { return nil }
	// argc, the executable's path, its padding, then argc strings, each ended by a NUL.
	let count = Int(buffer.withUnsafeBytes { $0.load(as: Int32.self) })
	let strings = buffer[4..<size].split(separator: 0).map { String(decoding: $0, as: UTF8.self) }
	guard strings.count > count else { return nil }
	return Array(strings[1...count])
}

/// The app's log lines of its windows and its start, as `log stream` gives them, from when it started.
@MainActor
final class AppLog {
	private let stream = Process()
	private let lines = Lines()

	/// Starts the stream and waits until it streams.
	init() async throws {
		stream.executableURL = URL(filePath: "/usr/bin/log")
		stream.arguments = [
			"stream", "--style", "ndjson", "--level", "info", "--predicate",
			#"subsystem == "com.earendil.pi" AND (category == "window" OR category == "local-pi")"#,
		]
		let pipe = Pipe()
		stream.standardOutput = pipe
		pipe.fileHandleForReading.readabilityHandler = { [lines] handle in
			let data = handle.availableData
			if data.isEmpty { handle.readabilityHandler = nil }
			lines.read(data)
		}
		try stream.run()
		guard await XCTWaiter.fulfillment(of: [lines.streaming], timeout: 30) == .completed else {
			stream.terminate()
			throw PackagedApp.Failure("`log stream` did not start")
		}
	}

	/// When `pid` first logged a message starting with `prefix`, if it did.
	nonisolated func time(of prefix: String, by pid: pid_t) -> Date? {
		lines.entries.first { $0.pid == pid && $0.message.hasPrefix(prefix) }?.at
	}

	/// Every line so far, for a failure's report.
	var text: String {
		lines.entries.map { "\($0.at) \($0.pid) \($0.message)" }.joined(separator: "\n")
	}

	func stop() {
		stream.terminate()
	}
}

/// The output of `log stream`, read as it comes.
private final class Lines: Sendable {
	struct Entry: Sendable {
		let pid: pid_t
		let message: String
		let at: Date
	}

	/// One line of `log stream --style ndjson`.
	private struct Line: Decodable {
		let eventMessage: String
		let processID: pid_t
		let timestamp: String
	}

	private let state = Mutex((started: false, buffer: Data(), entries: [Entry]()))
	/// Fulfilled by the first line, the filter `log stream` prints once it started.
	let streaming = XCTestExpectation(description: "`log stream` started")

	var entries: [Entry] { state.withLock { $0.entries } }

	/// `log`'s time, "2026-12-09 22:22:36.980123+0000", to the millisecond and as if in UTC: only differences between
	/// lines are used, and they share the offset.
	private static let time = Date.ISO8601FormatStyle(
		dateTimeSeparator: .space, includingFractionalSeconds: true, timeZone: .gmt)

	func read(_ data: Data) {
		let starts = state.withLock { state in
			let starts = !state.started && data.contains(UInt8(ascii: "\n"))
			state.started = state.started || starts
			state.buffer.append(data)
			while let end = state.buffer.firstIndex(of: UInt8(ascii: "\n")) {
				let line = state.buffer[..<end]
				state.buffer.removeSubrange(...end)
				guard let line = try? JSONDecoder().decode(Line.self, from: line),
					let at = try? Date(String(line.timestamp.prefix(23)) + "Z", strategy: Self.time)
				else { continue }
				state.entries.append(Entry(pid: line.processID, message: line.eventMessage, at: at))
			}
			return starts
		}
		if starts { streaming.fulfill() }
	}
}
