// The commands installs run (git, npm, tar): each in a process group of its own (its process tree on Windows), killed
// whole when the context aborts and awaited, its killer included, before the call settles, so a caller removes a
// folder only once nothing writes into it any more. What a command prints is kept only as the end of its output (at most
// `OUTPUT_TAIL` bytes), for a failure's message.

import { type ChildProcess, spawn } from "node:child_process";
import { join } from "node:path";
import type { Context } from "../../context/index.ts";
import { OutputBuffer } from "../../output.ts";

/** The most bytes of a command's output a failure's message holds: its end, where a tool says what went wrong. */
export const OUTPUT_TAIL = 64 * 1024;

/**
 * Runs `command` with `args` in `cwd`, in a process group of its own, never prompting for credentials. Rejects naming
 * `what` with the end of its output when it fails, and with the context's reason when it aborts: then the group is
 * killed, and its end and the killer's awaited first.
 */
export async function runCommand(
	command: string,
	args: readonly string[],
	cwd: string,
	what: string,
	context: Context,
): Promise<void> {
	const signal = context.abortSignal;
	signal?.throwIfAborted();
	const child = spawn(command, args, {
		cwd,
		stdio: ["ignore", "pipe", "pipe"],
		// A group of its own (POSIX), so an abort reaches what the command started (npm's git, node-gyp, tar).
		detached: process.platform !== "win32",
		windowsHide: true,
		// Never a prompt for credentials: an install runs unattended. GIT_TERMINAL_PROMPT stops only git's own prompt; ssh,
		// which git runs for ssh URLs, asks for a passphrase on the terminal itself unless in batch mode. A GIT_SSH_COMMAND
		// of the user's is kept: it may be needed to reach the host at all.
		env: {
			...process.env,
			GIT_TERMINAL_PROMPT: "0",
			GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? "ssh -o BatchMode=yes",
		},
	});
	const output = new OutputBuffer({ retain: "tail", maxBytes: OUTPUT_TAIL, maxLines: Number.POSITIVE_INFINITY });
	// Each pipe decodes its own bytes (a character split across chunks stays whole); the texts share one tail.
	for (const stream of [child.stdout, child.stderr]) {
		stream.setEncoding("utf8");
		stream.on("data", (text: string) => output.push(text));
	}
	// Settles with how the command ended, its spawn failing (a missing executable) too: the killer is joined either way.
	const ended = new Promise<Ended>((resolve) => {
		child.on("error", (error) => resolve({ kind: "failed", error }));
		child.on("close", (code) => resolve({ kind: "closed", code }));
	});
	let killing: Promise<void> | undefined;
	const kill = () => {
		killing = killTree(child);
	};
	signal?.addEventListener("abort", kill, { once: true });
	const end = await ended;
	signal?.removeEventListener("abort", kill);
	await killing;
	signal?.throwIfAborted();
	if (end.kind === "failed") throw end.error;
	if (end.code !== 0) throw new Error(`${what} failed (exit ${end.code}): ${output.snapshot().text.trim()}`);
}

/** How a command ended: closed with its exit code (null: killed by a signal), or failed to spawn. */
type Ended =
	| { readonly kind: "closed"; readonly code: number | null }
	| { readonly kind: "failed"; readonly error: Error };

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
	// The trusted System32 executable: cleanup does not depend on PATH.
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
