import Foundation
import Synchronization
import XCTest

/// Pi Roam servers from this checkout, one per Pi, in a home of their own, which end with the test runner.
///
/// Each runs `apps/roam`'s source (`src/bin.ts`) under one bash wrapper whose stdin the runner holds. When the runner
/// ends in any way, SIGKILL included, the pipe ends: the wrapper sends the servers the SIGTERM they close on, kills
/// those still running 30 s later, and removes their home. That home is a short root under /tmp, as a socket's
/// path has at most 103 bytes. The app under test is the dev app, whose Pis are each in a directory of its own in its
/// folder (`pi-roam --dir`, README's "Variants"): so a Pi named `name` runs as
/// `--dir <root>/Library/Application Support/Pi Dev/pis/<name>` (`pis`), where the app finds the default one when
/// launched with `CFFIXED_USER_HOME` set to the root.
@MainActor
final class PiRoam {
	/// The home the Pis run in, removed once they ended.
	let root: URL
	private let wrapper: Process
	private let input: Pipe

	private init(root: URL, wrapper: Process, input: Pipe) {
		self.root = root
		self.wrapper = wrapper
		self.input = input
	}

	/// The dev app's folder in Application Support (its `PiAppFolder`, `Pi Dev`).
	static let appFolder =
		Bundle(url: Bundle.main.bundleURL.deletingLastPathComponent().appending(path: "Pi Roam Dev.app"))?
		.object(forInfoDictionaryKey: "PiAppFolder") as? String ?? "Pi Dev"

	/// The folder of the Pis' directories in the home `root`, as the dev app keeps them.
	static func pis(in root: URL) -> URL {
		root.appending(path: "Library/Application Support/\(appFolder)/pis", directoryHint: .isDirectory)
	}

	/// How long the Pis have to print their port lines, over both tries.
	private static let startLimit: Duration = .seconds(120)

	/// Starts a server for each of the Pis named `pis` and waits until each listens: it printed its port line.
	///
	/// Tries twice, as Pi Roam exits when its owner link's ask times out, which it may under load; both tries share one
	/// deadline, so a test that starts Pi Roam still fits its time allowance.
	///
	/// - Throws: `Failure` when one did not listen in time, with the servers' error output; on a failure nothing it
	///   started is left.
	static func start(pis: [String]) async throws -> PiRoam {
		let deadline = ContinuousClock.now + startLimit
		do {
			return try await start(pis: pis, until: deadline)
		} catch {
			guard ContinuousClock.now < deadline else { throw error }
			print("Pi Roam's first start failed, trying once more: \(error)")
			return try await start(pis: pis, until: deadline)
		}
	}

	/// Starts the servers once and waits until each listens, or until `deadline`.
	///
	/// A server that ends while another still starts is seen only at the deadline: the output ends with the last
	/// server, and bash 3.2 has no `wait -n`.
	private static func start(pis: [String], until deadline: ContinuousClock.Instant) async throws -> PiRoam {
		let node = try node()
		let root = try makeRoot()
		let input = Pipe()
		let output = Pipe()
		let listening = Listening(count: pis.count)
		output.fileHandleForReading.readabilityHandler = { listening.read($0) }
		let wrapper = Process()
		wrapper.executableURL = URL(filePath: "/bin/bash")
		wrapper.arguments =
			["-c", wrapperScript, "pi-roam", root.path, Self.pis(in: root).path(percentEncoded: false), node, bin] + pis
		// The login session's variables only: the runner's XCTest, DYLD and debugging ones are not Pi Roam's.
		let session: Set = ["PATH", "USER", "LOGNAME", "SHELL", "TMPDIR"]
		wrapper.environment = ProcessInfo.processInfo.environment.filter { session.contains($0.key) }
		wrapper.standardInput = input
		wrapper.standardOutput = output
		do {
			try wrapper.run()
		} catch {
			// No wrapper to remove the root.
			try? FileManager.default.removeItem(at: root)
			throw error
		}
		print("Pi Roam wrapper \(wrapper.processIdentifier) in \(root.path)")
		let roam = PiRoam(root: root, wrapper: wrapper, input: input)
		let timeout = max(0, ContinuousClock.now.duration(to: deadline) / .seconds(1))
		let waited = await XCTWaiter.fulfillment(of: [listening.expectation], timeout: timeout)
		if waited == .completed, listening.listens { return roam }
		let errors = roam.errors
		roam.end()
		throw Failure(waited == .completed ? "Pi Roam ended: \(errors)" : "Pi Roam did not listen in time: \(errors)")
	}

	/// The wrapper, run as `bash -c <script> pi-roam <root> <pis> <node> <bin> <pi>…`.
	///
	/// The servers' stdin is /dev/null, as a background job's; once they started, the wrapper writes nothing to the
	/// runner's pipe, which may be gone. They are signalled by job spec (`%1`…), which bash resolves in its own job
	/// table and skips for a dead job (a reaped one stays there, marked dead, until the next foreground command ends):
	/// no signal reaches a pid another process may have now.
	private static let wrapperScript = #"""
		root=$1 pis=$2 node=$3 bin=$4
		shift 4
		servers=()
		for pi; do
			HOME=$root "$node" --conditions=source --disable-warning=ExperimentalWarning "$bin" server --dir "$pis/$pi" \
				--port 0 2>>"$root/stderr" &
			servers+=("%$((${#servers[@]} + 1))")
		done
		exec >/dev/null 2>&1
		cat
		kill "${servers[@]}"
		SECONDS=0
		while [ -n "$(jobs -r)" ] && [ $SECONDS -lt 30 ]; do
			sleep 0.1
		done
		kill -KILL "${servers[@]}"
		wait
		rm -rf "$root"
		"""#

	/// What the servers wrote to stderr so far.
	private var errors: String {
		(try? String(contentsOf: root.appending(path: "stderr"), encoding: .utf8)) ?? ""
	}

	/// Ends the Pis and returns once their close is done (or they were killed 30 s after the stop) and the root
	/// removed.
	///
	/// First prints what they wrote to stderr, which goes with the root; what they write while closing is not shown.
	func stop() {
		let errors = errors
		if !errors.isEmpty { print("Pi Roam's stderr:\n\(errors)") }
		end()
	}

	/// Ends the Pis and returns once the wrapper removed the root.
	private func end() {
		try? input.fileHandleForWriting.close()
		wrapper.waitUntilExit()
	}

	/// A new directory `/tmp/pi-roam-ui-XXXX`.
	///
	/// After a kill -9 of xcodebuild, the abandoned Debug app can recreate `<root>/Library/WebKit` until the next run
	/// ends it; macOS clears /tmp at reboot.
	///
	/// - Throws: `Failure`; a sandboxed runner is refused here, before Pi Roam could be refused its listen.
	private static func makeRoot() throws -> URL {
		var template = Array("/tmp/pi-roam-ui-XXXX".utf8CString)
		guard
			let path = template.withUnsafeMutableBufferPointer({ mkdtemp($0.baseAddress).map { String(cString: $0) } })
		else {
			if errno == EPERM {
				throw Failure("the runner is sandboxed: Xcode no longer merges UITestRunner.entitlements")
			}
			throw Failure("no root in /tmp: \(String(cString: strerror(errno)))")
		}
		return URL(filePath: path, directoryHint: .isDirectory)
	}

	/// The Node Pi Roam runs on: `PI_ROAM_NODE`, else Homebrew's; the runner's `PATH` is launchd's, which has none.
	private static func node() throws -> String {
		let node = ProcessInfo.processInfo.environment["PI_ROAM_NODE"] ?? "/opt/homebrew/bin/node"
		guard FileManager.default.isExecutableFile(atPath: node) else {
			throw Failure(
				"no Node at \(node): set PI_ROAM_NODE (to xcodebuild: TEST_RUNNER_PI_ROAM_NODE in its environment)")
		}
		return node
	}

	/// Pi Roam's command in this checkout's source: `apps/roam/src/bin.ts`.
	private static let bin = URL(filePath: #filePath).appending(path: "../../../../roam/src/bin.ts").standardized.path

	/// Why the tests cannot show the Pis.
	struct Failure: Error, CustomStringConvertible {
		let description: String

		init(_ description: String) { self.description = description }
	}
}

/// The servers' output, read as it comes until each printed its port line, or the output ended.
private final class Listening: Sendable {
	private let count: Int
	private let text = Mutex("")
	/// Fulfilled once every server printed its port line, or when the output ends before.
	let expectation = XCTestExpectation(description: "every Pi Roam server prints its port line")

	init(count: Int) { self.count = count }

	/// Whether every server printed its port line.
	var listens: Bool { text.withLock { Self.portLines(in: $0) >= count } }

	/// Reads what `output` has; past the port lines, the rest is drained so that no server blocks on writing it.
	func read(_ output: FileHandle) {
		let data = output.availableData
		if data.isEmpty { output.readabilityHandler = nil }
		let fulfills = text.withLock { text in
			guard Self.portLines(in: text) < count else { return false }
			text += String(decoding: data, as: UTF8.self)
			return data.isEmpty || Self.portLines(in: text) >= count
		}
		if fulfills { expectation.fulfill() }
	}

	/// How many port lines (`Pi Roam on <data directory>, port <n>`) `text` has.
	private static func portLines(in text: String) -> Int {
		text.split(separator: "\n").count { $0.hasPrefix("Pi Roam on ") }
	}
}
