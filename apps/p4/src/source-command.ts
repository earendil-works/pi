// `p4 plugin install|remove|update|retry|check-updates|sources` (target §21, "Plugin sources"): the command's side of
// the control plugin's source commands over the Pi's socket. An install asks first (its preview, then "Install?"),
// `--yes` skips the question, and without a terminal and without `--yes` it is refused. Only a running server installs:
// a stopped Pi says how else to add a source. The exit is 1 when the answer says it failed (`sourceAnswer`'s rule).

import { type Artifact, type JsonValue, shownVersion } from "@earendil-works/p4/v1";
import type { Reply, ServerAnswer, ServerRequest } from "./local-socket.ts";
import type { CommandRun } from "./plugin-kit/commands.ts";

/** How the source verbs reach the Pi and the person. */
export type SourcePi = {
	/** The Pi's data directory, when it has one. */
	readonly dataDir: string | undefined;
	/** Asks the server on `dataDir` within `ms`. */
	ask(dataDir: string, request: ServerRequest, ms: number): Promise<Reply<ServerAnswer>>;
	/** Whether a person answers on a terminal. */
	readonly interactive: boolean;
	/** Asks the person `question`; their answer. */
	confirm(question: string): Promise<boolean>;
	/** The command's working folder: where a relative folder source is. */
	readonly cwd: string;
};

/** How long a change may take: a fetch and its dependencies (ten minutes each), then the rollout. */
const CHANGE_MS = 30 * 60_000;

/** How long the update checks may take: a run of every source, four at a time, each bounded. */
const CHECK_MS = 10 * 60_000;

/** How long reading the rows may take. */
const LIST_MS = 60_000;

/** What a stopped Pi says: only its server installs. */
const NOT_RUNNING = "not running: start it, or list the source in pi.json's plugins.sources";

/** What an install without a terminal and without `--yes` says. */
const NOT_INTERACTIVE = "not interactive: add --yes";

/** What a server answered: the command's JSON, or what went wrong in p4's words. */
type Answered =
	| { readonly kind: "answer"; readonly value: unknown }
	| { readonly kind: "failed"; readonly why: string };

/** `p4 plugin install <source> [--yes]`: the preview and the question (`yes`: none), then the install. */
export async function installCommand(source: string, yes: boolean, pi: SourcePi): Promise<CommandRun> {
	if (!yes && !pi.interactive) return failed(NOT_INTERACTIVE);
	if (yes)
		return changeRun(
			await command(pi, "plugin-install", { kind: "source", source, base: pi.cwd, turnOn: [] }, CHANGE_MS),
		);
	const looked = await command(pi, "plugin-look-up", { source, base: pi.cwd }, CHANGE_MS);
	if (looked.kind === "failed") return failed(looked.why);
	// The control plugin's `SourcePreview`, from this install's server on the owner's own socket.
	const preview = looked.value as Preview;
	if (preview.kind === "listed") return { output: `${preview.source} is a plugin source already\n`, code: 0 };
	if (preview.kind !== "ready") return failed(`${preview.kind}: ${preview.why}`);
	const lines = previewLines(preview);
	process.stdout.write(`${lines.join("\n")}\n`);
	if (!(await pi.confirm("Install? [y/N] "))) return { output: "not installed\n", code: 1 };
	return changeRun(
		await command(pi, "plugin-install", { kind: "ticket", ticket: preview.ticket, turnOn: [] }, CHANGE_MS),
	);
}

/** `p4 plugin remove|update|retry [<source>]`: the change and its lines. */
export async function changeCommand(
	name: "plugin-remove" | "plugin-update" | "plugin-retry",
	source: string | undefined,
	pi: SourcePi,
): Promise<CommandRun> {
	return changeRun(await command(pi, name, source === undefined ? {} : { source }, CHANGE_MS));
}

/** `p4 plugin check-updates|sources [--json]`: every source with its version and state (`check`: checked now). */
export async function rowsCommand(check: boolean, json: boolean, pi: SourcePi): Promise<CommandRun> {
	const answered = await command(
		pi,
		check ? "plugin-check-updates" : "plugin-sources",
		{},
		check ? CHECK_MS : LIST_MS,
	);
	if (answered.kind === "failed") return failed(answered.why);
	// The control plugin's `{ v: 1, sources: SourceRow[] }`, from this install's server on the owner's own socket.
	const listed = answered.value as { readonly v: 1; readonly sources: readonly Row[] };
	if (json) return { output: `${JSON.stringify(listed)}\n`, code: 0 };
	const width = Math.max(0, ...listed.sources.map(({ label }) => label.length));
	const lines = listed.sources.map((row) => {
		const version = row.running === null ? "—" : shownVersion(row.running);
		return `${row.label.padEnd(width)}  ${version.padEnd(12)}  ${rowState(row)}`.trimEnd();
	});
	return { output: lines.length === 0 ? "no plugin sources\n" : `${lines.join("\n")}\n`, code: 0 };
}

/** Command `name` with `args` on the Pi: its answer, or why there is none. */
async function command(pi: SourcePi, name: string, args: JsonValue, ms: number): Promise<Answered> {
	if (pi.dataDir === undefined) return { kind: "failed", why: NOT_RUNNING };
	const reply = await pi.ask(pi.dataDir, { kind: "command", name, args }, ms);
	if (reply.kind === "none") return { kind: "failed", why: NOT_RUNNING };
	if (reply.kind !== "answered") return { kind: "failed", why: `the Pi did not answer (${reply.kind})` };
	const { answer } = reply;
	switch (answer.kind) {
		case "answer":
			return answer;
		case "unknown":
			return { kind: "failed", why: `the Pi has no ${name} command: its control plugin is off or older` };
		case "failed":
			return { kind: "failed", why: answer.error };
		default:
			return { kind: "failed", why: `the Pi answered ${answer.kind}` };
	}
}

/** A change's run: its lines, exit 1 when it failed. */
function changeRun(answered: Answered): CommandRun {
	if (answered.kind === "failed") return failed(answered.why);
	// The control plugin's answer with `sourceAnswer`'s lines and verdict, from this install's server.
	const { lines, failed: wrong } = answered.value as { readonly lines: readonly string[]; readonly failed: boolean };
	return { output: lines.length === 0 ? "" : `${lines.join("\n")}\n`, code: wrong ? 1 : 0 };
}

/** A failure's run: its line, exit 1. */
function failed(why: string): CommandRun {
	return { output: `p4: ${why}\n`, code: 1 };
}

/** A preview as the command reads it (the control plugin's `SourcePreview`). */
type Preview =
	| {
			readonly kind: "ready";
			readonly ticket: string;
			readonly label: string;
			readonly artifact: Artifact;
			readonly plugins: readonly {
				readonly name: string;
				readonly title: string;
				readonly description: string;
				readonly version: string;
				readonly requires: readonly { readonly name: string; readonly state: string }[];
			}[];
			readonly warnings: readonly string[];
	  }
	| { readonly kind: "listed"; readonly source: string }
	| { readonly kind: "refused" | "failed"; readonly why: string };

/** A preview's lines: each plugin with its version and source, its description and requirements, then the warning. */
function previewLines(preview: Extract<Preview, { kind: "ready" }>): string[] {
	return [
		...preview.plugins.flatMap((plugin) => [
			`${plugin.title} (${plugin.name}) ${plugin.version}, from ${preview.label}`,
			...(plugin.description === "" ? [] : [`  ${plugin.description}`]),
			...plugin.requires.map(({ name, state }) => `  requires ${name} (${state})`),
		]),
		...preview.warnings.map((warning) => `warning: ${warning}`),
		"Its server code runs on this computer with access to all of this Pi's data.",
	];
}

/** A source's row as the command reads it (the control plugin's `SourceRow`). */
type Row = {
	readonly source: string;
	readonly label: string;
	readonly pinned: boolean;
	readonly running: Artifact | null;
	readonly state: { readonly kind: string; readonly why?: string; readonly step?: string; readonly range?: string };
	readonly update: null | {
		readonly result: {
			readonly kind: string;
			readonly to?: Artifact;
			readonly why?: string;
			readonly needs?: string;
		};
	};
};

/** What a row says of its source: its state when it isn't ready, else its last check, else pinned or nothing. */
function rowState(row: Row): string {
	const { state, update } = row;
	switch (state.kind) {
		case "failed":
			return `couldn't install: ${state.why} (p4 plugin retry ${row.source})`;
		case "working":
			return `${state.step}…`;
		case "pending":
			return `pending: ${state.why}`;
		case "missing":
			return "its folder is gone";
		case "refused":
			return `refused: ${state.why}`;
		case "needs_p4":
			return `needs p4 ${state.range}`;
		case "deps_changed":
			return "dependencies changed: run npm install in its folder, then restart this Pi";
	}
	const result = update?.result;
	if (result?.kind === "available" && result.to !== undefined) return `update available: ${shownVersion(result.to)}`;
	if (result?.kind === "blocked" && result.to !== undefined)
		return `${shownVersion(result.to)} needs p4 ${result.needs ?? "another version"}`;
	if (result?.kind === "failed") return `couldn't check: ${result.why ?? ""}`;
	return row.pinned ? "pinned" : "";
}
