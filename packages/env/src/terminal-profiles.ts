import { type Connection, RemoteError } from "./connection.ts";

/**
 * A shell or shell-like program of the machine, which terminals open and commands run in. How the daemon starts it is
 * its own: a client names a profile by its `id`.
 */
export interface TerminalProfile {
	/** Stable across lists and daemon starts: the program's path, or `wsl:<distribution>`. */
	id: string;
	/**
	 * What a person reads in a menu: `bash`, `PowerShell`, `Git Bash`, `Ubuntu (WSL)`; unique on the machine (a name two
	 * programs share gets the program's folder after it: `bash (/opt/homebrew/bin)`).
	 */
	name: string;
	/**
	 * What a command is written in: `sh`, `bash`, `zsh`, `fish`, `nu`, `ksh`, `csh`, `pwsh` (PowerShell 7), `powershell`
	 * (Windows PowerShell 5.1), `cmd`, or another shell's program name.
	 */
	language: string;
}

/** A machine's terminal profiles and the ids of those it uses when none is named. */
export interface TerminalProfiles {
	profiles: TerminalProfile[];
	/** The machine's shell for commands: the profile `exec` runs a string in without a `profile`. */
	execution: string;
	/** The profile a terminal opens by default. */
	interactive: string;
	/**
	 * Whether the lookup is complete. The daemon lists what file checks find at once; the rest (on Windows Git Bash of the
	 * `git` on `PATH`, WSL distributions) comes once programs it starts answered, the defaults unchanged.
	 */
	complete: boolean;
}

/**
 * The terminal profiles of the machine behind `connection`, as the daemon knows them now (it looks them up as it
 * starts); with `refresh`, looked up again; with `complete`, once the lookup is complete (at most about 15 seconds).
 * `signal` stops waiting. Fails with `not_supported` when the daemon was released before them.
 */
export async function listTerminalProfiles(
	connection: Connection,
	options: { refresh?: boolean; complete?: boolean; signal?: AbortSignal } = {},
): Promise<TerminalProfiles> {
	await requireTerminalProfiles(connection, options.signal);
	const reply = await connection.request(
		"terminalProfiles",
		{
			...(options.refresh ? { refresh: true } : {}),
			...(options.complete ? { complete: true } : {}),
		},
		options.signal === undefined ? {} : { signal: options.signal },
	);
	// Wire input, as docs/protocol.md has it.
	return reply.json as unknown as TerminalProfiles;
}

/**
 * Fails with `EINVAL` for an empty profile id, and `not_supported` when the daemon was released before terminal
 * profiles (it would run the default shell instead). `signal` stops waiting for the connection.
 */
export async function requireProfile(connection: Connection, profile: string, signal?: AbortSignal): Promise<void> {
	if (profile === "") throw new RemoteError({ code: "EINVAL", message: "A terminal profile id is never empty" });
	await requireTerminalProfiles(connection, signal);
}

/** Fails with `not_supported` when the daemon was released before terminal profiles. */
async function requireTerminalProfiles(connection: Connection, signal?: AbortSignal): Promise<void> {
	if (!(await connection.info(signal)).features?.includes("terminalProfiles")) {
		throw new RemoteError({
			code: "not_supported",
			message: "The pi-env daemon has no terminal profiles; update it",
		});
	}
}
