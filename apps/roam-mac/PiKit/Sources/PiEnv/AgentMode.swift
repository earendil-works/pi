// The app's agent mode: becomes This Mac's pi-env agent, for the app's LaunchAgent.
//
// An exec keeps the app as the responsible process: TCC counts the agent and what it runs as the app (tested: its log
// names the app's bundle id and executable, and so do its prompts).

import Darwin
import Dispatch
import Foundation
import OSLog

/// The app's agent mode.
public enum AgentMode {
	/// The argument the app's LaunchAgent passes.
	public static let argument = "--pi-env-agent"

	/// Execs the installed pi-env's agent, or exits.
	public static func main() -> Never {
		let bundled = Bundle.main.resourceURL?.appending(path: "runtime/\(piEnvPath)", directoryHint: .notDirectory)
		let appID = Bundle.main.bundleIdentifier
		Task.detached {
			let command = await command(bundled: bundled, appID: appID)
			// On the main thread: a worker thread's blocked signals would carry over into the agent.
			DispatchQueue.main.async { run(command) }
		}
		dispatchMain()
	}

	enum Command: Equatable, Sendable {
		case exec(path: String, arguments: [String])
		/// 0 where launchd's KeepAlive must not restart (nothing to run), 1 where it should retry.
		case exit(Int32)
	}

	static let pathsDeadline = Duration.seconds(30)

	/// The installed binary, not the bundle's: pi-env's own updates replace it.
	static func command(bundled: URL?, appID: String?) async -> Command {
		guard let appID else {
			Logger.piEnv.error("agent: the app has no bundle identifier to manage the agent as")
			return .exit(0)
		}
		guard let bundled, FileManager.default.isExecutableFile(atPath: bundled.path(percentEncoded: false)) else {
			Logger.piEnv.notice("agent: the app carries no pi-env")
			return .exit(0)
		}
		guard let data = await dataFolder(of: bundled) else { return .exit(1) }
		let installed = data.appending(path: "bin/pi-env", directoryHint: .notDirectory).path(percentEncoded: false)
		guard FileManager.default.isExecutableFile(atPath: installed) else {
			Logger.piEnv.notice("agent: no pi-env is installed at \(installed, privacy: .public)")
			return .exit(0)
		}
		return .exec(path: installed, arguments: ["pi-env", "agent", "--managed-by", AgentUpkeep.manager(of: appID)])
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

	private static func run(_ command: Command) -> Never {
		switch command {
		case .exit(let status):
			exit(status)
		case .exec(let path, let arguments):
			let argv = arguments.map { strdup($0) } + [nil]
			execv(path, argv)
			let why = String(cString: strerror(errno))
			Logger.piEnv.error("agent: pi-env agent did not start: \(why, privacy: .public)")
			exit(1)
		}
	}
}
