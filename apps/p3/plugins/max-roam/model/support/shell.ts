// User shell commands (`!cmd`, `!!cmd`; p2-tui-port.md section 10.8) as Durable entries (browser-safe). A finished
// command is placed as a `p2.shell` entry through a write submission: it never starts a run. With `includeInContext`
// (`!`) the entry also carries a user model message, pi's `bashExecutionToText`, so the agent sees it on its next run;
// `!!` entries are display-only. The data never has a `text` field, so readers never take it for a person's message.
// (Ported: only the entry kind, the schema and `shellData` of the source file are needed here.)

import { bool, num, obj, opt, type Static, str } from "@earendil-works/p3/v1";
import { AuthorSchema } from "./input.ts";
import { guard, open } from "./schema.ts";

/** Entry kind of a finished user shell command. */
export const SHELL_ENTRY = "p2.shell";

export const ShellDataSchema = open(
	obj({
		author: AuthorSchema,
		command: str(),
		/** The retained tail of stdout and stderr, as they arrived. */
		output: str(),
		/** Absent when the command did not end by itself (cancelled, failed to start, timed out). */
		exitCode: opt(num()),
		cancelled: bool(),
		/** Earlier output was dropped from `output`. */
		truncated: bool(),
		/** Where the environment kept the complete output, when it spilled (a path on the machine the command ran on). */
		fullOutputPath: opt(str()),
		/** `!` (true) or `!!` (false). */
		includeInContext: bool(),
		/** Why it did not run or finish, e.g. a start failure. */
		error: opt(str()),
	}),
);
export type ShellData = Static<typeof ShellDataSchema>;

const isShellData = guard(ShellDataSchema);

export const shellData = (data: unknown): ShellData | undefined => (isShellData(data) ? data : undefined);
