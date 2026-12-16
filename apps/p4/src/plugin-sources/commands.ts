// The commands plugin sources run (npm, git, tar), bounded: each in a process group of its own (POSIX; its process tree
// on Windows), killed whole at its deadline or when the caller's context aborts, and awaited before the call settles,
// so a copy is deleted only once nothing writes into it. A failure is told in p4's words; what the command printed
// (its end, stripped of terminal controls) goes to the server's log only, never to an answer.

import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { OutputBuffer } from "@earendil-works/chord/output";

/** A command's failure: why, in p4's words; and the end of what it printed, for the log. */
export class CommandFailed extends Error {
	readonly output: string;

	constructor(why: string, output: string) {
		super(why);
		this.name = "CommandFailed";
		this.output = output;
	}
}

/** How a command runs: its folder, its deadline, and the most bytes its standard output may print. */
export type CommandBounds = { readonly cwd: string; readonly timeoutMs: number; readonly maxBytes: number };

/** How long a metadata call may take (`npm view`, `git ls-remote`, `--version`): offline npm retries for minutes. */
export const METADATA_MS = 30_000;

/**
 * Runs `command` with `args` within `bounds`; answers what it printed on standard output. Rejects with `CommandFailed`
 * (`what` and how it failed) when it can't start, exits other than 0, prints more than its bound, or outlives its
 * deadline; with the context's abort when that aborts. The process group is killed and awaited first.
 */
export async function runCommand(
	command: string,
	args: readonly string[],
	what: string,
	bounds: CommandBounds,
	context: Context,
): Promise<string> {
	const signal = context.abortSignal;
	signal?.throwIfAborted();
	const child = spawn(command, args, {
		cwd: bounds.cwd,
		stdio: ["ignore", "pipe", "pipe"],
		detached: process.platform !== "win32",
		windowsHide: true,
		// Never a prompt: the commands run unattended (git's own prompt, and ssh's passphrase prompt unless batch mode; a
		// GIT_SSH_COMMAND of the user's is kept: it may be needed to reach the host at all).
		env: {
			...process.env,
			GIT_TERMINAL_PROMPT: "0",
			GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? "ssh -o BatchMode=yes",
			npm_config_update_notifier: "false",
		},
	});
	const out: string[] = [];
	let outBytes = 0;
	const tail = new OutputBuffer({ retain: "tail", maxBytes: OUTPUT_TAIL, maxLines: Number.POSITIVE_INFINITY });
	let failure: string | undefined;
	let killing: Promise<void> | undefined;
	const stop = (why: string) => {
		failure ??= why;
		killing ??= killTree(child);
	};
	// Each pipe decodes its own bytes (a character split across chunks stays whole); the texts share one tail.
	child.stdout.setEncoding("utf8");
	child.stderr.setEncoding("utf8");
	child.stdout.on("data", (text: string) => {
		outBytes += Buffer.byteLength(text);
		if (outBytes > bounds.maxBytes) stop(`${what} printed more than ${bounds.maxBytes} bytes`);
		else out.push(text);
		tail.push(text);
	});
	child.stderr.on("data", (text: string) => tail.push(text));
	const timer = setTimeout(() => stop(`${what} took longer than ${bounds.timeoutMs / 1000} s`), bounds.timeoutMs);
	const aborted = () => stop(`${what} was stopped`);
	signal?.addEventListener("abort", aborted, { once: true });
	try {
		const code = await new Promise<number | null>((resolve) => {
			child.on("error", () => {
				failure ??= `${what} could not start (is ${command} installed?)`;
				resolve(null);
			});
			child.on("close", resolve);
		});
		// The killer too is done before the call settles (a caller deletes the folder the command wrote into).
		await killing;
		signal?.throwIfAborted();
		const output = () => shown(tail.snapshot().text);
		if (failure !== undefined) throw new CommandFailed(failure, output());
		if (code !== 0) throw new CommandFailed(`${what} failed (exit ${code})`, output());
		return out.join("");
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort", aborted);
	}
}

/** The most bytes of a command's output kept for the log: its end, where a tool says what went wrong. */
const OUTPUT_TAIL = 64 * 1024;

/** How long Windows' `taskkill` may take before the command is killed alone. */
const TASKKILL_MS = 10_000;

/**
 * Kills `child`'s process group, or on Windows its process tree through the system's `taskkill` (bounded); when that
 * fails to start, fails or runs past its bound while the command still lives, the command alone is killed. Settles
 * once the killer is done.
 */
function killTree(child: ChildProcess): Promise<void> {
	if (child.pid === undefined) return Promise.resolve();
	if (process.platform !== "win32") {
		try {
			// A negative pid names the group.
			process.kill(-child.pid, "SIGKILL");
		} catch {
			// The group is gone already.
		}
		return Promise.resolve();
	}
	// The trusted System32 executable: the kill does not depend on PATH.
	const taskkill = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe");
	return new Promise((resolve) => {
		const killer = spawn(taskkill, ["/F", "/T", "/PID", String(child.pid)], {
			stdio: "ignore",
			windowsHide: true,
			timeout: TASKKILL_MS,
		});
		// The command alone, while it lives: the killer failed to start, failed, or ran past its bound.
		const fallback = () => {
			if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
			resolve();
		};
		killer.once("error", fallback);
		killer.once("close", (code) => (code === 0 ? resolve() : fallback()));
	});
}

/** `text` without terminal controls (escape sequences and control characters but newlines and tabs). */
export function shown(text: string): string {
	// biome-ignore lint/suspicious/noControlCharactersInRegex: the controls are what is stripped.
	return text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b[@-_]|[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
}

/**
 * How npm runs: `[node, npm-cli.js]` of the npm Node's own distribution ships (`lib/node_modules/npm` beside `bin/`;
 * `node_modules/npm` beside `node.exe` on Windows), so its version is the running Node's; undefined where there is none.
 */
export function nodeNpm(): readonly string[] | undefined {
	const bin = dirname(process.execPath);
	const cli = ["bin", "npm-cli.js"];
	const found = [join(bin, "..", "lib", "node_modules", "npm", ...cli), join(bin, "node_modules", "npm", ...cli)].find(
		(path) => existsSync(path),
	);
	return found === undefined ? undefined : [process.execPath, found];
}
