// What the agents' calls wait for before they answer (`TerminalWait`): the output quiet for a while, the program's
// end, or the new output, as plain text, matching a pattern; at most a timeout each (a timeout is no error). A wait
// also ends when the program ends or the terminal closes, and when the call is cancelled (its context's abort). And the
// wait before a new terminal's command is typed: its shell's first prompt out (`shellReady`).

import type { Context } from "@earendil-works/p4/v1";
import type { TerminalWait } from "./contract.ts";
import { plainText } from "./plain-text.ts";
import type { RunningTerminal } from "./running.ts";

/** Why a wait ended. */
export type Waited = "quiet" | "exit" | "match" | "timeout" | "closed";

/** How long without output a `quiet` wait waits when the call names no time. */
const DEFAULT_QUIET_MS = 500;

/** A `match` tests the plain text of at most this much of the latest output. */
const MATCH_WINDOW = 64 * 1024;

/** How long output may settle before a `match` tests it: output comes in many small chunks. */
const MATCH_SETTLE_MS = 50;

/**
 * Waits on `terminal` as `wait` asks, for the output from `from` on; rejects with `context`'s abort reason. A pattern
 * that isn't one rejects before it waits.
 */
export function waitFor(
	terminal: RunningTerminal,
	from: number,
	wait: TerminalWait,
	context: Context,
): Promise<Waited> {
	const pattern = wait.until === "match" ? new RegExp(wait.pattern, wait.ignoreCase ? "mi" : "m") : undefined;
	const signal = context.abortSignal;
	return new Promise((resolve, reject) => {
		let quiet: ReturnType<typeof setTimeout> | undefined;
		let check: ReturnType<typeof setTimeout> | undefined;
		const matches = () => {
			const { bytes } = terminal.ring.since(Math.max(from, terminal.ring.end - MATCH_WINDOW));
			return pattern?.test(plainText(new TextDecoder().decode(bytes))) === true;
		};
		const settle = () => {
			clearTimeout(timeout);
			clearTimeout(quiet);
			clearTimeout(check);
			unwatch();
			signal?.removeEventListener("abort", abort);
		};
		const finish = (why: Waited) => {
			settle();
			resolve(why);
		};
		const abort = () => {
			settle();
			reject(signal?.reason);
		};
		const changed = () => {
			if (terminal.closed) finish(pattern !== undefined && matches() ? "match" : "closed");
			else if (terminal.ended) finish(pattern !== undefined && matches() ? "match" : "exit");
			else if (wait.until === "quiet") {
				clearTimeout(quiet);
				quiet = setTimeout(() => finish("quiet"), wait.quietMs ?? DEFAULT_QUIET_MS);
			} else if (pattern !== undefined && check === undefined) {
				check = setTimeout(() => {
					check = undefined;
					if (matches()) finish("match");
				}, MATCH_SETTLE_MS);
			}
		};
		const timeout = setTimeout(() => finish("timeout"), wait.timeoutMs);
		const unwatch = terminal.watch(changed);
		if (signal?.aborted === true) {
			abort();
			return;
		}
		signal?.addEventListener("abort", abort, { once: true });
		if (pattern !== undefined && matches()) finish("match");
		else changed();
	});
}

/** How long a shell may take to print its first prompt before a command is typed anyway. */
const SHELL_READY_MS = 5000;

/** The pause in output after the shell started printing that says its prompt is out. */
const SHELL_SETTLE_MS = 150;

/**
 * Resolves once `terminal`'s shell printed its first output and paused, ended or closed, or after `SHELL_READY_MS`:
 * typed ahead, a shell without a line editor prints its prompt after the echoed command, so a command's output would
 * start on the prompt's line.
 */
export function shellReady(terminal: RunningTerminal): Promise<void> {
	return new Promise((resolve) => {
		let settle: ReturnType<typeof setTimeout> | undefined;
		const finish = () => {
			clearTimeout(timeout);
			clearTimeout(settle);
			unwatch();
			resolve();
		};
		const changed = () => {
			if (terminal.closed || terminal.ended) finish();
			else if (terminal.ring.end > 0) {
				clearTimeout(settle);
				settle = setTimeout(finish, SHELL_SETTLE_MS);
			}
		};
		const timeout = setTimeout(finish, SHELL_READY_MS);
		const unwatch = terminal.watch(changed);
		changed();
	});
}
