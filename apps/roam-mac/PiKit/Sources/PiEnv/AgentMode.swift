// The app's agent mode: runs This Mac's pi-env agent as its child, for the app's LaunchAgent.
//
// A child, not an exec: TCC attributes a process to the program launchd started for its chain, so the agent and what it
// runs count as the app. An exec would likely make it count as pi-env again.

import Darwin
import Dispatch
import Foundation
import OSLog
import Synchronization

/// The app's agent mode.
public enum AgentMode {
	/// The argument the app's LaunchAgent passes.
	public static let argument = "--pi-env-agent"

	/// Runs the agent mode and exits with the agent's status.
	public static func main() -> Never {
		let bundled = Bundle.main.resourceURL?.appending(path: "runtime/\(piEnvPath)", directoryHint: .notDirectory)
		let appID = Bundle.main.bundleIdentifier
		Task.detached { exit(await run(bundled: bundled, appID: appID)) }
		dispatchMain()
	}

	static let pathsDeadline = Duration.seconds(30)

	// The installed binary, not the bundle's: pi-env's own update path replaces it. Exits 0 where launchd's KeepAlive
	// must not restart (nothing to run), 1 where it should retry.
	static func run(bundled: URL?, appID: String?) async -> Int32 {
		guard let appID else {
			Logger.piEnv.error("agent: the app has no bundle identifier to manage the agent as")
			return 0
		}
		guard let bundled, FileManager.default.isExecutableFile(atPath: bundled.path(percentEncoded: false)) else {
			Logger.piEnv.notice("agent: the app carries no pi-env")
			return 0
		}
		guard let data = await dataFolder(of: bundled) else { return 1 }
		let installed = data.appending(path: "bin/pi-env", directoryHint: .notDirectory).path(percentEncoded: false)
		guard FileManager.default.isExecutableFile(atPath: installed) else {
			Logger.piEnv.notice("agent: no pi-env is installed at \(installed, privacy: .public)")
			return 0
		}
		let forwarding = SignalForwarding([SIGTERM, SIGINT, SIGHUP])
		defer { forwarding.end() }
		let pid: pid_t
		do {
			// In the mode's process group: launchd ends it with the job should the mode die first.
			pid = try ChildProcess.spawn(
				installed, ["agent", "--managed-by", AgentUpkeep.manager(of: appID)], leading: .nothing, output: 1,
				errors: 2)
		} catch {
			let why = String(describing: error)
			Logger.piEnv.error("agent: pi-env agent did not start: \(why, privacy: .public)")
			return 1
		}
		forwarding.forward(to: pid)
		let ended = Latch<ChildEnd>()
		Thread.detachNewThread { ended.set(ChildProcess.reap(pid)) }
		let end = await ended.value(within: nil)
		Logger.piEnv.info("agent: pi-env agent ended \(end.map { "\($0)" } ?? "unknown", privacy: .public)")
		switch end {
		case .exited(let status): return status
		case .signalled(let signal): return 128 + signal
		case .timedOut, nil: return 1
		}
	}

	// `paths --json` also finds an enrollment in the older place `~/.pi/env`. Wire input.
	private static func dataFolder(of bundled: URL) async -> URL? {
		let outcome = try? await ChildProcess.run(
			bundled, ["paths", "--json"], keepOutput: true, deadline: pathsDeadline)
		guard let outcome, outcome.end == .exited(0),
			let paths = try? JSONDecoder().decode(Paths.self, from: outcome.output), paths.data.hasPrefix("/")
		else {
			let end = outcome.map { "\($0.end): \($0.lastErrorLine ?? "")" } ?? "no start"
			Logger.piEnv.error("agent: pi-env paths named no data folder: \(end, privacy: .public)")
			return nil
		}
		return URL(filePath: paths.data, directoryHint: .isDirectory)
	}

	private struct Paths: Decodable {
		let data: String
	}
}

/// A signal that comes before the child is spawned is kept and sent once it is.
private final class SignalForwarding: Sendable {
	private let target: Target
	private let sources: [any DispatchSourceSignal]
	private let previous: [(signal: Int32, handler: sig_t?)]

	init(_ signals: [Int32]) {
		let target = Target()
		self.target = target
		// The sources first: a signal that comes before the ignoring still acts as it did, ending the process.
		sources = signals.map { signal in
			let source = DispatchSource.makeSignalSource(signal: signal, queue: .global())
			source.setEventHandler { target.send(signal) }
			source.resume()
			return source
		}
		previous = signals.map { ($0, Darwin.signal($0, SIG_IGN)) }
	}

	func forward(to child: pid_t) {
		target.forward(to: child)
	}

	func end() {
		for source in sources { source.cancel() }
		for (signal, handler) in previous { Darwin.signal(signal, handler) }
	}

	private final class Target: Sendable {
		private struct State {
			var child: pid_t?
			var pending: [Int32] = []
		}

		private let state = Mutex(State())

		func send(_ signal: Int32) {
			let child = state.withLock { state in
				if state.child == nil { state.pending.append(signal) }
				return state.child
			}
			if let child { kill(child, signal) }
		}

		func forward(to child: pid_t) {
			let pending = state.withLock { state in
				state.child = child
				defer { state.pending = [] }
				return state.pending
			}
			for signal in pending { kill(child, signal) }
		}
	}
}
