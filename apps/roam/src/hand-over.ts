// A restart's helper: `pi-roam restart` runs the stop and the start in a process of its own, never in itself.
//
// Problem: a restart may be asked from inside the Pi (its agent's shell, one of its terminals). The stop ends that
// session's worker, which ends everything it started, the restart included: the Pi was stopped and never started. So the
// helper is a process neither the command nor the Pi's workers own: the supervisor starts it (`SupervisorRequest`'s
// `hand-over`), detached. A supervisor of an earlier build doesn't know the request: the command starts the helper
// itself, detached. That leaves the command's process group, enough on POSIX; on Windows it doesn't leave the job object
// an agent's command runs in, so there the first restart onto this build has to come from the person's own terminal.
//
// The helper is the new build's `pi-roam restart`, told by a variable (`HAND_OVER`) what to do, so the code that starts
// is the code that stops: a build already installed never has to know how a later one starts.

import { spawn } from "node:child_process";
import { fchmodSync, openSync } from "node:fs";
import { dirname } from "node:path";
import { privateDirectory, serverLog } from "./files.ts";

/** What starts a helper: Node and its arguments, its whole environment and its working folder (the command's own). */
export type HandOver = {
	readonly command: readonly string[];
	readonly env: Readonly<Record<string, string>>;
	readonly cwd: string;
};

/**
 * Starts the helper `helper` detached, printing to the open file `out`: its pid once it runs. Rejects when it can't be
 * started.
 */
export function startHelper({ command: [program, ...args], env, cwd }: HandOver, out: number): Promise<number> {
	return new Promise((resolve, reject) => {
		const child = spawn(program!, args, {
			cwd,
			env,
			detached: true,
			stdio: ["ignore", out, out],
			windowsHide: true,
		});
		child.once("error", reject);
		child.once("spawn", () => {
			child.unref();
			resolve(child.pid!);
		});
	});
}

/** Whether `value` can start a helper (a trust boundary: a request on the supervisor's socket). */
export function isHandOver(value: unknown): value is HandOver {
	if (typeof value !== "object" || value === null) return false;
	const { command, env, cwd } = value as { readonly [key in keyof HandOver]?: unknown };
	return (
		Array.isArray(command) &&
		command.length > 0 &&
		command.every((word) => typeof word === "string") &&
		typeof env === "object" &&
		env !== null &&
		Object.values(env).every((text) => typeof text === "string") &&
		typeof cwd === "string"
	);
}

/**
 * Opens the server's log in `stateDir` (`logs/server.log`) to append to: where the background server, its supervisor
 * and a restart's helper print. Private also when it existed looser.
 */
export async function openServerLog(stateDir: string): Promise<number> {
	const log = serverLog(stateDir);
	await privateDirectory(dirname(log));
	const out = openSync(log, "a", 0o600);
	fchmodSync(out, 0o600);
	return out;
}
