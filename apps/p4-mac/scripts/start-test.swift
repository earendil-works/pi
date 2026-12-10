// The packaged app starting its own Pi, end to end (ERNDL-1198, part A), for scripts/start-test.sh, which compiles it
// with PiKit's Runtime.swift.
//
//   start-test run <Pi.app> <new data directory> <state folder>
//     The app, launched on a data directory with no Pi, copies its runtime (or finds it copied), starts p4 from the
//     copy (the server and its supervisor run the copy's Node) and shows the page (its log line "window: shown");
//     quitting it leaves the Pi running (Q5b); launched again it uses that Pi: its log says `attached`, never
//     `starting`, and the server is the same. Prints the start's steps' times. Each instance is the run's own child, in
//     its process group, not one Launch Services opens: an interrupt or a deadline that ends the run's group ends every
//     instance with it, also one whose launch was under way (Astra, review round 1, recheck); the Pi it starts leaves
//     the group, as it does any app's. What it leaves to clean goes into the state folder as it happens: each instance
//     (`launched`, one pid per line) and the runtime's copy if it made it (`made-copy`).
//
//   start-test clean <Pi.app> <data directory> <state folder>
//     Run on every way out by start-test.sh, also after an interrupt or a kill of `run`: quits the instances `run`
//     recorded that still run this app (no other instance of it), stops the Pi on the data directory and, only once it
//     is stopped, removes the runtime's copy `run` made. Exits 1 when the Pi did not stop (the copy is kept then: the Pi
//     may run from it).
import CryptoKit
import Darwin
import Foundation

struct Failure: Error, CustomStringConvertible {
	let description: String
}

@main struct StartTest {
	static func main() {
		let arguments = CommandLine.arguments
		guard arguments.count == 5, ["run", "clean"].contains(arguments[1]) else {
			FileHandle.standardError.write(Data("usage: start-test run|clean <Pi.app> <data directory> <state folder>\n".utf8))
			exit(2)
		}
		let test = Test(
			app: URL(filePath: arguments[2], directoryHint: .isDirectory), data: arguments[3],
			state: URL(filePath: arguments[4], directoryHint: .isDirectory))
		do {
			if arguments[1] == "run" { try test.run() } else { try test.clean() }
		} catch {
			FileHandle.standardError.write(Data("start-test: \(error)\n".utf8))
			exit(1)
		}
	}
}

/// One test's app, data directory and state folder.
struct Test {
	let app: URL
	let data: String
	let state: URL

	/// The state's record of the instances `run` launched.
	var launchedFile: URL { state.appending(path: "launched") }
	/// The state's mark that `run` made the runtime's copy.
	var madeCopyFile: URL { state.appending(path: "made-copy") }

	/// The copy of the app's payload: its folder in the runtime root, named by the manifest's sha256.
	func copy() throws -> URL {
		let manifest = try Data(contentsOf: app.appending(path: "Contents/Resources/runtime/MANIFEST"))
		let key = SHA256.hash(data: manifest).map { String(format: "%02x", $0) }.joined()
		return FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
			.appending(path: "Pi/Runtime/\(key)", directoryHint: .isDirectory)
	}

	/// Launches the app twice on the data directory: see the header.
	func run() throws {
		guard !FileManager.default.fileExists(atPath: data) else { throw Failure(description: "\(data) exists") }
		FileManager.default.createFile(atPath: launchedFile.path(percentEncoded: false), contents: nil)
		let copy = try copy()
		let copied = FileManager.default.fileExists(atPath: copy.path(percentEncoded: false))
		if !copied { try Data(copy.path(percentEncoded: false).utf8).write(to: madeCopyFile) }
		let node = copy.appending(path: "node/bin/node").path(percentEncoded: false)
		let p4 = copy.appending(path: "p4/node_modules/@earendil-works/p4/dist/p4.js").path(percentEncoded: false)
		let log = try AppLog()
		defer { log.stop() }

		var opened = Date()
		let first = try open()
		// A new Pi builds its page at its first request: up to minutes on a loaded machine.
		try waitFor("the page shown by the first launch", seconds: 300) { log.time(of: "window: shown", by: first) }
		let firstTook = Date().timeIntervalSince(opened)
		let server = try running(node, p4)
		print(
			"start-test: the app copied its runtime\(copied ? " (found copied)" : ""), started p4 from it (server \(server))"
				+ " and showed the page \(String(format: "%.1f", firstTook)) s after the launch")
		// The start's steps from the app's log: the copy, Node's first run, `p4 start`, the page from its load to `ready`.
		let steps = ["local Pi: copying", "local Pi: warming", "local Pi: starting", "local Pi: started", "window: loading"]
		let times = (steps + ["window: shown"]).compactMap { log.time(of: $0, by: first) }
		if times.count == 6 {
			let seconds = { (from: Int, to: Int) in String(format: "%.1f", times[to].timeIntervalSince(times[from])) }
			print(
				"start-test: copy \(seconds(0, 1)) s, Node's first run \(seconds(1, 2)) s, p4 start \(seconds(2, 3)) s;"
					+ " the page from its load to ready \(seconds(4, 5)) s")
		}
		try quit(first)
		guard try running(node, p4) == server else { throw Failure(description: "the Pi did not outlive the app's quit") }
		print("start-test: the Pi outlived the app's quit")

		opened = Date()
		let second = try open()
		try waitFor("the page shown by the second launch", seconds: 120) { log.time(of: "window: shown", by: second) }
		let secondTook = Date().timeIntervalSince(opened)
		// `p4 start` on a running Pi keeps its server too: the app's own log says it attached and started nothing.
		guard log.time(of: "local Pi: attached", by: second) != nil, log.time(of: "local Pi: starting", by: second) == nil
		else { throw Failure(description: "the second launch did not use the running Pi as it is") }
		guard try running(node, p4) == server else { throw Failure(description: "the second launch started another Pi") }
		try quit(second)
		print("start-test: the second launch used the running Pi, the page shown \(String(format: "%.1f", secondTook)) s after it")
	}

	/// Quits what `run` left, stops the Pi, and removes the copy `run` made once the Pi is stopped: see the header.
	func clean() throws {
		let executable = app.appending(path: "Contents/MacOS/Pi").resolvingSymlinksInPath().path(percentEncoded: false)
		let recorded = ((try? String(contentsOf: launchedFile, encoding: .utf8)) ?? "").split(separator: "\n")
			.compactMap { pid_t($0) }
		// Only a process that runs this app's executable: a recorded pid may be another's by now.
		for pid in recorded where path(of: pid) == executable { try quit(pid) }
		let madeCopy = (try? String(contentsOf: madeCopyFile, encoding: .utf8)).map { URL(filePath: $0, directoryHint: .isDirectory) }
		let copy = try madeCopy ?? copy()
		let node = copy.appending(path: "node/bin/node").path(percentEncoded: false)
		let p4 = copy.appending(path: "p4/node_modules/@earendil-works/p4/dist/p4.js").path(percentEncoded: false)
		if FileManager.default.fileExists(atPath: node) {
			let stop = runTool(node, [p4, "stop", "--dir", data])
			guard ["stopped", "killed", "not running"].contains(stop.output) else {
				throw Failure(description: "the Pi on \(data) did not stop (\(stop.output)); kept its runtime \(copy.path)")
			}
		}
		if let madeCopy {
			try removeRuntimeCopy(madeCopy.lastPathComponent, from: madeCopy.deletingLastPathComponent())
		}
	}

	/// The server pid of the Pi on the data directory, once both it and its supervisor are found running the copy's
	/// Node `node`.
	func running(_ node: String, _ p4: String) throws -> pid_t {
		let status = runTool(node, [p4, "status", "--dir", data])
		guard status.status == 0 else { throw Failure(description: "p4 status: \(status.output)") }
		var server: pid_t?
		for line in status.output.split(separator: "\n") {
			let fields = line.split(separator: " ", omittingEmptySubsequences: true)
			guard fields.count == 2, ["pid", "supervisor"].contains(fields[0]), let pid = pid_t(fields[1]) else { continue }
			guard path(of: pid) == URL(filePath: node).resolvingSymlinksInPath().path(percentEncoded: false) else {
				throw Failure(description: "the \(fields[0]) (\(pid)) runs \(path(of: pid) ?? "nothing"), not the copy's Node")
			}
			if fields[0] == "pid" { server = pid }
		}
		guard let server, status.output.contains("supervisor") else { throw Failure(description: "p4 status: \(status.output)") }
		return server
	}

	/// Starts a new instance of the app on the data directory, a child of this process in its process group (`Process`
	/// would give it a group of its own); its pid, recorded in the state before it is returned.
	func open() throws -> pid_t {
		let executable = app.appending(path: "Contents/MacOS/Pi").path(percentEncoded: false)
		let arguments = [executable, "-PiDataDirectory", data, "-ApplePersistenceIgnoreState", "YES"]
		var actions: posix_spawn_file_actions_t?
		posix_spawn_file_actions_init(&actions)
		defer { posix_spawn_file_actions_destroy(&actions) }
		for descriptor: Int32 in [0, 1, 2] {
			posix_spawn_file_actions_addopen(&actions, descriptor, "/dev/null", descriptor == 0 ? O_RDONLY : O_WRONLY, 0)
		}
		let argv = arguments.map { strdup($0) } + [nil]
		defer { for argument in argv { free(argument) } }
		var pid = pid_t()
		let result = posix_spawn(&pid, executable, &actions, nil, argv, environ)
		guard result == 0 else { throw Failure(description: "the app did not start: \(String(cString: strerror(result)))") }
		let handle = try FileHandle(forWritingTo: launchedFile)
		defer { try? handle.close() }
		try handle.seekToEnd()
		try handle.write(contentsOf: Data("\(pid)\n".utf8))
		return pid
	}
}

/// Asks the app instance `pid` to quit and waits until it is gone; killed after 30 s.
func quit(_ pid: pid_t) throws {
	kill(pid, SIGTERM)
	if (try? waitFor("the app gone", seconds: 30) { gone(pid) ? true : nil }) != nil { return }
	kill(pid, SIGKILL)
	try waitFor("the app killed", seconds: 10) { gone(pid) ? true : nil }
}

/// Whether `pid` ended: a child of this process once it is reaped here (until then the kernel still answers for it),
/// any other once it is no more.
func gone(_ pid: pid_t) -> Bool {
	waitpid(pid, nil, WNOHANG) == pid || kill(pid, 0) != 0
}

/// The app's log lines of its windows and its start, from `log stream`: each message with its time, by process.
final class AppLog: @unchecked Sendable {
	private let process = Process()
	private let lock = NSLock()
	private var lines: [(pid: Int, message: String, at: Date)] = []
	private let formatter: ISO8601DateFormatter = {
		let formatter = ISO8601DateFormatter()
		formatter.formatOptions = [.withFullDate, .withFullTime, .withFractionalSeconds, .withSpaceBetweenDateAndTime]
		return formatter
	}()

	init() throws {
		process.executableURL = URL(filePath: "/usr/bin/log")
		process.arguments = [
			"stream", "--style", "ndjson", "--level", "info", "--predicate",
			#"subsystem == "com.earendil.pi" AND (category == "window" OR category == "local-pi")"#,
		]
		let pipe = Pipe()
		process.standardOutput = pipe
		var buffer = Data()
		pipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
			buffer.append(handle.availableData)
			while let end = buffer.firstIndex(of: UInt8(ascii: "\n")) {
				let line = buffer[..<end]
				buffer.removeSubrange(...end)
				guard let self, let entry = try? JSONSerialization.jsonObject(with: line) as? [String: Any],
					let message = entry["eventMessage"] as? String, let pid = entry["processID"] as? Int
				else { continue }
				// `log`'s time: "2026-12-09 22:22:36.980123+0000"; to the millisecond.
				let time = (entry["timestamp"] as? String).flatMap { self.formatter.date(from: String($0.prefix(23)) + "Z") }
				self.lock.withLock { self.lines.append((pid, message, time ?? Date())) }
			}
		}
		try process.run()
		// `log stream` reports from when it is attached: give it a moment.
		Thread.sleep(forTimeInterval: 1)
	}

	/// When `pid` first logged a message starting with `prefix`, if it did.
	func time(of prefix: String, by pid: pid_t) -> Date? {
		lock.withLock { lines.first { $0.pid == Int(pid) && $0.message.hasPrefix(prefix) }?.at }
	}

	func stop() {
		process.terminate()
	}
}

/// The executable `pid` runs, its links resolved.
func path(of pid: pid_t) -> String? {
	var buffer = [CChar](repeating: 0, count: 4096)
	guard proc_pidpath(pid, &buffer, UInt32(buffer.count)) > 0 else { return nil }
	return URL(filePath: String(cString: buffer)).resolvingSymlinksInPath().path(percentEncoded: false)
}

/// Asks `value` every 0.1 s until it gives one, for up to `seconds`.
@discardableResult
func waitFor<T>(_ what: String, seconds: Double, _ value: () -> T?) throws -> T {
	let deadline = Date().addingTimeInterval(seconds)
	while Date() < deadline {
		if let found = value() { return found }
		Thread.sleep(forTimeInterval: 0.1)
	}
	throw Failure(description: "not within \(Int(seconds)) s: \(what)")
}

/// Runs `tool` with `arguments` in a bare environment and waits for it: its exit status and what it printed.
func runTool(_ tool: String, _ arguments: [String]) -> (status: Int32, output: String) {
	let process = Process()
	process.executableURL = URL(filePath: tool)
	process.arguments = arguments
	process.environment = ["HOME": NSHomeDirectory(), "PATH": "/usr/bin:/bin:/usr/sbin:/sbin"]
	let pipe = Pipe()
	process.standardOutput = pipe
	process.standardError = pipe
	guard (try? process.run()) != nil else { return (-1, "") }
	let output = pipe.fileHandleForReading.readDataToEndOfFile()
	process.waitUntilExit()
	return (process.terminationStatus, String(decoding: output, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines))
}
