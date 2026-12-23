// A master connection (`ControlMaster`) the server keeps for a host signed in to with a password.
// The server signs in once and every other connection, the server's and the workers', runs over the master's socket,
// so no worker ever needs the password. The master stays in the foreground under the pid the server owns from its
// spawn (a configuration's `ControlPersist` or `ForkAfterAuthentication` can't fork it away), and it is ready only once
// ssh answers `-O check` on its socket. The socket's path is kept short: ssh adds a suffix while it makes it, and Unix
// sockets take about 100 bytes. Windows' OpenSSH has no master connections: a password host is refused there.

import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { type SshTarget as PiEnvTarget, sshArguments } from "@earendil-works/pi-roam/v1/server";
import type { AskpassEnv } from "./askpass.ts";

/**
 * The options that keep a master in the foreground for its whole life, under the pid the server tracks: a configuration
 * may set `ControlPersist` or `ForkAfterAuthentication`, which would sign in, fork the master away and exit 0. They come
 * first on the command line, and ssh takes an option's first value. An ssh older than an option ignores it.
 */
const FOREGROUND_OPTIONS: readonly string[] = [
	"-o",
	"IgnoreUnknown=ForkAfterAuthentication,StdinNull,SessionType",
	"-o",
	"ControlPersist=no",
	"-o",
	"ForkAfterAuthentication=no",
	"-o",
	"ExitOnForwardFailure=yes",
	"-o",
	"StdinNull=no",
	"-o",
	"SessionType=none",
];

/**
 * The options that let ssh sign in with a password (asked through askpass), before pi-env's own and the host's route
 * file (which turns every method off for the workers' connections): the first value wins.
 */
export const PASSWORD_OPTIONS: readonly string[] = [
	"-o",
	"BatchMode=no",
	"-o",
	"PreferredAuthentications=keyboard-interactive,password",
	"-o",
	"KbdInteractiveAuthentication=yes",
	"-o",
	"PasswordAuthentication=yes",
	"-o",
	"PubkeyAuthentication=no",
	"-o",
	"NumberOfPasswordPrompts=1",
];

/**
 * How often a master's sign-in may ask for its password (its askpass grant's uses): once per method of
 * `PASSWORD_OPTIONS`, so a keyboard-interactive round that fails still leaves the password method its ask.
 */
export const PASSWORD_ASKS = 2;

/** How long a master may take to sign in and make its socket. */
const START_MS = 30_000;

/** A running master: its socket, and its end (awaited). */
export type Master = {
	readonly controlPath: string;
	readonly process: ChildProcess;
	/** Resolves when the master exited (its connections with it). */
	readonly exited: Promise<void>;
	close(): Promise<void>;
};

/**
 * A fresh socket path for a master in the folder `dir`: never one a master of another revision used. Its name is short
 * (`runtime.ts` `SOCKET_BYTES`): ssh binds it with a suffix, and Unix socket paths take about 100 bytes.
 */
export function masterSocket(dir: string): string {
	return join(dir, `m-${randomBytes(4).toString("hex")}`);
}

/** Whether this server's ssh can keep master connections. */
export function mastersSupported(): boolean {
	return process.platform !== "win32";
}

/**
 * Starts a master connection to `target` at `controlPath` (a fresh path), signing in with the password `askpass`
 * grants. `own(child)` runs right after the spawn (the caller records the pid; a failure there ends the master).
 * Resolves once ssh answers `-O check` on the socket; rejects with ssh's own words when it exits first (a wrong
 * password, an untrusted host key), never with a master left running.
 */
export async function startMaster(
	target: PiEnvTarget,
	controlPath: string,
	askpass: AskpassEnv,
	own: (child: ChildProcess) => Promise<void>,
): Promise<Master> {
	const child = spawn("ssh", masterArguments(target, controlPath), {
		stdio: ["ignore", "ignore", "pipe"],
		env: { ...process.env, ...askpass },
	});
	let stderr = "";
	child.stderr.on("data", (chunk: Buffer) => {
		stderr += chunk.toString("utf8");
	});
	const exited = new Promise<void>((resolve) => {
		child.once("close", () => resolve());
		child.once("error", () => resolve());
	});
	const close = async () => {
		child.kill();
		await exited;
	};
	try {
		await own(child);
		await new Promise<void>((resolve, reject) => {
			child.once("error", (error) => reject(new MasterError(error.message)));
			// `close`, not `exit`: stderr is read to its end only then. Exiting 0 before the socket is there is a master
			// gone to the background, which the foreground options rule out: never a sign-in that worked.
			child.once("close", (code, signal) =>
				reject(
					code === 0
						? new MasterBackgrounded(stderr.trim())
						: new MasterError(stderr.trim() || `ssh exited ${code ?? signal}`),
				),
			);
			const started = Date.now();
			// ssh makes the socket once signed in; it tells nothing else.
			const poll = () => {
				if (child.exitCode !== null || child.signalCode !== null) return;
				if (existsSync(controlPath)) resolve();
				else if (Date.now() - started > START_MS)
					reject(new MasterError(`no sign-in within 30 s: ${stderr.trim()}`));
				else setTimeout(poll, 20);
			};
			poll();
		});
		// The socket alone may be another's or stale: ready is the live master answering on it.
		await checkMaster(target, controlPath);
	} catch (error) {
		await close();
		throw error;
	}
	return { controlPath, process: child, exited, close };
}

/** Asks the master at `controlPath` whether it runs (`ssh -O check`); rejects unless it answers. */
function checkMaster(target: PiEnvTarget, controlPath: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const child = spawn("ssh", ["-O", "check", ...sshArguments({ ...target, controlPath })], {
			stdio: ["ignore", "ignore", "pipe"],
		});
		let stderr = "";
		child.stderr.on("data", (chunk: Buffer) => {
			stderr += chunk.toString("utf8");
		});
		child.once("error", (error) => reject(new MasterError(error.message)));
		child.once("close", (code, signal) =>
			code === 0 ? resolve() : reject(new MasterError(stderr.trim() || `ssh -O check exited ${code ?? signal}`)),
		);
	});
}

/** The arguments of a master connection to `target` at `controlPath`: foreground, password, then pi-env's own. */
export function masterArguments(target: PiEnvTarget, controlPath: string): string[] {
	return ["-M", "-N", ...FOREGROUND_OPTIONS, ...PASSWORD_OPTIONS, ...sshArguments({ ...target, controlPath })];
}

/** A master that didn't come up, with what ssh said. */
export class MasterError extends Error {}

/** A master that went to the background instead of keeping the connection (it exited 0 before its socket). */
export class MasterBackgrounded extends MasterError {}
