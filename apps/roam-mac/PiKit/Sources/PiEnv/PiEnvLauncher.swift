// Execs the installed `pi-env agent`, so it runs as the app's own process: what the app's LaunchAgent runs.
//
// An exec keeps the app as the responsible process: TCC counts pi-env and what it runs as the app (tested: its log
// names the app's bundle id and executable, and so do its prompts).

import Darwin
import Dispatch
import Foundation
import OSLog

/// Runs This Mac's pi-env for the app's LaunchAgent.
public enum PiEnvLauncher {
	/// The argument the app's LaunchAgent passes.
	public static let argument = "--pi-env-agent"

	/// Execs the installed pi-env's agent, or exits.
	public static func main() -> Never {
		let bundled = Bundle.main.resourceURL?.appending(path: "runtime/\(piEnvPath)", directoryHint: .notDirectory)
		let appID = Bundle.main.bundleIdentifier
		Task.detached { run(await command(bundled: bundled, appID: appID)) }
		dispatchMain()
	}

	enum Command: Equatable, Sendable {
		case exec(path: String, arguments: [String])
		/// 0 where launchd's KeepAlive must not restart (nothing to run), 1 where it should retry.
		case exit(Int32)
	}

	static let statusDeadline = Duration.seconds(30)

	// Only for the app's enrollment: an installed pi-env older than `agent --managed-by` exits 2 on the flag, which
	// launchd's KeepAlive would restart forever. The installed binary, not the bundle's: pi-env's own updates replace it.
	static func command(bundled: URL?, appID: String?) async -> Command {
		guard let appID else {
			Logger.piEnv.error("launcher: the app has no bundle identifier to manage pi-env as")
			return .exit(0)
		}
		guard let bundled, FileManager.default.isExecutableFile(atPath: bundled.path(percentEncoded: false)) else {
			Logger.piEnv.notice("launcher: the app carries no pi-env")
			return .exit(0)
		}
		guard let status = await status(of: bundled) else { return .exit(1) }
		let manager = PiEnvService.manager(of: appID)
		guard status.enrolled, status.managedBy == manager else {
			Logger.piEnv.notice("launcher: the enrollment is not the app's")
			return .exit(0)
		}
		let installed = "\(status.dataDir)/bin/pi-env"
		return .exec(path: installed, arguments: ["pi-env", "agent", "--managed-by", manager])
	}

	// The status also finds an enrollment in the older place `~/.pi/env` (`dataDir`). Wire input.
	private static func status(of bundled: URL) async -> Status? {
		let outcome = try? await ChildProcess.run(bundled, ["status"], keepOutput: true, deadline: statusDeadline)
		guard let outcome, outcome.end == .exited(0),
			let status = try? JSONDecoder().decode(Status.self, from: outcome.output), status.dataDir.hasPrefix("/")
		else {
			let end = outcome.map { "\($0.end): \($0.lastErrorLine ?? "")" } ?? "no start"
			Logger.piEnv.error("launcher: pi-env status unread: \(end, privacy: .public)")
			return nil
		}
		return status
	}

	private struct Status: Decodable {
		let enrolled: Bool
		let managedBy: String?
		let dataDir: String
	}

	private static func run(_ command: Command) -> Never {
		switch command {
		case .exit(let status):
			exit(status)
		case .exec(let path, let arguments):
			// The mask carries over into pi-env, and the worker thread this runs on may block signals.
			var none = sigset_t()
			sigemptyset(&none)
			pthread_sigmask(SIG_SETMASK, &none, nil)
			let argv = arguments.map { strdup($0) } + [nil]
			execv(path, argv)
			let why = String(cString: strerror(errno))
			Logger.piEnv.error("launcher: pi-env did not start: \(why, privacy: .public)")
			exit(1)
		}
	}
}
