// Measures the app as ERNDL-1084 decided ("How it is measured", owner 2026-11-28): one idle window's memory and the
// time from start to the page on screen, on two pages under the same conditions: the stand-in page (a stand-in Pi
// serving the host bridge's shared stand-in page, a top bar and its values: the app's own budget; until ERNDL-1474 a
// blank page with only the bridge's handshake inline, so earlier measurements of it are not directly comparable) and
// p4's page (p4's budget is its total minus the stand-in page's). Memory is phys_footprint (what Xcode's gauge and
// Activity Monitor show), summed over the app's process and the WebKit processes it started (found by their responsible
// process), read with `footprint` once settled: at least 30 s after launch and every process within 0.25 MiB of its
// sample 4 s before. The page processes' footprint categories explain the difference between the pages. The time is
// from the process's start to the app's log line "window: shown" (PiWindowModel.swift). Each page: a first launch,
// whose time is printed apart and counts for no median, then `runs` launches; medians and ranges. The stand-in page's
// first launch is a cold start when the run follows a restart; p4's page comes after it, with WebKit's processes and
// the app's files in memory already. The window has its default size, checked: the saved frames are removed before each
// launch and put back at the end. Release build, windowed. Run by scripts/measure.sh, which starts the two Pis; a run
// that goes wrong (the app gone, memory never settled) stops the measurement.
//
//   swift scripts/measure.swift <Pi.app> <stand-in Pi's data directory> <p4's data directory> [runs]

import AppKit
import CoreGraphics
import Darwin
import Foundation

@_silgen_name("responsibility_get_pid_responsible_for_pid")
func responsibleProcess(_ pid: pid_t) -> pid_t

let arguments = CommandLine.arguments
let runs = arguments.count > 4 ? Int(arguments[4]) : 5
guard arguments.count == 4 || arguments.count == 5, let runs, runs > 0 else {
	FileHandle.standardError.write(Data("usage: swift measure.swift <Pi.app> <stand-in Pi> <p4 Pi> [runs > 0]\n".utf8))
	exit(2)
}
let app = URL(filePath: arguments[1])
let pages = [("stand-in page", arguments[2]), ("p4's page", arguments[3])]
let mib = 1024.0 * 1024.0
// Nothing changed in the app's preferences until its frames are read (Astra, review round 25).
guard let savedFrame = SavedFrame() else {
	FileHandle.standardError.write(Data("measurement stopped: the app's saved window frames could not be read\n".utf8))
	exit(1)
}
let launched = Launched()

// Ctrl-C or a kill quits the app it launched and puts the saved frame back.
signal(SIGINT, SIG_IGN)
signal(SIGTERM, SIG_IGN)
let interrupts = [SIGINT, SIGTERM].map { signalNumber in
	let source = DispatchSource.makeSignalSource(signal: signalNumber, queue: .global())
	source.setEventHandler {
		// No launch from now on; one under way is waited for (Astra, review rounds 27 and 28: else it stayed).
		if let pid = launched.interrupt() {
			kill(pid, SIGTERM)
			_ = try? waitFor("the app gone", seconds: 20) { kill(pid, 0) != 0 ? true : nil }
		}
		savedFrame.restore()
		exit(130)
	}
	source.resume()
	return source
}

/// One launch's settled numbers.
struct Run {
	/// Seconds from the process's start to "window: shown".
	var ready: Double
	/// Footprint in bytes by process kind: app, WebContent, GPU, Networking.
	var kinds: [String: Double]
	/// The page processes' footprint by category, in bytes.
	var categories: [String: Double]
	var total: Double { kinds.values.reduce(0, +) }
}

/// Why the measurement stopped.
struct Failure: Error, CustomStringConvertible {
	let description: String
}

print(machine())
var results: [String: [Run]] = [:]
do {
	for (name, directory) in pages {
		let first = try launchAndMeasure(directory, settle: false)
		print(String(format: "%@, first launch: ready %.2f s", name, first.ready))
		var measured: [Run] = []
		for index in 1...runs {
			let run = try launchAndMeasure(directory, settle: true)
			measured.append(run)
			print(String(format: "%@ #%d: ready %.2f s, total %.1f MiB", name, index, run.ready, run.total / mib))
		}
		results[name] = measured
	}
} catch {
	savedFrame.restore()
	FileHandle.standardError.write(Data("measurement stopped: \(error)\n".utf8))
	exit(1)
}
guard savedFrame.restore() else { exit(1) }
report(results)

/// Launches the app on the Pi in `directory`, waits for the page on screen, then (when `settle`) for settled memory;
/// quits it.
func launchAndMeasure(_ directory: String, settle: Bool) throws -> Run {
	let log = try LogLines()
	defer { log.stop() }
	try savedFrame.remove()
	let pid = try launched.launch { try openInstance(on: directory) }
	defer { quit(pid) }
	let started = try startTime(of: pid)
	let shown = try waitFor("window: shown", seconds: 60) { () -> Double? in
		if kill(pid, 0) != 0 { return .nan }
		return log.time(of: "window: shown", in: pid)
	}
	guard !shown.isNaN else { throw Failure(description: "the app ended before its page was on screen") }
	// The default size, as the issue measures it: a frame saved under a key not taken away would change it.
	let size = windowSize(of: pid)
	guard size == CGSize(width: 1100, height: 720) else {
		throw Failure(
			description: "the window is \(size.map { "\($0.width) × \($0.height)" } ?? "not on screen"), not 1100 × 720"
		)
	}
	let ready = shown - started
	guard settle else { return Run(ready: ready, kinds: [:], categories: [:]) }
	var previous: [pid_t: Double] = [:]
	let since = Date()
	while Date().timeIntervalSince(since) <= 300 {
		Thread.sleep(forTimeInterval: 4)
		guard kill(pid, 0) == 0 else { throw Failure(description: "the app ended while its memory settled") }
		let family = family(of: pid)
		// A sample counts only when footprint read the app and its page processes.
		guard let sample = footprint(Array(family.keys)), family.allSatisfy({ sample[$0.key] != nil }),
			family.values.contains("WebContent")
		else {
			previous = [:]
			continue
		}
		let current = sample.mapValues(\.total)
		let still =
			!previous.isEmpty && Set(current.keys) == Set(previous.keys)
			&& current.allSatisfy { abs($0.value - (previous[$0.key] ?? 0)) < 0.25 * mib }
		if still && Date().timeIntervalSince(since) >= 30 {
			var kinds: [String: Double] = [:]
			var categories: [String: Double] = [:]
			for (process, kind) in family {
				kinds[kind, default: 0] += current[process] ?? 0
				guard kind == "WebContent" else { continue }
				for (name, bytes) in sample[process]?.categories ?? [:] { categories[name, default: 0] += bytes }
			}
			return Run(ready: ready, kinds: kinds, categories: categories)
		}
		previous = current
	}
	throw Failure(description: "the app's memory did not settle within 300 s")
}

/// The app's process and the WebKit processes it started, by kind; other services it started are not counted.
func family(of app: pid_t) -> [pid_t: String] {
	var family: [pid_t: String] = [app: "app"]
	for pid in pids() where pid != app && responsibleProcess(pid) == app {
		guard let path = path(of: pid) else { continue }
		for kind in ["WebContent", "GPU", "Networking"] where path.contains("com.apple.WebKit.\(kind).xpc") {
			family[pid] = kind
		}
	}
	return family
}

/// Each process's footprint and its categories (dirty and swapped bytes, as footprint counts them); none when
/// footprint failed.
func footprint(_ processes: [pid_t]) -> [pid_t: (total: Double, categories: [String: Double])]? {
	let file = FileManager.default.temporaryDirectory.appending(path: "pi-measure-\(getpid()).json").path(
		percentEncoded: false)
	try? FileManager.default.removeItem(atPath: file)
	// Read once, then gone (Astra, review round 23: each run left its last one behind).
	defer { try? FileManager.default.removeItem(atPath: file) }
	guard
		run("/usr/bin/footprint", ["-f", "bytes", "-j", file] + processes.flatMap { ["-p", String($0)] }).status == 0,
		let data = FileManager.default.contents(atPath: file),
		let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
		let list = json["processes"] as? [[String: Any]]
	else { return nil }
	var result: [pid_t: (Double, [String: Double])] = [:]
	for process in list {
		guard let pid = process["pid"] as? Int, let auxiliary = process["auxiliary"] as? [String: Any],
			let total = auxiliary["phys_footprint"] as? Double
		else { continue }
		var categories: [String: Double] = [:]
		for (name, value) in process["categories"] as? [String: [String: Double]] ?? [:] {
			categories[name] = (value["dirty"] ?? 0) + (value["swapped"] ?? 0)
		}
		result[pid_t(pid)] = (total, categories)
	}
	return result
}

/// Asks the app to quit and waits until it and its WebKit processes are gone; one that stays stops the measurement.
func quit(_ pid: pid_t) {
	kill(pid, SIGTERM)
	guard
		(try? waitFor("the app gone", seconds: 20) { kill(pid, 0) != 0 && family(of: pid).count <= 1 ? true : nil })
			!= nil
	else {
		FileHandle.standardError.write(Data("measurement stopped: the app (pid \(pid)) did not quit\n".utf8))
		savedFrame.restore()
		exit(1)
	}
	launched.ended()
	Thread.sleep(forTimeInterval: 2)
}

/// Opens a new instance of the app on the Pi in `directory`; its process, as Launch Services gives it (Astra, review
/// round 28: a new process of the app's executable may be another's instance).
func openInstance(on directory: String) throws -> pid_t {
	let configuration = NSWorkspace.OpenConfiguration()
	configuration.createsNewApplicationInstance = true
	configuration.arguments = ["-PiDataDirectory", directory, "-ApplePersistenceIgnoreState", "YES"]
	let opened = Opened()
	NSWorkspace.shared.openApplication(at: app, configuration: configuration) { running, error in
		opened.answer(
			running.map { .success($0.processIdentifier) } ?? .failure(error ?? Failure(description: "no instance")))
	}
	return try opened.result(within: 20)
}

/// The answer of Launch Services to an open, which comes on another queue.
final class Opened: @unchecked Sendable {
	private let done = DispatchSemaphore(value: 0)
	private var answered: Result<pid_t, any Error>?

	func answer(_ result: Result<pid_t, any Error>) {
		answered = result
		done.signal()
	}

	func result(within seconds: Double) throws -> pid_t {
		guard done.wait(timeout: .now() + seconds) == .success, let answered else {
			throw Failure(description: "the app did not open within \(Int(seconds)) s")
		}
		return try answered.get()
	}
}

/// The app instance launched last, for an interrupt to quit.
///
/// An interrupt admits no launch after it, and waits for one under way (Astra, review round 28: one that began after an
/// interrupt's look stayed running).
final class Launched: @unchecked Sendable {
	private let condition = NSCondition()
	private var launching = false
	private var interrupted = false
	private var pid: pid_t?

	/// The instance `open` launches, unless the measurement was interrupted.
	func launch(_ open: () throws -> pid_t) throws -> pid_t {
		try condition.withLock {
			guard !interrupted else { throw Failure(description: "interrupted") }
			launching = true
		}
		let opened = Result { try open() }
		condition.withLock {
			launching = false
			pid = try? opened.get()
			condition.broadcast()
		}
		return try opened.get()
	}

	/// The instance quit.
	func ended() {
		condition.withLock { pid = nil }
	}

	/// Admits no launch from now on; the instance running, also one whose launch was under way.
	func interrupt() -> pid_t? {
		condition.withLock {
			interrupted = true
			while launching { condition.wait() }
			return pid
		}
	}
}

/// The window frames the developer's app saved, taken away for each launch (the default size) and put back once:
/// every window's of the app's window group (`NSWindow Frame pi-AppWindow-<n>`) and the single window's of before
/// (`NSWindow Frame pi`; Opus and Astra, review round 24: only that one was, and the first window opened at
/// its saved size).
///
/// None when they cannot be read: then nothing is taken away (Astra, review round 25: a failed read counted as none
/// saved, and the frames were taken away for good).
final class SavedFrame: @unchecked Sendable {
	private static let domain = "com.earendil.pi.dev"
	private let lock = NSLock()
	private let saved: [String: String]
	private var restored = false

	init?() {
		guard let saved = Self.frames() else { return nil }
		self.saved = saved
	}

	/// The saved frames now, by key (none saved: empty); `nil` when the preferences cannot be read.
	private static func frames() -> [String: String]? {
		let export = run("/usr/bin/defaults", ["export", domain, "-"])
		guard export.status == 0,
			let all = try? PropertyListSerialization.propertyList(from: Data(export.output.utf8), format: nil)
				as? [String: Any]
		else { return nil }
		return all.compactMapValues { $0 as? String }.filter { $0.key.hasPrefix("NSWindow Frame pi") }
	}

	/// Takes the saved frames away; nothing once they were put back.
	///
	/// Under the lock `restore` takes: an interrupt's restore on another queue never runs between a frame read here and
	/// its removal (Astra, review round 26: a removal that ended after the restore took the frame away for good).
	func remove() throws {
		try lock.withLock {
			guard !restored else { throw Failure(description: "the saved window frames were put back already") }
			guard let frames = Self.frames() else {
				throw Failure(description: "the app's saved window frames could not be read")
			}
			for key in frames.keys where run("/usr/bin/defaults", ["delete", Self.domain, key]).status != 0 {
				throw Failure(description: "the saved window frame \(key) could not be taken away")
			}
		}
	}

	/// Puts the frames saved at the start back, once, and takes away those the measured app saved; whether it could
	/// (else it says what it could not).
	@discardableResult func restore() -> Bool {
		lock.withLock {
			guard !restored else { return true }
			restored = true
			var failed: [String] = []
			// A failed read leaves the measured app's frames unknown (Opus and Astra, review round 26: it counted as
			// none); the saved ones go back all the same.
			if let now = Self.frames() {
				for key in now.keys.sorted() where saved[key] == nil {
					if run("/usr/bin/defaults", ["delete", Self.domain, key]).status != 0 { failed.append(key) }
				}
			} else {
				failed.append("the frames the measured app saved (they could not be read)")
			}
			for (key, frame) in saved where run("/usr/bin/defaults", ["write", Self.domain, key, frame]).status != 0 {
				failed.append(key)
			}
			guard failed.isEmpty else {
				let keys = failed.joined(separator: ", ")
				FileHandle.standardError.write(Data("the saved window frames could not be put back: \(keys)\n".utf8))
				return false
			}
			return true
		}
	}
}

/// The size on screen of the window of `pid`, if it has one.
func windowSize(of pid: pid_t) -> CGSize? {
	let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
	let window = windows.first {
		($0[kCGWindowOwnerPID as String] as? Int) == Int(pid) && ($0[kCGWindowLayer as String] as? Int) == 0
	}
	guard let bounds = window?[kCGWindowBounds as String] as? NSDictionary else { return nil }
	return CGRect(dictionaryRepresentation: bounds as CFDictionary)?.size
}

/// The system log's lines of the app's window, read while it runs.
final class LogLines: @unchecked Sendable {
	private let process = Process()
	private let lock = NSLock()
	private var lines: [[String: Any]] = []
	/// The log's timestamps, with their numeric zone, read in a fixed locale and calendar.
	private let formatter: DateFormatter = {
		let formatter = DateFormatter()
		formatter.locale = Locale(identifier: "en_US_POSIX")
		formatter.calendar = Calendar(identifier: .gregorian)
		formatter.dateFormat = "yyyy-MM-dd HH:mm:ss.SSSSSSZ"
		return formatter
	}()

	init() throws {
		process.executableURL = URL(filePath: "/usr/bin/log")
		process.arguments = [
			"stream", "--style", "ndjson", "--level", "info",
			"--predicate", #"subsystem == "com.earendil.pi" AND category == "window""#,
		]
		let pipe = Pipe()
		process.standardOutput = pipe
		var buffer = Data()
		pipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
			buffer.append(handle.availableData)
			while let end = buffer.firstIndex(of: UInt8(ascii: "\n")) {
				let line = buffer[..<end]
				buffer.removeSubrange(...end)
				if let entry = try? JSONSerialization.jsonObject(with: line) as? [String: Any] {
					self?.lock.withLock { self?.lines.append(entry) }
				}
			}
		}
		try process.run()
		// `log stream` reports from when it is attached: give it a moment.
		Thread.sleep(forTimeInterval: 1)
	}

	/// When `message` was logged by `pid`, as seconds since 1970, if it was.
	func time(of message: String, in pid: pid_t) -> Double? {
		lock.withLock {
			lines.first { ($0["processID"] as? Int) == Int(pid) && ($0["eventMessage"] as? String) == message }
		}.flatMap { ($0["timestamp"] as? String).flatMap(formatter.date(from:))?.timeIntervalSince1970 }
	}

	func stop() {
		process.terminate()
	}
}

/// When `pid` started, as seconds since 1970.
func startTime(of pid: pid_t) throws -> Double {
	var info = proc_bsdinfo()
	let size = Int32(MemoryLayout<proc_bsdinfo>.size)
	guard proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, size) == size, info.pbi_start_tvsec > 0 else {
		throw Failure(description: "the app (pid \(pid)) ended before its start time was read")
	}
	return Double(info.pbi_start_tvsec) + Double(info.pbi_start_tvusec) / 1_000_000
}

func pids() -> [pid_t] {
	let count = proc_listallpids(nil, 0)
	var list = [pid_t](repeating: 0, count: Int(count) + 64)
	let found = proc_listallpids(&list, Int32(list.count * MemoryLayout<pid_t>.size))
	return Array(list.prefix(Int(found)))
}

func path(of pid: pid_t) -> String? {
	var buffer = [CChar](repeating: 0, count: 4096)
	guard proc_pidpath(pid, &buffer, UInt32(buffer.count)) > 0 else { return nil }
	return URL(filePath: String(cString: buffer)).resolvingSymlinksInPath().path(percentEncoded: false)
}

/// Asks `value` every 0.1 s until it gives one, for up to `seconds`.
func waitFor<T>(_ what: String, seconds: Double, _ value: () -> T?) throws -> T {
	let deadline = Date().addingTimeInterval(seconds)
	while Date() < deadline {
		if let found = value() { return found }
		Thread.sleep(forTimeInterval: 0.1)
	}
	throw Failure(description: "not within \(Int(seconds)) s: \(what)")
}

/// Runs `tool` and waits for it: its exit status and what it printed.
@discardableResult
func run(_ tool: String, _ arguments: [String]) -> (status: Int32, output: String) {
	let process = Process()
	process.executableURL = URL(filePath: tool)
	process.arguments = arguments
	let pipe = Pipe()
	process.standardOutput = pipe
	process.standardError = FileHandle.nullDevice
	guard (try? process.run()) != nil else { return (-1, "") }
	let data = pipe.fileHandleForReading.readDataToEndOfFile()
	process.waitUntilExit()
	return (
		process.terminationStatus, String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
	)
}

/// The Mac, macOS and WebKit the numbers are from.
func machine() -> String {
	let webKit = run(
		"/usr/bin/defaults", ["read", "/System/Library/Frameworks/WebKit.framework/Resources/Info", "CFBundleVersion"]
	).output
	let memory = (Double(run("/usr/sbin/sysctl", ["-n", "hw.memsize"]).output) ?? 0) / 1_073_741_824
	return "Mac: \(run("/usr/sbin/sysctl", ["-n", "machdep.cpu.brand_string"]).output), \(Int(memory)) GB; macOS "
		+ "\(run("/usr/bin/sw_vers", ["-productVersion"]).output) "
		+ "(\(run("/usr/bin/sw_vers", ["-buildVersion"]).output)); "
		+ "WebKit \(webKit); \(runs) launches per page after one to warm up; "
		+ "\(Date().formatted(date: .numeric, time: .shortened))"
}

/// The medians and ranges, p4's page's budget, and the page processes' categories that differ most.
func report(_ results: [String: [Run]]) {
	func median(_ values: [Double]) -> Double {
		let sorted = values.sorted()
		return sorted.count % 2 == 1
			? sorted[sorted.count / 2] : (sorted[sorted.count / 2 - 1] + sorted[sorted.count / 2]) / 2
	}
	func cell(_ values: [Double], _ scale: Double, _ digits: Int) -> String {
		let format = "%.\(digits)f"
		return
			"\(String(format: format, median(values) / scale)) "
			+ "(\(String(format: format, values.min()! / scale))–\(String(format: format, values.max()! / scale)))"
	}
	print(
		"\n| Page | Ready (s) | Total (MiB) | App | WebContent | GPU | Networking |\n"
			+ "| --- | --- | --- | --- | --- | --- | --- |"
	)
	for (name, _) in pages {
		let measured = results[name]!
		let kinds = ["app", "WebContent", "GPU", "Networking"].map { kind in
			cell(measured.map { $0.kinds[kind] ?? 0 }, mib, 1)
		}
		print(
			"| \(name) | \(cell(measured.map(\.ready), 1, 2)) | \(cell(measured.map(\.total), mib, 1)) | "
				+ "\(kinds.joined(separator: " | ")) |"
		)
	}
	let blank = results[pages[0].0]!
	let page = results[pages[1].0]!
	print(
		String(
			format: "\nThe app's budget (stand-in page): %.1f MiB. p4's page: %.1f MiB more.",
			median(blank.map(\.total)) / mib,
			(median(page.map(\.total)) - median(blank.map(\.total))) / mib))
	print(
		"\nThe page processes by category (MiB, medians), the largest differences:\n"
			+ "| Category | Stand-in page | p4's page | Difference |\n| --- | --- | --- | --- |"
	)
	let names = Set(blank.flatMap(\.categories.keys)).union(page.flatMap(\.categories.keys))
	let rows = names.map { name in
		(name, median(blank.map { $0.categories[name] ?? 0 }), median(page.map { $0.categories[name] ?? 0 }))
	}.sorted { abs($0.2 - $0.1) > abs($1.2 - $1.1) }
	for (name, a, b) in rows.prefix(8) {
		print(String(format: "| %@ | %.1f | %.1f | %+.1f |", name, a / mib, b / mib, (b - a) / mib))
	}
}
