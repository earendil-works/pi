// The packaged app starting its own Pi, end to end (ERNDL-1198, part A), for scripts/start-test.sh, which compiles it
// with PiKit's Runtime.swift: the app, launched through Launch Services on a data directory with no Pi, copies its
// runtime (or finds it copied), starts p4 from the copy (the server and its supervisor run the copy's Node) and shows
// the page (its log line "window: shown"); quitting it leaves the Pi running (Q5b); launched again it uses that Pi (the
// same server). Then the Pi is stopped, and the runtime's copy removed if this test made it.
//
//   start-test <Pi.app> <new data directory>
import AppKit
import CryptoKit
import Foundation

struct Failure: Error, CustomStringConvertible {
	let description: String
}

@main struct StartTest {
	static func main() {
		let arguments = CommandLine.arguments
		guard arguments.count == 3 else {
			FileHandle.standardError.write(Data("usage: start-test <Pi.app> <new data directory>\n".utf8))
			exit(2)
		}
		do {
			try test(app: URL(filePath: arguments[1], directoryHint: .isDirectory), data: arguments[2])
		} catch {
			FileHandle.standardError.write(Data("start-test: \(error)\n".utf8))
			exit(1)
		}
	}
}

/// Launches `app` twice on `data` (a new data directory): see the header.
func test(app: URL, data: String) throws {
	let payload = app.appending(path: "Contents/Resources/runtime", directoryHint: .isDirectory)
	let root = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
		.appending(path: "Pi/Runtime", directoryHint: .isDirectory)
	guard !FileManager.default.fileExists(atPath: data) else { throw Failure(description: "\(data) exists") }
	let manifest = try Data(contentsOf: payload.appending(path: "MANIFEST"))
	let key = SHA256.hash(data: manifest).map { String(format: "%02x", $0) }.joined()
	let copy = root.appending(path: key, directoryHint: .isDirectory)
	let copied = FileManager.default.fileExists(atPath: copy.path(percentEncoded: false))
	let node = copy.appending(path: "node/bin/node").path(percentEncoded: false)
	let p4 = copy.appending(path: "p4/node_modules/@earendil-works/p4/dist/p4.js").path(percentEncoded: false)
	let log = try WindowLog()
	defer { log.stop() }
	// Every instance this test opened quits, also after a failure.
	var launched: [pid_t] = []
	defer { for pid in launched where kill(pid, 0) == 0 { try? quit(pid) } }
	defer {
		// The Pi this test started, and the copy it made.
		if FileManager.default.fileExists(atPath: node) { _ = run(node, [p4, "stop", "--dir", data]) }
		if !copied { try? removeRuntimeCopy(key, from: root) }
	}

	var opened = Date()
	let first = try open(app, on: data)
	launched.append(first)
	// A new Pi builds its page at its first request: up to minutes on a loaded machine.
	try waitFor("the page shown by the first launch", seconds: 300) { log.shown(by: first) ? true : nil }
	let firstTook = Date().timeIntervalSince(opened)
	let server = try running(node, p4, on: data)
	print(
		"start-test: the app copied its runtime\(copied ? " (found copied)" : ""), started p4 from it (server \(server))"
			+ " and showed the page \(String(format: "%.1f", firstTook)) s after the launch")
	// The start's steps from the app's log: the copy, Node's first run, `p4 start`, the page from its load to `ready`.
	let steps = ["local Pi: copying", "local Pi: warming", "local Pi: starting", "local Pi: started"]
	let times = (steps + ["window: loading", "window: shown"]).compactMap { log.time(of: $0, by: first) }
	if times.count == 6 {
		let seconds = { (from: Int, to: Int) in String(format: "%.1f", times[to].timeIntervalSince(times[from])) }
		print(
			"start-test: copy \(seconds(0, 1)) s, Node's first run \(seconds(1, 2)) s, p4 start \(seconds(2, 3)) s;"
				+ " the page from its load to ready \(seconds(4, 5)) s")
	}
	try quit(first)
	guard try running(node, p4, on: data) == server else { throw Failure(description: "the Pi did not outlive the app's quit") }
	print("start-test: the Pi outlived the app's quit")

	opened = Date()
	let second = try open(app, on: data)
	launched.append(second)
	try waitFor("the page shown by the second launch", seconds: 120) { log.shown(by: second) ? true : nil }
	let secondTook = Date().timeIntervalSince(opened)
	guard try running(node, p4, on: data) == server else { throw Failure(description: "the second launch started another Pi") }
	try quit(second)
	print("start-test: the second launch used the running Pi, the page shown \(String(format: "%.1f", secondTook)) s after it")
}

/// The server pid of the Pi on `data`, once both it and its supervisor are found running the copy's Node `node`.
func running(_ node: String, _ p4: String, on data: String) throws -> pid_t {
	let status = run(node, [p4, "status", "--dir", data])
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

/// Opens a new instance of `app` on the data directory `data`; its process, as Launch Services gives it.
func open(_ app: URL, on data: String) throws -> pid_t {
	let configuration = NSWorkspace.OpenConfiguration()
	configuration.createsNewApplicationInstance = true
	configuration.arguments = ["-PiDataDirectory", data, "-ApplePersistenceIgnoreState", "YES"]
	let done = DispatchSemaphore(value: 0)
	nonisolated(unsafe) var opened: Result<pid_t, any Error> = .failure(Failure(description: "no instance"))
	NSWorkspace.shared.openApplication(at: app, configuration: configuration) { running, error in
		opened = running.map { .success($0.processIdentifier) } ?? .failure(error ?? Failure(description: "no instance"))
		done.signal()
	}
	guard done.wait(timeout: .now() + 30) == .success else { throw Failure(description: "the app did not open") }
	return try opened.get()
}

/// Asks the app to quit and waits until it is gone.
func quit(_ pid: pid_t) throws {
	kill(pid, SIGTERM)
	try waitFor("the app gone", seconds: 30) { kill(pid, 0) != 0 ? true : nil }
}

/// The app's log lines of its window and its start, from `log stream`: each message with its time, by process.
final class WindowLog: @unchecked Sendable {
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

	/// When `pid` logged a message starting with `prefix` first, if it did.
	func time(of prefix: String, by pid: pid_t) -> Date? {
		lock.withLock { lines.first { $0.pid == Int(pid) && $0.message.hasPrefix(prefix) }?.at }
	}

	func shown(by pid: pid_t) -> Bool {
		time(of: "window: shown", by: pid) != nil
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
func run(_ tool: String, _ arguments: [String]) -> (status: Int32, output: String) {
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
