// A key value's command (`"!command"` in models.json or an owner's key value), run for one request through shell-env's
// one runner: `/bin/sh -c <command>` (Windows: `cmd.exe /d /s /c`), in the server user's home folder, with the server's
// environment, for at most 10 seconds (pi's), its output bounded to 64 KiB and trimmed (empty: a failure, as pi), what
// it wrote to its errors dropped. One run per request, nothing shared between requests (pi's rule: a rotating or
// single-use output stays right). Its output never leaves memory and no failure says the command or what it printed.

import { homedir } from "node:os";
import { type ProgramTexts, runProgram } from "@earendil-works/p4/v1/server/shell-env";

/** What a command's run came to: its output, why it gave none, or that the request ended first. */
export type CommandResult =
	| { readonly kind: "value"; readonly value: string }
	| { readonly kind: "failed"; readonly why: CommandFailure }
	| { readonly kind: "stopped" };

/** Why a command gave no key: its exit code, it could not start, ran too long, printed too much, or printed nothing. */
export type CommandFailure =
	| { readonly kind: "exit"; readonly code: number | null }
	| { readonly kind: "start" | "long" | "much" | "empty" };

/** How long a key's command may run (pi's). */
const COMMAND_TIMEOUT_MS = 10_000;

/** How much a key's command may print on each output. */
const COMMAND_MAX_BYTES = 64 * 1024;

/** The runner's texts, each telling one failure apart (no command or output in any). */
const TEXTS: ProgramTexts = {
	start: "providers: a key command could not start",
	long: "providers: a key command took too long",
	much: "providers: a key command printed too much",
	stopped: "providers: a key command was stopped",
};

/** Runs key command `command` for one request; `signal` (the request's) kills it when it ends first. */
export async function runKeyCommand(command: string, signal: AbortSignal): Promise<CommandResult> {
	const [file, args] =
		process.platform === "win32" ? ["cmd.exe", ["/d", "/s", "/c", command]] : ["/bin/sh", ["-c", command]];
	try {
		const output = await runProgram(file, args, {
			env: process.env,
			cwd: homedir(),
			timeoutMs: COMMAND_TIMEOUT_MS,
			maxBytes: COMMAND_MAX_BYTES,
			signal,
			texts: TEXTS,
		});
		if (output.code !== 0) return { kind: "failed", why: { kind: "exit", code: output.code } };
		const value = output.stdout.toString("utf8").trim();
		return value === "" ? { kind: "failed", why: { kind: "empty" } } : { kind: "value", value };
	} catch (error) {
		// The runner rejects with one of `TEXTS` only.
		switch ((error as Error).message) {
			case TEXTS.stopped:
				return { kind: "stopped" };
			case TEXTS.long:
				return { kind: "failed", why: { kind: "long" } };
			case TEXTS.much:
				return { kind: "failed", why: { kind: "much" } };
			default:
				return { kind: "failed", why: { kind: "start" } };
		}
	}
}
