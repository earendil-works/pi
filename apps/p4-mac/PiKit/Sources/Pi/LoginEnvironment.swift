// The environment the Pi the app starts runs in: the person's login shell's (owner, 2026-12-09, ERNDL-1198, decision
// 2). An app opened from the Finder gets launchd's minimal environment (`PATH=/usr/bin:/bin:/usr/sbin:/sbin`), and the
// Pi, its workers and the agent's tools inherit what it is started with: the agent's `npm test` would find no `npm`
// that the person's Terminal finds. So the app reads the shell's environment once per start, as p2-mac does: the shell
// runs as a login shell and an interactive one (many people set `PATH` in `.zshrc`, which a login shell alone does not
// read), prints its environment between two markers, and is ended past its deadline (with what it started: a profile's
// command); then the app's own environment is used, with the usual tool folders added.

import Darwin
import Foundation

enum LoginEnvironment {
	/// How long the shell may take: a profile that waits for something (a prompt, the network) is not waited for.
	static let deadline = Duration.seconds(8)

	/// The marker around the environment the shell prints: what a profile prints before or after it is no variable.
	private static let marker = "__PI_LOGIN_ENVIRONMENT__"

	/// The login shell's environment, else, past `limit`, the app's own with the usual tool folders added (`fallback`).
	///
	/// Off the caller's actor (`@concurrent`): it parses up to `ChildProcess.outputLimit` of output.
	@concurrent static func read(
		shell: String = userShell(), within limit: Duration = deadline
	) async -> [String: String] {
		let script = "printf \(marker); /usr/bin/env -0; printf \(marker)"
		let outcome = try? await ChildProcess.run(
			URL(filePath: shell), ["-l", "-i", "-c", script], environment: own(ProcessInfo.processInfo.environment),
			keepOutput: true, deadline: limit)
		if let outcome, let environment = parse(outcome.output) { return environment }
		return fallback(own(ProcessInfo.processInfo.environment), home: URL.homeDirectory)
	}

	/// `environment` without what launchd gives the app as an app (its job's name and flags, its bundle id): a Pi and
	/// its tools are no part of the app's job.
	static func own(_ environment: [String: String]) -> [String: String] {
		environment.filter { name, _ in !name.hasPrefix("XPC_") && name != "__CFBundleIdentifier" }
	}

	/// The environment between the markers of `output` (`env -0`: `NAME=value` entries, each ended by a NUL), without
	/// the shell's own bookkeeping; nil without both markers or without a `PATH`.
	static func parse(_ output: Data) -> [String: String]? {
		let parts = String(decoding: output, as: UTF8.self).components(separatedBy: marker)
		guard parts.count >= 3 else { return nil }
		var environment: [String: String] = [:]
		for entry in parts[1].split(separator: "\0") {
			guard let equals = entry.firstIndex(of: "=") else { continue }
			environment[String(entry[..<equals])] = String(entry[entry.index(after: equals)...])
		}
		// The shell's bookkeeping: the Pi's own shells keep their own.
		for name in ["SHLVL", "PWD", "OLDPWD", "_"] { environment.removeValue(forKey: name) }
		return environment["PATH"] == nil ? nil : environment
	}

	/// `environment` with Homebrew's folders and `~/.local/bin` (in `home`) before its `PATH`.
	static func fallback(_ environment: [String: String], home: URL) -> [String: String] {
		var environment = environment
		let extra = [
			"/opt/homebrew/bin", "/usr/local/bin", home.appending(path: ".local/bin").path(percentEncoded: false),
		]
		environment["PATH"] = (extra + [environment["PATH"] ?? "/usr/bin:/bin:/usr/sbin:/sbin"]).joined(separator: ":")
		return environment
	}

	/// The person's login shell, as the user database names it; zsh, macOS's default, without one.
	static func userShell() -> String {
		guard let entry = getpwuid(getuid()), let shell = entry.pointee.pw_shell, shell.pointee != 0 else {
			return "/bin/zsh"
		}
		return String(cString: shell)
	}
}
