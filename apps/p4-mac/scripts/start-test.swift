// The packaged app starting its own Pi, end to end (ERNDL-1198, part A), for scripts/start-test.sh, which compiles it
// with PiKit's Runtime.swift and the Quarantine.swift it uses.
//
//   start-test run <Pi.app> <new data directory> <state folder>
//     The app, launched through Launch Services (as a person launches it: a launchd job, launchd's environment, its own
//     responsible process) on a data directory with no Pi, copies its runtime (or finds it copied), starts p4 from the
//     copy (the server and its supervisor run the copy's Node) and shows the page (its log line "window: shown");
//     quitting it leaves the Pi running (Q5b); launched again it uses that Pi: its log says `attached`, never
//     `starting`, and the server is the same. Prints the start's steps' times. Each launch is written into the state
//     folder (`launches`) before Launch Services is asked for it, then its pid once it answers, or `failed` when it
//     answers with an error; the runtime's copy too, if the run made it (`made-copy`). A launch that cannot be written
//     is not asked for.
//
//   start-test clean <Pi.app> <data directory> <state folder>
//     Run on every way out by start-test.sh, also after an interrupt or a kill of `run`: quits this run's instances,
//     the processes that run the app's executable with this run's data directory (made for the run: no other instance
//     has it), and for a launch still under way (written, neither a pid nor `failed`) waits up to 30 s for its
//     instance; then stops the Pi on the data directory and, only once it is stopped, removes the runtime's copy `run`
//     made. Exits 1, keeping the copy and the state, when a launch is still unanswered after the wait (it may yet start
//     the app) or the Pi did not stop (it may run from the copy).

import AppKit
import CryptoKit
import Foundation

struct Failure: Error, CustomStringConvertible {
	let description: String
}

@main struct StartTest {
	static func main() {
		let arguments = CommandLine.arguments
		guard arguments.count == 5, ["run", "clean"].contains(arguments[1]) else {
			FileHandle.standardError.write(
				Data("usage: start-test run|clean <Pi.app> <data directory> <state folder>\n".utf8))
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

	/// The state's record of the launches `run` asked for: `launch` before each, `pid <pid>` once it answered.
	var launchesFile: URL { state.appending(path: "launches") }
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
		guard FileManager.default.createFile(atPath: launchesFile.path(percentEncoded: false), contents: nil) else {
			throw Failure(description: "no record of the launches at \(launchesFile.path)")
		}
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
			"start-test: the app copied its runtime\(copied ? " (found copied)" : ""), "
				+ "started p4 from it (server \(server))"
				+ " and showed the page \(String(format: "%.1f", firstTook)) s after the launch")
		// The start's steps from the app's log: the copy, Node's first run, `p4 start`, the page from its
		// load to `ready`.
		let steps = [
			"local Pi: copying", "local Pi: warming", "local Pi: starting", "local Pi: started", "window: loading",
		]
		let times = (steps + ["window: shown"]).compactMap { log.time(of: $0, by: first) }
		if times.count == 6 {
			let seconds = { (from: Int, to: Int) in String(format: "%.1f", times[to].timeIntervalSince(times[from])) }
			print(
				"start-test: copy \(seconds(0, 1)) s, Node's first run \(seconds(1, 2)) s, p4 start \(seconds(2, 3)) s;"
					+ " the page from its load to ready \(seconds(4, 5)) s")
		}
		try quit(first)
		guard try running(node, p4) == server else {
			throw Failure(description: "the Pi did not outlive the app's quit")
		}
		print("start-test: the Pi outlived the app's quit")

		opened = Date()
		let second = try open()
		try waitFor("the page shown by the second launch", seconds: 120) { log.time(of: "window: shown", by: second) }
		let secondTook = Date().timeIntervalSince(opened)
		// `p4 start` on a running Pi keeps its server too: the app's own log says it attached and started nothing.
		guard log.time(of: "local Pi: attached", by: second) != nil,
			log.time(of: "local Pi: starting", by: second) == nil
		else { throw Failure(description: "the second launch did not use the running Pi as it is") }
		guard try running(node, p4) == server else {
			throw Failure(description: "the second launch started another Pi")
		}
		try quit(second)
		print(
			"start-test: the second launch used the running Pi, the page shown \(String(format: "%.1f", secondTook)) s"
				+ " after it")
	}

	/// Quits what `run` left, stops the Pi, and removes the copy `run` made once the Pi is stopped: see the header.
	func clean() throws {
		let lines = ((try? String(contentsOf: launchesFile, encoding: .utf8)) ?? "").split(separator: "\n")
		let answered = Set(lines.compactMap { $0.hasPrefix("pid ") ? pid_t($0.dropFirst(4)) : nil })
		// A launch with no pid was under way when the run ended: its instance comes a moment later, or never (Launch
		// Services failed, written `failed`), and is waited for 30 s at most.
		var pending = lines.filter { $0 == "launch" }.count - answered.count - lines.filter { $0 == "failed" }.count
		let until = Date().addingTimeInterval(30)
		var quitted: Set<pid_t> = []
		var waiting = false
		repeat {
			for pid in instances() where !quitted.contains(pid) {
				try quit(pid)
				quitted.insert(pid)
				if !answered.contains(pid) { pending -= 1 }
			}
			if pending > 0 {
				if !waiting {
					print("start-test: waiting for \(pending) launch(es) under way")
					fflush(stdout)
				}
				waiting = true
				Thread.sleep(forTimeInterval: 0.2)
			}
		} while pending > 0 && Date() < until
		// No answer is no cancellation: such a launch may still start the app, and the Pi from the runtime (Astra,
		// review round 3). The Pi and its runtime are kept, and the run's state.
		guard pending <= 0 else {
			throw Failure(
				description:
					"\(pending) launch(es) on \(data) never answered; "
					+ "kept the Pi's runtime and \(state.path(percentEncoded: false))"
			)
		}
		let madeCopy = (try? String(contentsOf: madeCopyFile, encoding: .utf8)).map {
			URL(filePath: $0, directoryHint: .isDirectory)
		}
		let copy = try madeCopy ?? copy()
		let node = copy.appending(path: "node/bin/node").path(percentEncoded: false)
		let p4 = copy.appending(path: "p4/node_modules/@earendil-works/p4/dist/p4.js").path(percentEncoded: false)
		if FileManager.default.fileExists(atPath: node) {
			let stop = runTool(node, [p4, "stop", "--dir", data])
			guard ["stopped", "killed", "not running"].contains(stop.output) else {
				throw Failure(
					description: "the Pi on \(data) did not stop (\(stop.output)); kept its runtime \(copy.path)")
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
			guard fields.count == 2, ["pid", "supervisor"].contains(fields[0]), let pid = pid_t(fields[1]) else {
				continue
			}
			guard path(of: pid) == URL(filePath: node).resolvingSymlinksInPath().path(percentEncoded: false) else {
				throw Failure(
					description: "the \(fields[0]) (\(pid)) runs \(path(of: pid) ?? "nothing"), not the copy's Node")
			}
			if fields[0] == "pid" { server = pid }
		}
		guard let server, status.output.contains("supervisor") else {
			throw Failure(description: "p4 status: \(status.output)")
		}
		return server
	}

	/// Opens a new instance of the app on the data directory through Launch Services; its process, as Launch
	/// Services gives it.
	///
	/// The launch is written into the state first, and not asked for when that fails.
	func open() throws -> pid_t {
		try record("launch")
		let configuration = NSWorkspace.OpenConfiguration()
		configuration.createsNewApplicationInstance = true
		configuration.arguments = ["-PiDataDirectory", data, "-ApplePersistenceIgnoreState", "YES"]
		let opened = Opened()
		NSWorkspace.shared.openApplication(at: app, configuration: configuration) { running, error in
			opened.answer(
				running.map { .success($0.processIdentifier) } ?? .failure(error ?? Failure(description: "no instance"))
			)
		}
		let pid: pid_t
		do {
			pid = try opened.result(within: 30)
		} catch let failure as LaunchFailed {
			// Launch Services said no: nothing will come of this launch.
			try record("failed")
			throw failure
		}
		// Not recorded, it is still this run's: `clean` finds it by its data directory.
		try record("pid \(pid)")
		return pid
	}

	/// Appends `line` to the state's record of the launches.
	func record(_ line: String) throws {
		let handle = try FileHandle(forWritingTo: launchesFile)
		defer { try? handle.close() }
		try handle.seekToEnd()
		try handle.write(contentsOf: Data("\(line)\n".utf8))
	}

	/// This run's instances: the processes that run the app's executable with this run's data directory.
	func instances() -> [pid_t] {
		let executable = app.appending(path: "Contents/MacOS/Pi").resolvingSymlinksInPath().path(percentEncoded: false)
		var pids = [pid_t](repeating: 0, count: 16384)
		let count = Int(proc_listallpids(&pids, Int32(pids.count * MemoryLayout<pid_t>.size)))
		return pids.prefix(max(count, 0)).filter { pid in
			guard pid > 0, path(of: pid) == executable, let arguments = arguments(of: pid) else { return false }
			return zip(arguments, arguments.dropFirst()).contains { $0 == "-PiDataDirectory" && $1 == data }
		}
	}
}

/// The answer of Launch Services to an open, which comes on another queue.
final class Opened: @unchecked Sendable {
	private let done = DispatchSemaphore(value: 0)
	private var answered: Result<pid_t, any Error>?

	func answer(_ result: Result<pid_t, any Error>) {
		answered = result
		done.signal()
	}

	/// The pid; `LaunchFailed` when Launch Services answered with an error, `Failure` when it did not answer in time.
	func result(within seconds: Double) throws -> pid_t {
		guard done.wait(timeout: .now() + seconds) == .success, let answered else {
			throw Failure(description: "the app did not open within \(Int(seconds)) s")
		}
		do {
			return try answered.get()
		} catch {
			throw LaunchFailed(description: "the app did not open: \(error)")
		}
	}
}

/// Launch Services answered a launch with an error.
struct LaunchFailed: Error, CustomStringConvertible {
	let description: String
}

/// The arguments `pid` runs with, its executable's path first (`KERN_PROCARGS2`); nil for a process this user may not
/// read.
func arguments(of pid: pid_t) -> [String]? {
	var size = 0
	var name: [Int32] = [CTL_KERN, KERN_PROCARGS2, pid]
	guard sysctl(&name, 3, nil, &size, nil, 0) == 0, size > 4 else { return nil }
	var buffer = [UInt8](repeating: 0, count: size)
	guard sysctl(&name, 3, &buffer, &size, nil, 0) == 0, size > 4 else { return nil }
	// argc, the executable's path, its padding, then argc strings, each ended by a NUL.
	let count = buffer.withUnsafeBytes { $0.load(as: Int32.self) }
	var strings = buffer[4..<size].split(separator: 0, omittingEmptySubsequences: true).map {
		String(decoding: $0, as: UTF8.self)
	}
	guard strings.count > Int(count) else { return nil }
	strings.removeFirst()
	return Array(strings.prefix(Int(count)))
}

/// Asks the app instance `pid` to quit and waits until it is gone; killed after 30 s.
func quit(_ pid: pid_t) throws {
	kill(pid, SIGTERM)
	if (try? waitFor("the app gone", seconds: 30) { gone(pid) ? true : nil }) != nil { return }
	kill(pid, SIGKILL)
	try waitFor("the app killed", seconds: 10) { gone(pid) ? true : nil }
}

/// Whether `pid` ended.
func gone(_ pid: pid_t) -> Bool {
	kill(pid, 0) != 0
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
				let time = (entry["timestamp"] as? String).flatMap {
					self.formatter.date(from: String($0.prefix(23)) + "Z")
				}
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
	return (
		process.terminationStatus,
		String(decoding: output, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
	)
}
