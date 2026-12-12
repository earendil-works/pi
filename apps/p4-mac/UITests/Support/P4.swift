import Foundation
import Synchronization
import XCTest

/// A p4 server from this checkout, in a home of its own, which ends with the test runner.
///
/// p4 is `apps/p4`'s built `dist`, run under a shell wrapper whose stdin the runner holds. When the runner ends in any
/// way, SIGKILL included, the pipe ends: the wrapper sends p4 the SIGTERM it closes on, waits for it and removes its
/// home. That home is a short root under /tmp, as a socket's path has at most 103 bytes. So p4's default Pi is at
/// `<root>/Library/Application Support/Pi/Pis/default`, where the app finds it when launched with `CFFIXED_USER_HOME`
/// set to the root.
@MainActor
final class P4 {
	/// The home p4 runs in, removed once p4 ended.
	let root: URL
	private let wrapper: Process
	private let input: Pipe

	private init(root: URL, wrapper: Process, input: Pipe) {
		self.root = root
		self.wrapper = wrapper
		self.input = input
	}

	/// Starts p4 and waits until it listens: it printed its port line.
	///
	/// - Throws: `Failure` when it did not listen within a minute, with p4's error output; on a failure nothing it
	///   started is left.
	static func start() async throws -> P4 {
		let node = try node()
		let script = try script()
		let root = try makeRoot()
		let input = Pipe()
		let output = Pipe()
		let listening = Listening()
		output.fileHandleForReading.readabilityHandler = { listening.read($0) }
		let wrapper = Process()
		wrapper.executableURL = URL(filePath: "/bin/sh")
		// Node, p4 and the root are `$1` to `$3`, so no path needs quoting. The wrapper leaves p4 the only writer of the
		// output, so it ends when p4 does; it removes the root once p4 ended, also after a killed run.
		wrapper.arguments = [
			"-c",
			#""$1" "$2" server --port 0 2>"$3/stderr" & echo "p4 pid $!"; exec >/dev/null 2>&1; cat; kill $!; wait $!; "#
				+ #"rm -rf "$3""#,
			"p4", node, script, root.path,
		]
		wrapper.environment = ProcessInfo.processInfo.environment.merging(["HOME": root.path]) { $1 }
		wrapper.standardInput = input
		wrapper.standardOutput = output
		do {
			try wrapper.run()
		} catch {
			try? FileManager.default.removeItem(at: root)
			throw error
		}
		let p4 = P4(root: root, wrapper: wrapper, input: input)
		let waited = await XCTWaiter.fulfillment(of: [listening.expectation], timeout: 60)
		// The wrapper's first line, `p4 pid <pid>`: which p4 to look for after a killed run.
		print(listening.text.withLock { $0.prefix { $0 != "\n" } }, "in \(root.path)")
		if waited == .completed, listening.text.withLock({ $0.contains("p4 on ") }) { return p4 }
		let stderr = (try? String(contentsOf: root.appending(path: "stderr"), encoding: .utf8)) ?? ""
		p4.stop()
		throw Failure(waited == .completed ? "p4 ended: \(stderr)" : "p4 did not listen within 60 s: \(stderr)")
	}

	/// Ends p4 and returns once its close is done and the root removed.
	func stop() {
		try? input.fileHandleForWriting.close()
		wrapper.waitUntilExit()
	}

	/// A new directory `/tmp/p4ui-XXXX`.
	///
	/// - Throws: `Failure`; a sandboxed runner is refused here, before p4 could be refused its listen.
	private static func makeRoot() throws -> URL {
		var template = Array("/tmp/p4ui-XXXX".utf8CString)
		guard let path = template.withUnsafeMutableBufferPointer({ mkdtemp($0.baseAddress) }) else {
			if errno == EPERM {
				throw Failure("the runner is sandboxed: Xcode no longer merges UITestRunner.entitlements")
			}
			throw Failure("no root in /tmp: \(String(cString: strerror(errno)))")
		}
		return URL(filePath: String(cString: path), directoryHint: .isDirectory)
	}

	/// The Node p4 runs on: `P4_NODE`, else the first `node` on the `PATH`, else Homebrew's.
	private static func node() throws -> String {
		let environment = ProcessInfo.processInfo.environment
		if let node = environment["P4_NODE"] { return node }
		let directories = (environment["PATH"] ?? "").split(separator: ":").map(String.init) + ["/opt/homebrew/bin"]
		let nodes = directories.map { $0 + "/node" }
		guard let node = nodes.first(where: FileManager.default.isExecutableFile(atPath:)) else {
			throw Failure("no Node on the PATH or Homebrew's: set P4_NODE (to xcodebuild: TEST_RUNNER_P4_NODE)")
		}
		return node
	}

	/// p4's built script in this checkout: `apps/p4/dist/p4.js`.
	private static func script() throws -> String {
		let apps = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
			.deletingLastPathComponent().deletingLastPathComponent()
		let script = apps.appending(path: "p4/dist/p4.js").path
		guard FileManager.default.fileExists(atPath: script) else {
			throw Failure("no \(script): build p4 first (`npm run build` in apps/p4)")
		}
		return script
	}

	/// Why p4 did not start.
	struct Failure: Error, CustomStringConvertible {
		let description: String

		init(_ description: String) { self.description = description }
	}
}

/// p4's output, read as it comes until its port line or its end.
private final class Listening: Sendable {
	let text = Mutex("")
	/// Fulfilled at the port line, or when the output ends without one.
	let expectation = XCTestExpectation(description: "p4 prints its port")

	/// Reads what `output` has; past the port line, the rest is drained so that p4 never blocks on writing it.
	func read(_ output: FileHandle) {
		let data = output.availableData
		if data.isEmpty { output.readabilityHandler = nil }
		let fulfills = text.withLock { text in
			guard !text.contains("p4 on ") else { return false }
			text += String(decoding: data, as: UTF8.self)
			return data.isEmpty || text.contains("p4 on ")
		}
		if fulfills { expectation.fulfill() }
	}
}
