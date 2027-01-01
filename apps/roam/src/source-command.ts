// `pi-roam plugin install|remove|update|retry|check-updates|sources` (target §21, "Plugin sources"): the command's side
// of the control plugin's source commands over the Pi's socket. An install asks first (its preview with all that comes
// with it, then "Install?": one yes for all of it), an update when it does more than update that source, a removal when
// other plugins need its own; `--yes` skips an install's and an update's question. Without a terminal an install without
// `--yes` is refused, such an update left, a removal made. Only a running server installs: a stopped Pi says how else to
// add a source. The exit is 1 when the answer says it failed (`sourceAnswer`'s rule).

import { type Artifact, type JsonValue, shownVersion } from "@earendil-works/pi-roam/v1";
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

/** What a server answered: the command's JSON, or what went wrong in Pi Roam's words. */
type Answered =
	| { readonly kind: "answer"; readonly value: unknown }
	| { readonly kind: "failed"; readonly why: string };

/** `pi-roam plugin install <source> [--yes]`: the preview and the question (`yes`: none), then the install. */
export async function installCommand(source: string, yes: boolean, pi: SourcePi): Promise<CommandRun> {
	if (!yes && !pi.interactive) return failed(NOT_INTERACTIVE);
	if (yes)
		return changeRun(
			await command(pi, "plugin-install", { kind: "source", source, base: pi.cwd, turnOn: [] }, CHANGE_MS),
		);
	const looked = await command(pi, "plugin-preview", { source, base: pi.cwd }, CHANGE_MS);
	if (looked.kind === "failed") return failed(looked.why);
	// The control plugin's `SourcePreview`, from this install's server on the owner's own socket.
	const preview = looked.value as Preview;
	if (preview.kind === "listed") return { output: `${preview.source} is a plugin source already\n`, code: 0 };
	if (preview.kind !== "ready") return failed(`${preview.kind}: ${preview.why}`);
	return askedRun(preview, "Install? [y/N] ", "not installed", pi);
}

/** Shows `preview` and asks `question`: the install of its ticket, or `declined`. */
async function askedRun(
	preview: Extract<Preview, { kind: "ready" }>,
	question: string,
	declined: string,
	pi: SourcePi,
): Promise<CommandRun> {
	const lines = previewLines(preview);
	process.stdout.write(`${lines.join("\n")}\n`);
	if (!(await pi.confirm(question))) {
		// Declined: the looked-up copy goes now, not at its ticket's hour (nothing to say if that fails).
		await command(pi, "plugin-cancel", { ticket: preview.ticket }, CHANGE_MS);
		return { output: `${declined}\n`, code: 1 };
	}
	return changeRun(
		await command(pi, "plugin-install", { kind: "ticket", ticket: preview.ticket, turnOn: [] }, CHANGE_MS),
	);
}

/**
 * `pi-roam plugin update [<source>] [--yes]`: the update; one that would bring or update others, or take a plugin away,
 * shows all it does and asks first (`yes`: does it; without a terminal it is left, saying why).
 */
export async function updateCommand(source: string | undefined, yes: boolean, pi: SourcePi): Promise<CommandRun> {
	const args: { [name: string]: JsonValue } = source === undefined ? {} : { source, base: pi.cwd };
	if (yes) args.may = "yes";
	else if (pi.interactive) args.may = "ask";
	const answered = await command(pi, "plugin-update", args, CHANGE_MS);
	if (answered.kind === "failed") return failed(answered.why);
	// The control plugin's `UpdateAnswer` or `SourcesChanged`, from this install's server on the owner's own socket.
	const answer = answered.value as
		| { readonly kind: "asks"; readonly preview: Extract<Preview, { kind: "ready" }> }
		| { readonly kind: "changed" };
	return answer.kind === "asks" ? askedRun(answer.preview, "Update? [y/N] ", "not updated", pi) : changeRun(answered);
}

/** `pi-roam plugin retry <source>`: the change and its lines. */
export async function retryCommand(source: string, pi: SourcePi): Promise<CommandRun> {
	// The source as written: its key, its label, or what added it (a relative folder from here).
	return changeRun(await command(pi, "plugin-retry", { source, base: pi.cwd }, CHANGE_MS));
}

/** `pi-roam plugin remove <source>`: the removal; in a terminal asked first where other plugins need its own. */
export async function removeCommand(source: string, pi: SourcePi): Promise<CommandRun> {
	const named = { source, base: pi.cwd };
	const answered = await command(pi, "plugin-remove", pi.interactive ? { ...named, ask: true } : named, CHANGE_MS);
	if (answered.kind === "failed") return failed(answered.why);
	// The control plugin's answer, from this install's server on the owner's own socket.
	const { kind, lines } = answered.value as { readonly kind: string; readonly lines: readonly string[] };
	if (kind !== "asks") return changeRun(answered);
	process.stdout.write(`${lines.join("\n")}\n`);
	if (!(await pi.confirm("Remove it anyway? [y/N] "))) return { output: "not removed\n", code: 1 };
	return changeRun(await command(pi, "plugin-remove", named, CHANGE_MS));
}

/** `pi-roam plugin check-updates|sources [--json]`: every source with its version and state (`check`: checked now). */
export async function rowsCommand(check: boolean, json: boolean, pi: SourcePi): Promise<CommandRun> {
	const answered = await command(
		pi,
		check ? "plugin-check-updates" : "plugin-sources",
		{},
		check ? CHECK_MS : LIST_MS,
	);
	if (answered.kind === "failed") return failed(answered.why);
	// The control plugin's `{ v: 1, sources: SourceRow[], lines }`, from this install's server on the owner's own socket.
	const { v, sources, lines } = answered.value as {
		readonly v: 1;
		readonly sources: readonly JsonValue[];
		readonly lines: readonly string[];
	};
	if (json) return { output: `${JSON.stringify({ v, sources })}\n`, code: 0 };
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
			return {
				kind: "failed",
				why: `the Pi has no ${name} command: it runs older code (pi-roam restart), or its control plugin is off`,
			};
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
	return { output: `pi-roam: ${why}\n`, code: 1 };
}

/** One source of a preview: the one asked for, or one that comes with it. */
type PreviewSource = {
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
};

/** A preview as the command reads it (the control plugin's `SourcePreview`). */
type Preview =
	| ({
			readonly kind: "ready";
			readonly ticket: string;
			/** An update's: what the source runs now. */
			readonly replaces: Artifact | null;
			/** The plugins here and off that it requires: the command leaves them off. */
			readonly offered: readonly string[];
			/** What comes with it; `replaces`: what one that is here already runs now. */
			readonly with: readonly (PreviewSource & { readonly replaces: Artifact | null })[];
	  } & PreviewSource)
	| { readonly kind: "listed"; readonly source: string }
	| { readonly kind: "refused" | "failed"; readonly why: string };

/**
 * A preview's lines: each plugin with its version and source, its description and requirements, then what comes with it
 * the same way, then the warnings.
 */
function previewLines(preview: Extract<Preview, { kind: "ready" }>): string[] {
	const brought = preview.with;
	// None from a server still running the code from before updates asked.
	const from = preview.replaces ?? null;
	return [
		...(from === null ? [] : [`updated from ${shownVersion(from)} to ${shownVersion(preview.artifact)}:`]),
		...sourceLines(preview, "", preview.offered),
		...brought.flatMap((source) => [
			source.replaces === null
				? `comes with it, version ${shownVersion(source.artifact)}:`
				: `comes with it, updated from ${shownVersion(source.replaces)} to ${shownVersion(source.artifact)}:`,
			...sourceLines(source, "  ", preview.offered),
		]),
		...[preview, ...brought].flatMap(({ warnings }) => warnings.map((warning) => `warning: ${warning}`)),
		brought.length === 0
			? "Its server code runs on this computer with access to all of this Pi's data."
			: "The server code of all of them runs on this computer with access to all of this Pi's data.",
	];
}

/** One source's plugins, each line after `indent`; `off`: the required ones that stay off. */
function sourceLines({ label, plugins }: PreviewSource, indent: string, off: readonly string[]): string[] {
	const word = (name: string, state: string) =>
		state === "added" || state === "updated"
			? `${state === "added" ? "comes" : "updated"} with it${off.includes(name) ? ", stays off" : ""}`
			: state;
	return plugins.flatMap((plugin) => [
		`${indent}${plugin.title} (${plugin.name}) ${plugin.version}, from ${label}`,
		...(plugin.description === "" ? [] : [`${indent}  ${plugin.description}`]),
		...plugin.requires.map(({ name, state }) => `${indent}  requires ${name} (${word(name, state)})`),
	]);
}
