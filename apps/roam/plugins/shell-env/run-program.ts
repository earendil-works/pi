// The one runner of programs for server code that reads what a program prints: the login shell's read here, the model
// providers' key commands (`@earendil-works/pi-roam/v1/server/shell-env`). Each caller passes its own limits and texts. The
// program's input is closed and both its outputs are piped and bounded. On POSIX it runs in a process group of its own,
// killed whole (`SIGKILL`) at the deadline or when the caller's signal ends; both pipes are destroyed then and the call
// settles at once, whatever a descendant in another group still holds. On Windows the program itself is killed
// (`child.kill`): a descendant it started may outlive the deadline. A failure rejects with a `ProgramFailed`: why
// (`reason`, data a caller tells apart) and the caller's text for it, never the command or anything it printed.

import { type ChildProcessByStdio, spawn } from "node:child_process";
import type { Readable } from "node:stream";

/** What a program run printed: its exit code (`null`: killed by a signal), its output and its errors. */
export type ProgramOutput = { readonly code: number | null; readonly stdout: Buffer; readonly stderr: Buffer };

/** Why a run failed: it could not start, ran past its deadline, printed more than its bound, or its signal ended. */
export type ProgramFailure = "start" | "long" | "much" | "stopped";

/** A run's failure: why (`reason`), with the caller's text for it (`ProgramTexts`) as its message. */
export class ProgramFailed extends Error {
	readonly reason: ProgramFailure;

	constructor(reason: ProgramFailure, text: string) {
		super(text);
		this.reason = reason;
	}
}

/**
 * The texts a run's failures carry as their messages, one per reason (`ProgramFailure`): it could not start (`start`),
 * ran past its deadline (`long`), printed more than its bound on either output (`much`), or its caller's signal ended
 * (`stopped`).
 */
export type ProgramTexts = {
	readonly start: string;
	readonly long: string;
	readonly much: string;
	readonly stopped: string;
};

/**
 * How a program runs: its environment and working folder, its deadline, the bound of each output (bytes), the caller's
 * signal (its end kills the program) and the texts a failure rejects with.
 */
export type ProgramOptions = {
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly cwd: string;
	readonly timeoutMs: number;
	readonly maxBytes: number;
	readonly signal?: AbortSignal;
	readonly texts: ProgramTexts;
};

/**
 * Runs program `file` with `args` as `options` say, its input closed; answers what it printed and its exit code, or
 * rejects with a `ProgramFailed` (its reason, the caller's text for it) when it can't start, prints too much, runs too
 * long or its signal ends, killed then.
 */
export function runProgram(file: string, args: readonly string[], options: ProgramOptions): Promise<ProgramOutput> {
	const { env, cwd, timeoutMs, maxBytes, signal, texts } = options;
	if (signal?.aborted === true) return Promise.reject(new ProgramFailed("stopped", texts.stopped));
	return new Promise((resolve, reject) => {
		const posix = process.platform !== "win32";
		let child: ChildProcessByStdio<null, Readable, Readable>;
		try {
			child = spawn(file, args, { env, cwd, stdio: ["ignore", "pipe", "pipe"], detached: posix, windowsHide: true });
		} catch {
			// Refused before it started (a NUL in an argument): the caller's text, never Node's quoting the argument.
			reject(new ProgramFailed("start", texts.start));
			return;
		}
		const { stdout, stderr } = child;
		const out: Buffer[] = [];
		const err: Buffer[] = [];
		const sizes = { out: 0, err: 0 };
		const kill = () => {
			try {
				if (posix && child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
				else child.kill("SIGKILL");
			} catch {
				// Gone already.
			}
		};
		let settled = false;
		const finish = () => {
			settled = true;
			clearTimeout(timer);
			signal?.removeEventListener("abort", stopped);
		};
		// Once: a descendant in another process group (the kill misses it) may hold the pipes open and go on printing,
		// so each is destroyed (its writer then gets EPIPE) and what was read dropped.
		const fail = (reason: ProgramFailure) => {
			if (settled) return;
			finish();
			kill();
			for (const stream of [stdout, stderr]) stream.destroy();
			out.length = 0;
			err.length = 0;
			reject(new ProgramFailed(reason, texts[reason]));
		};
		const stopped = () => fail("stopped");
		const timer = setTimeout(() => fail("long"), timeoutMs);
		signal?.addEventListener("abort", stopped, { once: true });
		stdout.on("data", (chunk: Buffer) => {
			sizes.out += chunk.length;
			if (sizes.out > maxBytes) fail("much");
			else out.push(chunk);
		});
		stderr.on("data", (chunk: Buffer) => {
			sizes.err += chunk.length;
			if (sizes.err > maxBytes) fail("much");
			else err.push(chunk);
		});
		child.on("error", () => fail("start"));
		child.on("close", (code) => {
			if (settled) return;
			finish();
			resolve({ code, stdout: Buffer.concat(out), stderr: Buffer.concat(err) });
		});
	});
}
