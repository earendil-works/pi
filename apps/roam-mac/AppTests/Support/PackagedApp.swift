import AppKit
import Foundation
import Synchronization
import XCTest

/// The packaged app (`build/Pi Roam Dev.app`, else the one `PI_APP` names) in a home of its own, and the Pi it starts
/// there, which end with the test runner.
///
/// The home is a short root `/private/tmp/pi-roam-app-XXXX`, as a socket's path has at most 103 bytes. The app is
/// launched with `CFFIXED_USER_HOME` set to it, so its runtime copy, its WebKit data and its default Pi go there: every
/// Pi Roam the app runs gets its home folder as `HOME`, so its `pi-roam start` starts the default Pi of the root, never
/// the person's, its data, config, log and cache in the root: the dev app's in one directory
/// (`<root>/Library/Application Support/Pi Dev/pis/default`, `pi-roam --dir`), the public app's where Pi Roam keeps
/// its own (`<root>/Library/Application Support/Pi/pis/default`, `<root>/.config/pi/server/default`,
/// `<root>/Library/Logs/Pi/pis/default`, `<root>/Library/Caches/Pi/pis/default`).
/// Its config, written before the first launch, gives it a free port of its own: a default Pi keeps 8799 otherwise,
/// which the person's own default Pi listens on. The root is `/tmp`'s real path because `proc_pidpath` gives a
/// process's executable by its real path, which `server()` compares. The app names the root without `/private`
/// (Foundation drops it from the home folder): what it runs from the copy (`pi-roam start`, `pi-roam list`, Node's
/// first run) has `/tmp/…` as its first argument; what those start (the Pi's supervisor, server and workers, esbuild)
/// and the test's own `pi-roam status` have `/private/tmp/…`.
///
/// A bash wrapper whose stdin the runner holds ends them: when the runner closes the pipe or ends in any way, SIGKILL
/// included, the wrapper kills the root's own processes and removes the root. Those are the processes whose first
/// argument is a path in the root, with or without `/private`, and the app under test's executable launched with
/// `-PiTestRoot <root>`, an argument the app ignores that marks it as this root's; a person's `tail -f <root>/…` or a
/// debugger is left alone.
@MainActor
final class PackagedApp {
	/// The home `application()` launches in, holding the Pi's data directory.
	let root: URL
	private let wrapper: Process
	private let input: Pipe
	/// The app under test.
	private let url: URL
	/// Its executable's real path, as the process runs it.
	private let executable: URL
	/// Its bundle id.
	private let id: String
	/// Where it keeps its Pis.
	private let place: Place
	/// The person's choices of the Pis switched on, as they were: put back at the end, as the app keeps its user
	/// defaults in its real domain, not the root (a pick of a stopped Pi switches it on, `LocalPis.swift`).
	private let choices: CFPropertyList?

	private init(root: URL, wrapper: Process, input: Pipe, url: URL, executable: URL, id: String, place: Place) {
		self.root = root
		self.wrapper = wrapper
		self.input = input
		self.url = url
		self.executable = executable
		self.id = id
		self.place = place
		CFPreferencesAppSynchronize(id as CFString)
		choices = CFPreferencesCopyAppValue(Self.choicesKey as CFString, id as CFString)
	}

	/// The app's user default of the Pis switched on.
	private static let choicesKey = "pisSwitchedOn"

	/// A new root (private to this user, as `mkdtemp` makes it), and the wrapper that removes it.
	///
	/// - Throws: `Failure` when the app under test has no executable or bundle id, the runner is sandboxed, or the root
	///   or the wrapper cannot be made.
	static func make() throws -> PackagedApp {
		// `PI_APP` (to xcodebuild: `TEST_RUNNER_PI_APP`), else this checkout's `build/Pi Roam Dev.app`, the dev
		// variant's, which scripts/package-app.sh builds by default.
		let url = URL(
			filePath: ProcessInfo.processInfo.environment["PI_APP"]
				?? URL(filePath: #filePath).appending(path: "../../../build/Pi Roam Dev.app").standardized.path,
			directoryHint: .isDirectory)
		// Either variant: its executable and bundle id read from the bundle.
		guard let bundle = Bundle(url: url), let appExecutable = bundle.executableURL else {
			throw Failure("no app with an executable at \(url.path)")
		}
		guard let executable = realPath(appExecutable) else {
			let reason = String(cString: strerror(errno))
			throw Failure("no app executable at \(appExecutable.path): \(reason)")
		}
		guard let id = bundle.bundleIdentifier else { throw Failure("no bundle id in \(url.path)") }
		guard let folder = bundle.object(forInfoDictionaryKey: "PiAppFolder") as? String, !folder.isEmpty else {
			throw Failure("no PiAppFolder in \(url.path)")
		}
		var template = Array("/private/tmp/pi-roam-app-XXXX".utf8CString)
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
		wrapper.arguments = ["-c", wrapperScript, "pi-roam-app", root.path, executable.path]
		wrapper.standardInput = input
		do {
			try wrapper.run()
		} catch {
			// No wrapper to remove the root.
			try? FileManager.default.removeItem(at: root)
			throw error
		}
		print("pi-roam-app wrapper \(wrapper.processIdentifier) in \(root.path)")
		let packaged = PackagedApp(
			root: root, wrapper: wrapper, input: input, url: url, executable: executable, id: id,
			place: Place(folder: folder))
		do {
			try packaged.keepFreePort()
		} catch {
			_ = packaged.end()
			throw error
		}
		return packaged
	}

	/// The wrapper, run as `bash -c <script> pi-roam-app <root> <app's executable>`; exits 1 when a process of the root
	/// or the root itself is left, 2 when `pgrep` could not tell (the root is kept: its processes may still run), 3 when
	/// a launch under way never brought its app (the root is kept: the app may still come).
	///
	/// It kills until a round finds none (a supervisor may start a server meanwhile), for 10 s at most. While
	/// `<root>/launching` is there, `app.launch()` was under way: its app may still come, so the wrapper sweeps until it
	/// came and was killed, for 120 s at most, longer than XCUIAutomation waits for a launch. npm leaves read-only
	/// folders (0555), which are made writable for the removal.
	private static let wrapperScript = #"""
		root=$1 launching=$1/launching
		quote() { printf '%s' "$1" | sed -E 's/[].*^$+?(){}|\\[]/\\&/g'; }
		pi="^(/private)?$(quote "${root#/private}")/"
		app="^$(quote "$2")( .*)? -PiTestRoot $(quote "$root")( |$)"
		exec >/dev/null 2>&1
		cat
		limit=10
		[ -e "$launching" ] && limit=120
		SECONDS=0
		while [ $SECONDS -lt $limit ]; do
			killed=no
			pkill -KILL -U "$UID" -f -- "$pi" && killed=yes
			pkill -KILL -U "$UID" -f -- "$app" && killed=yes && rm -f "$launching"
			[ $killed = no ] && [ ! -e "$launching" ] && break
			sleep 0.1
		done
		pgrep -U "$UID" -f -- "$pi|$app"
		case $? in
		0) exit 1 ;;
		1) ;;
		*) exit 2 ;;
		esac
		[ ! -e "$launching" ] || exit 3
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
		// The question whether to keep the Pi servers running stopped, as a person's answer would: ⌘Q quits at once,
		// the Pis kept running (no answer kept), and no answer registers the app as a login item.
		app.launchArguments = [
			"-PiTestRoot", root.path, "-ApplePersistenceIgnoreState", "YES", "-askToKeepPiRunning", "NO",
		]
		return app
	}

	/// Removes the web data of the app's launches before (WebKit's data, and the app's URL cache and HTTP storage
	/// where a launch made them: WebKit and Sparkle's CFNetwork may, a build without a feed has no Sparkle), so its next
	/// launch finds none of it; its Pi, its runtime copy and the Pi's own cache and logs stay.
	///
	/// Each folder is moved aside within the root first, then removed: WebKit's helpers may still write there after the
	/// app ended. No WebKit data fails: the app kept its web data elsewhere than in the root, its home.
	func removeWebData() throws {
		try removeAside("Library/WebKit")
		for path in ["Library/Caches/\(id)", "Library/HTTPStorages/\(id)"] {
			do {
				try removeAside(path)
			} catch CocoaError.fileNoSuchFile {
				continue
			}
		}
	}

	/// Moves the root's folder `path` aside within the root, then removes it.
	private func removeAside(_ path: String) throws {
		let aside = root.appending(path: "removed-\(UUID().uuidString)", directoryHint: .isDirectory)
		try FileManager.default.moveItem(at: root.appending(path: path, directoryHint: .isDirectory), to: aside)
		try FileManager.default.removeItem(at: aside)
	}

	/// Makes a Pi of the root named `name` that started once and is stopped, as Pi Roam left it: its data directory
	/// with the `server/` folder a start makes (Pi Roam lists a stopped Pi only once it started) and its config, a free
	/// port of its own in it.
	func stoppedPi(_ name: String) throws {
		let data = dataDirectory(of: name).appending(path: "server", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(
			at: data, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
		try keepFreePort(of: name)
	}

	/// Writes the config of the Pi `name` (the default Pi unless given) in the root with a free port of 127.0.0.1:
	/// else the public app's default Pi would keep Pi Roam's 8799, the person's own default Pi's (a Pi with `--dir`
	/// takes a free one by itself).
	private func keepFreePort(of name: String = "default") throws {
		let config =
			switch place {
			case .standard: root.appending(path: ".config/pi/server/\(name)", directoryHint: .isDirectory)
			case .folder: dataDirectory(of: name)
			}
		try FileManager.default.createDirectory(
			at: config, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
		// Private, as Pi Roam writes it.
		let file = config.appending(path: "pi.json").path
		let contents = Data(#"{"port":\#(try Self.freePort())}"#.utf8)
		guard FileManager.default.createFile(atPath: file, contents: contents, attributes: [.posixPermissions: 0o600])
		else { throw Failure("could not write \(file): \(String(cString: strerror(errno)))") }
	}

	/// A port of 127.0.0.1 free now: the one the system binds for port 0, the socket closed again.
	private static func freePort() throws -> Int {
		let fd = socket(AF_INET, SOCK_STREAM, 0)
		guard fd >= 0 else { throw Failure("no socket: \(String(cString: strerror(errno)))") }
		defer { close(fd) }
		var address = sockaddr_in()
		address.sin_family = sa_family_t(AF_INET)
		address.sin_addr.s_addr = inet_addr("127.0.0.1")
		var size = socklen_t(MemoryLayout<sockaddr_in>.size)
		let bound = withUnsafeMutablePointer(to: &address) {
			$0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
				bind(fd, $0, size) == 0 && getsockname(fd, $0, &size) == 0
			}
		}
		let port = Int(UInt16(bigEndian: address.sin_port))
		guard bound, port > 0 else { throw Failure("no free port: \(String(cString: strerror(errno)))") }
		return port
	}

	/// Launches `app` once no other app with its bundle id runs, and returns its instance's pid.
	///
	/// Another one would be ended by the launch when it is at the same path, and else make the launch fail after a
	/// minute and a half ("does not have a process ID"). `<root>/launching` tells the wrapper while `app.launch()` is
	/// under way.
	///
	/// - Throws: `Failure` naming the others, unless exactly one instance runs afterwards, or when it runs another
	///   executable than the app under test's.
	func launch(_ app: XCUIApplication) throws -> pid_t {
		let others = Self.running(id)
		guard others.isEmpty else {
			let named = others.map { "\($0.processIdentifier) \($0.bundleURL?.path ?? "?")" }
			throw Failure("quit the other \(id) apps first: \(named.joined(separator: ", "))")
		}
		let launching = root.appending(path: "launching")
		try Data().write(to: launching)
		app.launch()
		// Launched: from here the wrapper's sweep finds the app, or it ended.
		try FileManager.default.removeItem(at: launching)
		// The list follows launches on the main run loop, which the wait runs.
		let found = XCTNSPredicateExpectation(
			predicate: NSPredicate { [id] _, _ in Self.running(id).count == 1 }, object: nil)
		_ = XCTWaiter.wait(for: [found], timeout: 10)
		let launched = Self.running(id)
		guard launched.count == 1 else { throw Failure("\(launched.count) instances of \(id) after the launch") }
		guard let running = launched[0].executableURL, realPath(running) == executable else {
			throw Failure(
				"the instance of \(id) runs \(launched[0].executableURL?.path ?? "?"), not \(executable.path)")
		}
		return launched[0].processIdentifier
	}

	/// The apps running with bundle id `id`; not one that ended, which the list can still show after a quit.
	private nonisolated static func running(_ id: String) -> [NSRunningApplication] {
		NSRunningApplication.runningApplications(withBundleIdentifier: id).filter { kill($0.processIdentifier, 0) == 0 }
	}

	/// The server pid of the root's Pi `name` (the default Pi unless given), once both it and its supervisor run the
	/// Node of the runtime copy in the root.
	///
	/// - Throws: `Failure` when there is no copy, `pi-roam status` fails or names no supervisor, or one of them runs
	///   another executable; `Process.run()`'s error when the copy's Node does not start.
	func server(of name: String = "default") throws -> pid_t {
		let runtime = root.appending(
			path: "Library/Application Support/\(place.folder)/runtime", directoryHint: .isDirectory)
		let keys = (try? FileManager.default.contentsOfDirectory(atPath: runtime.path)) ?? []
		guard let key = keys.first(where: { !$0.hasPrefix(".") }) else {
			throw Failure("no runtime copy in \(root.path)")
		}
		let copy = runtime.appending(path: key, directoryHint: .isDirectory)
		let node = copy.appending(path: "node/bin/node")
		let status = Process()
		status.executableURL = node
		// The root's Pi, as the app's Pi Roam finds it.
		status.arguments =
			[copy.appending(path: "pi-roam/node_modules/@earendil-works/pi-roam/dist/pi-roam.js").path, "status"]
			+ naming(name)
		status.environment = ["HOME": root.path, "PATH": "/usr/bin:/bin:/usr/sbin:/sbin"]
		let pipe = Pipe()
		status.standardOutput = pipe
		status.standardError = pipe
		try status.run()
		let output = String(decoding: pipe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
		status.waitUntilExit()
		guard status.terminationStatus == 0 else { throw Failure("pi-roam status: \(output)") }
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
		guard let server = pids["pid"], pids["supervisor"] != nil else { throw Failure("pi-roam status: \(output)") }
		return server
	}

	/// The Pi's server log, if it wrote one: in its state directory, the data directory with `--dir`.
	var serverLog: String? {
		let state =
			switch place {
			case .standard: root.appending(path: "Library/Logs/Pi/pis/default", directoryHint: .isDirectory)
			case .folder: dataDirectory(of: "default")
			}
		return try? String(contentsOf: state.appending(path: "logs/server.log"), encoding: .utf8)
	}

	/// Where the app under test keeps its Pis, as PiKit's `Pi.Place` reads its `PiAppFolder`.
	///
	/// Pi Roam's own place for `Pi` (the public app's), else each Pi in a directory of its own in that folder's `pis`
	/// (the dev app's, `pi-roam --dir`). The test targets share no file with PiKit.
	enum Place {
		/// Pi Roam's own, by name.
		case standard
		/// In the folder of that name in Application Support.
		case folder(String)

		/// The place of the app with the folder `folder` in Application Support.
		init(folder: String) {
			self = folder == "Pi" ? .standard : .folder(folder)
		}

		/// The app's folder in Application Support.
		var folder: String {
			switch self {
			case .standard: "Pi"
			case .folder(let folder): folder
			}
		}
	}

	/// The data directory of the root's Pi `name`, where the app keeps it.
	private func dataDirectory(of name: String) -> URL {
		root.appending(path: "Library/Application Support/\(place.folder)/pis/\(name)", directoryHint: .isDirectory)
	}

	/// The arguments that name the root's Pi `name` to pi-roam, as the app names it.
	private func naming(_ name: String) -> [String] {
		switch place {
		case .standard: name == "default" ? [] : ["--pi", name]
		case .folder: ["--dir", dataDirectory(of: name).path(percentEncoded: false)]
		}
	}

	/// Ends every process of the root and returns once the wrapper removed it, the person's choices put back; what is
	/// left, if anything.
	func end() -> String? {
		try? input.fileHandleForWriting.close()
		wrapper.waitUntilExit()
		// Once the app is gone: it writes no more.
		CFPreferencesSetAppValue(Self.choicesKey as CFString, choices, id as CFString)
		CFPreferencesAppSynchronize(id as CFString)
		switch wrapper.terminationStatus {
		case 0: return nil
		case 2: return "the wrapper could not look for the processes of \(root.path) (pgrep failed): kept it"
		case 3: return "the app of a launch under way never came within 120 s: kept \(root.path)"
		default: return "the wrapper left a process of \(root.path) or the root itself"
		}
	}

	/// Why the test cannot run the app.
	struct Failure: Error, CustomStringConvertible {
		let description: String

		init(_ description: String) { self.description = description }
	}
}

extension XCUIApplication {
	/// Whether the app shows Pi Roam's page within `seconds` (in the accessibility tree only once the cover went).
	func showsPage(within seconds: TimeInterval) -> Bool {
		windows.firstMatch.webViews["Pi Roam"].waitForExistence(timeout: seconds)
	}
}

/// The real path of `url`, `/private` and all, as Launch Services and `proc_pidpath` give an executable's path;
/// nil, with `errno` saying why, for a path that cannot be resolved.
private func realPath(_ url: URL) -> URL? {
	guard let path = Darwin.realpath(url.path, nil) else { return nil }
	defer { free(path) }
	return URL(filePath: String(cString: path))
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
			#"subsystem == "com.earendil.pi-roam" AND (category == "window" OR category == "local-pi")"#,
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
