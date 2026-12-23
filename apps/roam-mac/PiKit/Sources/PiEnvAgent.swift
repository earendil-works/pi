// Runs This Mac's `pi-env agent` for its LaunchAgent, which `pi-env install` writes (packages/env/docs/agent.md,
// "Services"): `Pi Roam --pi-env-agent <pi-env> agent …`. macOS's privacy system counts a launchd job as the program
// launchd started, also after an exec, so pi-env and what it runs have the app's permissions.

import Darwin

/// The app's executable as the start of `pi-env agent`.
public enum PiEnvAgent {
	/// Execs the command after `--pi-env-agent`, the first argument; returns when the app was started without it.
	///
	/// Info.plist's `PiEnvAgent` tells `pi-env install` that this app does.
	public static func execIfAsked() {
		let arguments = CommandLine.unsafeArgv
		guard CommandLine.argc > 1, let first = arguments[1], strcmp(first, "--pi-env-agent") == 0 else { return }
		if let program = arguments[2] { execv(program, arguments + 2) }
		// launchd starts the job again, as it does when pi-env itself fails.
		perror("--pi-env-agent")
		exit(1)
	}
}
