// A command run with a hard time limit, as apps/roam-mac/scripts/bounded does for the Mac app's scripts: in a process
// group of its own, killed with every process it started that stayed in the group when the time is up, so a step that
// hangs fails instead of holding the build (a daemon that leaves the group, as Pi Roam's supervisor does, is its own
// command's to stop).

import { spawn } from "node:child_process";

/** Where and how long a command runs: its folder, its environment (default: this process's) and its limit. */
export type Bounds = { readonly cwd?: string; readonly env?: NodeJS.ProcessEnv; readonly seconds: number };

/** Runs `command` with `args`, its output this process's; throws when it fails or outlives `bounds.seconds`. */
export async function bounded(command: string, args: readonly string[], bounds: Bounds): Promise<void> {
	await run(command, args, bounds, "inherit");
}

/** Runs `command` with `args` and answers what it printed on standard output; throws as `bounded` does. */
export async function boundedOutput(command: string, args: readonly string[], bounds: Bounds): Promise<string> {
	return run(command, args, bounds, "pipe");
}

/** How long a killed group gets after SIGTERM before SIGKILL. */
const GRACE_MS = 10_000;

/** Runs the command in its own process group; standard output is collected when `stdout` is "pipe". */
function run(command: string, args: readonly string[], bounds: Bounds, stdout: "inherit" | "pipe"): Promise<string> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, {
			cwd: bounds.cwd,
			env: bounds.env,
			detached: true,
			stdio: ["ignore", stdout, "inherit"],
		});
		const chunks: Buffer[] = [];
		child.stdout?.on("data", (chunk: Buffer) => chunks.push(chunk));
		let timedOut = false;
		const kill = (signal: NodeJS.Signals): void => {
			try {
				// A negative pid names the group.
				process.kill(-child.pid!, signal);
			} catch {
				// The group is gone already.
			}
		};
		const timer = setTimeout(() => {
			timedOut = true;
			kill("SIGTERM");
			setTimeout(() => kill("SIGKILL"), GRACE_MS).unref();
		}, bounds.seconds * 1000);
		child.on("error", (error) => {
			clearTimeout(timer);
			reject(error);
		});
		child.on("close", (code, signal) => {
			clearTimeout(timer);
			const shown = `${command} ${args.join(" ")}`;
			if (timedOut) reject(new Error(`${shown}: killed after ${bounds.seconds} s`));
			else if (code !== 0) reject(new Error(`${shown}: failed (${signal ?? `exit ${code}`})`));
			else resolve(Buffer.concat(chunks).toString("utf8"));
		});
	});
}
