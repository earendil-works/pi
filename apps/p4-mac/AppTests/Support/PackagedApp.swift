import AppKit
import Foundation
import Synchronization
import XCTest

/// The packaged app (`build/Pi.app`, else the one `PI_APP` names) in a home of its own, and the Pi it starts there,
/// which end with the test runner.
///
/// The home is a short root `/private/tmp/p4app-XXXX`, as a socket's path has at most 103 bytes. The app is launched
/// with `CFFIXED_USER_HOME` set to it, so its runtime copy and its WebKit data go there, and with `-PiDataDirectory
/// <root>/pi`: its `p4 start` runs in the login shell's real `HOME`, and would start the person's own default Pi
/// without it. The root is `/tmp`'s real path because `proc_pidpath` gives a process's executable by its real path,
/// which `server()` compares. The app names the root without `/private` (Foundation drops it from the home folder):
/// what it runs from the copy (`p4 start`, `p4 status`, Node's first run) has `/tmp/…` as its first argument, what
/// those start (the Pi's supervisor, server and workers, esbuild) `/private/tmp/…`.
///
/// A bash wrapper whose stdin the runner holds ends them: when the runner closes the pipe or ends in any way, SIGKILL
/// included, the wrapper kills the root's own processes and removes the root. Those are the processes whose first
/// argument is a path in the root, with or without `/private`, and the app launched with `-PiDataDirectory <root>/pi`;
/// a person's `tail -f <root>/…` is left alone.
@MainActor
final class PackagedApp {
	/// The home the app is launched in.
	let root: URL
	private let wrapper: Process
	private let input: Pipe

	private init(root: URL, wrapper: Process, input: Pipe) {
		self.root = root
		self.wrapper = wrapper
		self.input = input
	}

	/// A new root (private to this user, as `mkdtemp` makes it), and the wrapper that removes it.
	static func make() throws -> PackagedApp {
		var template = Array("/private/tmp/p4app-XXXX".utf8CString)
		guard
			let path = template.withUnsafeMutableBufferPointer({ mkdtemp($0.baseAddress).map { String(cString: $0) } })
		else {
			if errno == EPERM {
				throw Failure("the runner is sandboxed: Xcode no longer merges UITestRunner.entitlements")
			}
			throw Failure("no root in /tmp: \(String(cString: strerror(errno)))")
		}
		let root = URL(filePath: path, directoryHint: .isDirectory)
		let input = Pipe()
		let wrapper = Process()
		wrapper.executableURL = URL(filePath: "/bin/bash")
		wrapper.arguments = ["-c", wrapperScript, "p4app", root.path]
		wrapper.standardInput = input
		do {
			try wrapper.run()
		} catch {
			// No wrapper to remove the root.
			try? FileManager.default.removeItem(at: root)
			throw error
		}
		print("p4app wrapper \(wrapper.processIdentifier) in \(root.path)")
		return PackagedApp(root: root, wrapper: wrapper, input: input)
	}

	/// The wrapper, run as `bash -c <script> p4app <root>`; exits 1 when a process of the root or the root itself is
	/// left.
	///
	/// It kills until a round finds none (a supervisor may start a server meanwhile), for 10 s at most. While
	/// `<root>/launching` is there, a launch was under way: its app may still come, so the wrapper sweeps until it came
	/// and was killed, for 120 s at most, longer than XCUIAutomation waits for a launch. npm leaves read-only folders
	/// (0555), which are made writable for the removal.
	private static let wrapperScript = #"""
		root=$1 launching=$1/launching pi="^(/private)?${1#/private}/"
		exec >/dev/null 2>&1
		cat
		limit=10
		[ -e "$launching" ] && limit=120
		SECONDS=0
		while [ $SECONDS -lt $limit ]; do
			killed=no
			pkill -KILL -U "$UID" -f -- "$pi" && killed=yes
			pkill -KILL -U "$UID" -f -- "-PiDataDirectory $root/pi" && killed=yes && rm -f "$launching"
			[ $killed = no ] && [ ! -e "$launching" ] && break
			sleep 0.1
		done
		pgrep -U "$UID" -f -- "$pi|-PiDataDirectory $root/pi" && exit 1
		find "$root" -type d ! -perm -u+w -exec chmod u+w {} +
		rm -rf "$root"
		[ ! -e "$root" ]
		"""#

	/// The app, set to launch in the root on its Pi there.
	func application() -> XCUIApplication {
		let app = XCUIApplication(url: url)
		app.launchEnvironment["CFFIXED_USER_HOME"] = root.path
		// XCTest points these at the test products, and an ad hoc app without the hardened runtime honours them.
		app.launchEnvironment["DYLD_FRAMEWORK_PATH"] = ""
		app.launchEnvironment["DYLD_LIBRARY_PATH"] = ""
		app.launchArguments = ["-PiDataDirectory", data, "-ApplePersistenceIgnoreState", "YES"]
		return app
	}

	/// The app under test: `PI_APP` (to xcodebuild: `TEST_RUNNER_PI_APP`), else this checkout's `build/Pi.app`.
	private let url = URL(
		filePath: ProcessInfo.processInfo.environment["PI_APP"]
			?? URL(filePath: #filePath).appending(path: "../../../build/Pi.app").standardized.path,
		directoryHint: .isDirectory)

	/// The Pi's data directory.
	private var data: String { root.appending(path: "pi").path }

	/// Launches `app` once no other app with its bundle id runs, and returns its instance's pid.
	///
	/// Another one would be ended by the launch when it is at the same path, and else make the launch fail after a
	/// minute and a half ("does not have a process ID"). `<root>/launching` tells the wrapper while the launch is
	/// under way.
	///
	/// - Throws: `Failure` naming the others, or unless exactly one instance runs afterwards.
	func launch(_ app: XCUIApplication) throws -> pid_t {
		let id = try XCTUnwrap(Bundle(url: url)?.bundleIdentifier, "no bundle id in \(url.path)")
		let others = Self.running(id)
		guard others.isEmpty else {
			let named = others.map { "\($0.processIdentifier) \($0.bundleURL?.path ?? "?")" }
			throw Failure("quit the other \(id) apps first: \(named.joined(separator: ", "))")
		}
		let launching = root.appending(path: "launching")
		try Data().write(to: launching)
		app.launch()
		// The list follows launches on the main run loop, which the wait runs.
		let found = XCTNSPredicateExpectation(
			predicate: NSPredicate { _, _ in Self.running(id).count == 1 }, object: nil)
		_ = XCTWaiter.wait(for: [found], timeout: 10)
		let launched = Self.running(id)
		guard launched.count == 1 else { throw Failure("\(launched.count) instances of \(id) after the launch") }
		try FileManager.default.removeItem(at: launching)
		return launched[0].processIdentifier
	}

	/// The apps running with bundle id `id`; not one that ended, which the list can still show after a quit.
	private nonisolated static func running(_ id: String) -> [NSRunningApplication] {
		NSRunningApplication.runningApplications(withBundleIdentifier: id).filter { kill($0.processIdentifier, 0) == 0 }
	}

	/// The server pid of the Pi on the root's data directory, once both it and its supervisor run the Node of the
	/// runtime copy in the root.
	///
	/// - Throws: `Failure` when there is no copy, `p4 status` fails or names no supervisor, or one of them runs
	///   another executable; `Process.run()`'s error when the copy's Node does not start.
	func server() throws -> pid_t {
		let runtime = root.appending(path: "Library/Application Support/Pi/Runtime", directoryHint: .isDirectory)
		let keys = (try? FileManager.default.contentsOfDirectory(atPath: runtime.path)) ?? []
		guard let key = keys.first(where: { !$0.hasPrefix(".") }) else {
			throw Failure("no runtime copy in \(root.path)")
		}
		let copy = runtime.appending(path: key, directoryHint: .isDirectory)
		let node = copy.appending(path: "node/bin/node")
		let status = Process()
		status.executableURL = node
		status.arguments = [
			copy.appending(path: "p4/node_modules/@earendil-works/p4/dist/p4.js").path, "status", "--dir", data,
		]
		status.environment = ["HOME": NSHomeDirectory(), "PATH": "/usr/bin:/bin:/usr/sbin:/sbin"]
		let pipe = Pipe()
		status.standardOutput = pipe
		status.standardError = pipe
		try status.run()
		let output = String(decoding: pipe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
		status.waitUntilExit()
		guard status.terminationStatus == 0 else { throw Failure("p4 status: \(output)") }
		var pids: [String: pid_t] = [:]
		for line in output.split(separator: "\n") {
			let fields = line.split(separator: " ")
			guard fields.count == 2, ["pid", "supervisor"].contains(fields[0]), let pid = pid_t(fields[1]) else {
				continue
			}
			guard path(of: pid) == node.path else {
				throw Failure(
					"the \(fields[0]) (\(pid)) runs \(path(of: pid) ?? "nothing"), not the copy's Node \(node.path)")
			}
			pids[String(fields[0])] = pid
		}
		guard let server = pids["pid"], pids["supervisor"] != nil else { throw Failure("p4 status: \(output)") }
		return server
	}

	/// The Pi's server log, if it wrote one.
	var serverLog: String? { try? String(contentsOf: root.appending(path: "pi/logs/server.log"), encoding: .utf8) }

	/// Ends every process of the root and returns once the wrapper removed it; what is left, if anything.
	func end() -> String? {
		try? input.fileHandleForWriting.close()
		wrapper.waitUntilExit()
		guard wrapper.terminationStatus != 0 else { return nil }
		return "the wrapper \(wrapper.processIdentifier) left a process of \(root.path) or the root itself"
	}

	/// Why the test cannot run the app.
	struct Failure: Error, CustomStringConvertible {
		let description: String

		init(_ description: String) { self.description = description }
	}
}

/// The executable `pid` runs; nil for a process that is gone.
private func path(of pid: pid_t) -> String? {
	var buffer = [UInt8](repeating: 0, count: 4096)
	let length = proc_pidpath(pid, &buffer, UInt32(buffer.count))
	guard length > 0 else { return nil }
	return String(decoding: buffer.prefix(Int(length)), as: UTF8.self)
}

/// The app's log lines of its windows and its start, as `log stream` gives them, from when it started.
@MainActor
final class AppLog {
	private let stream = Process()
	private let lines = Lines()

	/// Starts the stream and waits until it streams.
	init() throws {
		stream.executableURL = URL(filePath: "/usr/bin/log")
		stream.arguments = [
			// The timeout ends a stream whose runner was killed.
			"stream", "--style", "ndjson", "--level", "info", "--timeout", "20m", "--predicate",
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
		guard XCTWaiter.wait(for: [lines.streaming], timeout: 30) == .completed else {
			stream.terminate()
			throw PackagedApp.Failure("`log stream` did not start")
		}
	}

	/// Whether `pid` logged a message starting with `prefix`.
	nonisolated func logged(_ prefix: String, by pid: pid_t) -> Bool {
		line(prefix, by: pid) != nil
	}

	/// When `pid` first logged a message starting with `prefix`; nil when it did not, or its time does not parse.
	func time(of prefix: String, by pid: pid_t) -> Date? {
		line(prefix, by: pid)?.at
	}

	private nonisolated func line(_ prefix: String, by pid: pid_t) -> Lines.Line? {
		lines.lines.first { $0.processID == pid && $0.eventMessage.hasPrefix(prefix) }
	}

	/// What the instances `pids` logged, for a failure's report.
	func text(of pids: Set<pid_t>) -> String {
		lines.lines.filter { pids.contains($0.processID) }.map { "\($0.timestamp) \($0.processID) \($0.eventMessage)" }
			.joined(separator: "\n")
	}

	func stop() {
		stream.terminate()
	}
}

/// The output of `log stream`, read as it comes.
private final class Lines: Sendable {
	/// One line of `log stream --style ndjson`.
	struct Line: Decodable {
		let eventMessage: String
		let processID: pid_t
		/// `log`'s time, "2026-12-09 22:22:36.980123+0000".
		let timestamp: String

		var at: Date? { try? Self.time.parse(timestamp) }

		private static let time = Date.ISO8601FormatStyle(dateTimeSeparator: .space, includingFractionalSeconds: true)
	}

	private let state = Mutex((buffer: Data(), lines: [Line]()))
	/// Fulfilled by the first line, the filter `log stream` prints once it started.
	let streaming = XCTestExpectation(description: "`log stream` started")

	init() { streaming.assertForOverFulfill = false }

	var lines: [Line] { state.withLock { $0.lines } }

	func read(_ data: Data) {
		state.withLock { state in
			state.buffer.append(data)
			while let end = state.buffer.firstIndex(of: UInt8(ascii: "\n")) {
				if let line = try? JSONDecoder().decode(Line.self, from: state.buffer[..<end]) {
					state.lines.append(line)
				}
				state.buffer.removeSubrange(...end)
			}
		}
		if data.contains(UInt8(ascii: "\n")) { streaming.fulfill() }
	}
}
