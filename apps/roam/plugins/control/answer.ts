// The control plugin's answers: to `apply` (`ApplyAnswer`, `/v1/server`), the apply's record and its lines, a record's
// one text (what `pi-roam apply` prints and the agents' apply tool's text); to a switch (`SwitchAnswer`: what `pi-roam
// plugin on|off` prints, the agents' switch tool's text), a refusal in words that say what to send instead; to `config`
// and `config-check` (the report, or a failure's own words: no error's text crosses the socket); the agents' restart
// tool's text; and a plugin source change's lines and whether it failed (`sourceAnswer`: the tools, their cards and
// `pi-roam plugin`).

import {
	type AppliedHost,
	type ApplyRecord,
	type Blocker,
	type ChangeAnswer,
	type Context,
	configSourceText,
	type JsonValue,
	type RequiredWhy,
	type Rollout,
	reportError,
	type SourceOutcome,
	type SwitchLock,
	type SwitchRefusal,
	type SwitchRequest,
	shownVersion,
} from "@earendil-works/pi-roam/v1";
import type { ApplyAnswer, ConfigCheck, SwitchAnswer } from "@earendil-works/pi-roam/v1/server";
import type { FailedStart } from "./agent-contract.ts";
import {
	type InstallAnswer,
	outcomeUnsettled,
	type PluginEntryStateKind,
	recordFailed,
	type SourceRow,
	type SourcesChanged,
	type SwitchedAnswer,
	type UpdateAnswer,
} from "./contract.ts";

/**
 * How a report names a plugin the record names by its Chord name: `name (path)` where the server knows its manifest's
 * name (`namedBy`, server side), else the Chord name alone (`AS_RECORDED`: what a record says, as stored).
 */
export type Named = (plugin: string) => string;

/** What an apply says of plugins whose `plugin.json` changed and that no host reports (`manifests`); none: nothing. */
export function manifestLines(manifests: readonly string[]): string[] {
	return manifests.length === 0 ? [] : [`plugin.json changed: ${manifests.join(", ")}`];
}

/** Each plugin by its Chord name, as the record has it. */
export const AS_RECORDED: Named = (plugin) => plugin;

/**
 * `record` with its lines, a restart needed naming `restartBy` as what applies it (`pi-roam restart`, a tool's name),
 * then the installs Apply left (one line for those waiting for `npm install`, one for those only a restart of Pi
 * loads), each plugin as `named` names it.
 */
export function applyAnswer(record: ApplyRecord, restartBy: string, named: Named = AS_RECORDED): ApplyAnswer {
	const { comparison, restartNeeded, stopped, installs } = record;
	return {
		...record,
		lines: [
			...record.steps.flatMap(({ name, hosts, unreported = [] }) => [
				...hosts.flatMap((host) => linesOf(name, host, named)),
				...(unreported.length === 0
					? []
					: [
							`${name}  failed to build (no host ran it): ${unreported.map(({ plugin }) => named(plugin)).join(", ")}`,
							...unreported.flatMap(({ lines }) => indented(lines)),
						]),
			]),
			...(stopped === null ? [] : [`stopped at its ${stopped.step} step`, ...indented(stopped.lines)]),
			...(restartNeeded.length === 0
				? []
				: [
						`restart needed: ${restartNeeded.join(", ")} (${restartBy} applies it once the checkout is installed and built)`,
					]),
			...(comparison.kind === "compared"
				? []
				: comparison.failed.map(({ base, error }) => `base not compared: ${base}: ${error}`)),
			...(installs === undefined || installs.waiting.length === 0
				? []
				: [`waiting for npm install: ${installs.waiting.map((plugin) => named(plugin)).join(", ")}`]),
			...(installs === undefined || installs.restart.length === 0
				? []
				: [`needs a restart of Pi: ${installs.restart.map((plugin) => named(plugin)).join(", ")}`]),
		],
	};
}

/**
 * What an answer says to send instead of a refused switch (the named plugins with `more` too, the named plugins alone),
 * and what applies a restart its rollout needs (`pi-roam restart`, a tool's name).
 */
export type SwitchHints = {
	also(named: readonly string[], more: readonly string[]): string;
	readonly alone: string;
	readonly restartBy: string;
	/** How the rollout's lines name each plugin (`AS_RECORDED` where the caller can't say more). */
	readonly named: Named;
};

/**
 * What a switch's `answer` to `request` says, one line each: a refusal's reasons (`hints` saying what to send instead);
 * else each plugin switched with its position and its state after where that says more, the rollout's lines (a restart needed naming `hints.restartBy`), and
 * what is still owed. `ok` only for `delivered`.
 */
export function switchAnswer(request: SwitchRequest, answer: SwitchedAnswer, hints: SwitchHints): SwitchAnswer {
	if (answer.kind === "refused") {
		return { ok: false, lines: answer.refusals.map((refusal) => refusalText(request, refusal, hints)) };
	}
	const states = new Map(answer.states.map(({ plugin, state }) => [plugin, state] as const));
	const lines = [
		...answer.switched.map(({ plugin, on }) => {
			const state = states.get(plugin);
			// Its state after, where it says more than its position.
			const said = state === undefined || state === "off" || state === "loaded" ? "" : `  ${STATE_WORDS[state]}`;
			return `${plugin}  ${on ? "on" : "off"}${said}`;
		}),
		...(answer.record === null ? [] : applyAnswer(answer.record, hints.restartBy, hints.named).lines),
	];
	if (answer.kind === "delivered") return { ok: true, lines };
	return {
		ok: false,
		lines: [...lines, `not delivered everywhere yet: ${answer.why} (Apply, or the same switch again)`],
	};
}

/** A plugin's state in a few words: after a switch, and in `pi-roam plugin list`'s notes. */
export const STATE_WORDS: Readonly<Record<PluginEntryStateKind, string>> = {
	refused: "refused",
	refused_running: "refused, still running",
	shadowed: "shadowed",
	off: "off",
	off_pending: "not removed everywhere yet",
	on_pending: "not running everywhere yet",
	needs_install: "needs install",
	failed: "failed",
	changed: "changed",
	loaded: "running",
};

/** One refusal of `request` in words, `hints` saying what to send instead of a request that needs more names. */
export function refusalText(request: SwitchRequest, refusal: SwitchRefusal, hints: SwitchHints): string {
	if (refusal.kind !== "also") return refusalReason(refusal);
	const named = request.plugins.join(", ");
	const more = request.on ? refusal.on : refusal.off;
	const how = `name them too (${hints.also(request.plugins, more)}), or switch ${named} alone (${hints.alone})`;
	return request.on ? `${named} needs ${more.join(", ")}: ${how}` : `${named} is needed by ${more.join(", ")}: ${how}`;
}

/** A refusal that names no other plugins to switch, in words. */
function refusalReason(refusal: Exclude<SwitchRefusal, { kind: "also" }>): string {
	switch (refusal.kind) {
		case "unknown":
			return `${refusal.name}: ${refusal.why}`;
		case "required":
			return `${refusal.plugin} is required: ${requiredText(refusal.why)}`;
		case "locked":
			return `${refusal.plugin} is locked: ${lockText(refusal.by)}`;
		case "blocked":
			return `${refusal.plugin} can't be switched: ${refusal.through.at(-1)} ${blockerText(refusal.reason)} (through ${[refusal.plugin, ...refusal.through].join(" → ")})`;
		case "identity":
			return refusal.words;
	}
}

/** Why a plugin is required, in words. */
function requiredText(why: RequiredWhy): string {
	switch (why.kind) {
		case "base":
			return "Pi needs it";
		case "admin":
			return `the device policy requires it (${configSourceText(why.origin)})`;
		case "admin_source":
			return `it comes from ${why.source}, which the device policy lists (${configSourceText(why.origin)})`;
		case "required_by":
			return `${why.parent} needs it, required by ${why.seed}`;
	}
}

/** What locks a switch, in words. */
function lockText(by: SwitchLock): string {
	switch (by.kind) {
		case "file":
			return `set in ${configSourceText(by.origin)}`;
		case "denied":
			return `denied by the device policy (${configSourceText(by.origin)})`;
		case "base":
			return `always on: ${by.reason}`;
	}
}

/** What blocks a plugin a switch would need, in words. */
function blockerText(reason: Blocker): string {
	switch (reason.kind) {
		case "denied":
			return `is denied by the device policy (${configSourceText(reason.origin)})`;
		case "locked":
			return `is locked: ${lockText(reason.by)}`;
		case "required":
			return `is required: ${requiredText(reason.why)}`;
		case "missing":
			return "is not installed";
	}
}

/** One host's lines: `<step>  <host>  <outcome>` (each failed plugin as `named` names it), then why, indented. */
function linesOf(step: string, host: AppliedHost, named: Named): string[] {
	const first = `${step}  ${host.host}`;
	switch (host.kind) {
		case "reloaded":
			if (host.failed.length === 0) return [`${first}  reloaded`];
			return [
				`${first}  failed: ${host.failed.map(({ plugin }) => named(plugin)).join(", ")}`,
				...host.failed.flatMap(({ lines }) => indented(lines)),
			];
		case "stopped":
			return [`${first}  stopped`];
		case "failed":
			return [`${first}  failed`, ...indented(host.lines)];
	}
}

/** `lines`, each indented under the line it belongs to. */
function indented(lines: readonly string[]): string[] {
	return lines.map((line) => `    ${line}`);
}

/**
 * What the restart tool answers once the server restarted: so, and the starts that died before it served (`failed`,
 * which its supervisor followed with another), with the server's `log` that says why.
 */
export function restartedText(failed: readonly FailedStart[], log: string): string {
	if (failed.length === 0) return "The server restarted; your run goes on.";
	const starts = failed.length === 1 ? "1 start" : `${failed.length} starts`;
	const exits = failed.map(({ at, exit }) => `${exit} at ${new Date(at).toISOString()}`).join(", ");
	return (
		`The server restarted, but ${starts} died before it served (${exits}) and its supervisor started it again; ` +
		`the server's log says why: ${log}. Your run goes on.`
	);
}

/**
 * The answer of `config` or `config-check`: the report `report` gives (as JSON), or, when it fails, a failure's own
 * words; the error itself only to the log (an error's text may quote a file).
 */
export async function configAnswer(report: () => Promise<ConfigCheck>, context: Context): Promise<JsonValue> {
	try {
		const { files, checked } = await report();
		// A report is JSON by its schema (`ConfigFileReport`); its optional fields' `undefined` is TypeScript's alone.
		return { files: [...files], checked } as JsonValue;
	} catch (error) {
		reportError("control: the config report failed", error, context);
		return { kind: "failed", text: "config: the report failed; see the log" };
	}
}

/**
 * A plugin source answer's lines and whether it failed: refused, failed, a pending outcome, an owed rollout, a failing
 * host or a stopped step (the record's lines, `applyAnswer`'s, naming `restartBy` as what applies a restart), and an
 * install's switch turning its requirements on (`switched`) refused or owed, all count as failed; listed already
 * doesn't.
 */
export function sourceAnswer(
	answer: InstallAnswer | SourcesChanged | UpdateAnswer,
	restartBy: string,
): { readonly lines: string[]; readonly failed: boolean } {
	switch (answer.kind) {
		case "listed":
			return { lines: [`${answer.source} is a plugin source already`], failed: false };
		case "refused":
		case "failed":
			return { lines: [`${answer.kind}: ${answer.why}`], failed: true };
		case "installed": {
			const rollout = rolloutLines(answer.rollout, restartBy);
			const restart = answer.restartNeeded ? [`restart needed: ${restartBy} loads its native modules`] : [];
			const switched = switchedLines(answer.switched);
			const sources = [answer, ...answer.with];
			return {
				lines: [
					...sources.map(({ label, outcome }) => outcomeLine(label, outcome)),
					...answer.notes,
					...rollout.lines,
					...switched.lines,
					...restart,
				],
				failed: rollout.failed || sources.some(({ outcome }) => outcomeUnsettled(outcome)) || switched.failed,
			};
		}
		case "asks":
			return { lines: [`${answer.preview.label}: ${answer.why}`], failed: true };
		case "updated": {
			const { lines, failed } = sourceAnswer(answer.changed, restartBy);
			return { lines: [...lines, ...answer.notes], failed };
		}
		case "changed": {
			const rollout = rolloutLines(answer.rollout, restartBy);
			const needed = answer.neededBy.map(({ plugin, requires }) => `${plugin} needs ${requires}, which is gone`);
			const restart = answer.restartNeeded ? [`restart needed: ${restartBy} applies it`] : [];
			// A change of no source: an update that found nothing newer.
			if (answer.sources.length === 0) return { lines: ["nothing to update"], failed: false };
			return {
				lines: [
					...answer.sources.map(({ label, outcome }) => outcomeLine(label, outcome)),
					...needed,
					...rollout.lines,
					...restart,
				],
				failed: rollout.failed || answer.sources.some(({ outcome }) => outcomeUnsettled(outcome)),
			};
		}
	}
}

/**
 * An install's switch turning its requirements on, as lines (each plugin turned on; else why not) and whether it
 * failed: refused or owed. None asked: nothing.
 */
function switchedLines(switched: ChangeAnswer | null): { readonly lines: string[]; readonly failed: boolean } {
	if (switched === null) return { lines: [], failed: false };
	switch (switched.kind) {
		case "refused":
			return {
				lines: switched.refusals.map(
					(refusal) =>
						`not turned on: ${refusal.kind === "also" ? `they need ${refusal.on.join(", ")} on too` : refusalReason(refusal)}`,
				),
				failed: true,
			};
		case "delivered":
			return { lines: switched.switched.map(({ plugin }) => `${plugin}  on`), failed: false };
		case "owed":
			return {
				lines: [
					...switched.switched.map(({ plugin }) => `${plugin}  on`),
					`not turned on everywhere yet: ${switched.why} (Apply, or the same switch again)`,
				],
				failed: true,
			};
	}
}

/** One source's outcome as a line, its label first. */
function outcomeLine(label: string, outcome: SourceOutcome): string {
	switch (outcome.kind) {
		case "installed":
			return `installed ${label} ${shownVersion(outcome.artifact)}`;
		case "updated":
			return `updated ${label} from ${shownVersion(outcome.from)} to ${shownVersion(outcome.to)}`;
		case "removed":
			return `removed ${label}`;
		case "retried":
			return outcome.artifact === null ? `retried ${label}` : `retried ${label}: ${shownVersion(outcome.artifact)}`;
		case "pending":
			return `pending ${label}: ${outcome.why}`;
		case "refused":
		case "failed":
			return `${outcome.kind} ${label}: ${outcome.why}`;
	}
}

/** A batch's rollout as lines (its record's, `applyAnswer`'s) and whether it failed: owed, a failing host, a stop. */
function rolloutLines(rollout: Rollout, restartBy: string): { readonly lines: string[]; readonly failed: boolean } {
	switch (rollout.kind) {
		case "none":
			return { lines: [], failed: false };
		case "applied":
			return rollout.record === null
				? { lines: [], failed: false }
				: { lines: applyAnswer(rollout.record, restartBy).lines, failed: recordFailed(rollout.record) };
		case "owed":
			return {
				lines: [
					`not rolled out yet: ${rollout.why}`,
					...(rollout.record === null ? [] : applyAnswer(rollout.record, restartBy).lines),
				],
				failed: true,
			};
	}
}

/** Every source's line: its label, its version running, and its state, its last check or that it's pinned. */
export function sourceRowLines(rows: readonly SourceRow[]): string[] {
	const width = Math.max(0, ...rows.map(({ label }) => label.length));
	return rows.map((row) => {
		const version = row.running === null ? "—" : shownVersion(row.running);
		return `${row.label.padEnd(width)}  ${version.padEnd(12)}  ${rowState(row)}`.trimEnd();
	});
}

/** What a row says of its source: its state when it isn't ready, else its last check, else pinned or nothing. */
function rowState(row: SourceRow): string {
	const { state } = row;
	switch (state.kind) {
		case "failed":
			return `couldn't install: ${state.why} (pi-roam plugin retry ${row.source})`;
		case "working":
			return `${state.step}…`;
		case "pending":
			return `pending: ${state.why}`;
		case "missing":
			return "its folder is gone";
		case "refused":
			return `refused: ${state.why}`;
		case "needs_pi_roam":
			return `needs Pi Roam ${state.range} (this is ${state.runs})`;
		case "deps_changed":
			return state.next === "apply"
				? "dependencies changed: run npm install in its folder, then Apply"
				: "dependencies changed: run npm install in its folder, then restart this Pi (it lists chord.external packages, which Node keeps loaded)";
		case "ready":
			break;
	}
	const result = row.update?.result;
	switch (result?.kind) {
		case "available":
			return `update available: ${shownVersion(result.to)}`;
		case "blocked":
			return `${shownVersion(result.to)} needs Pi Roam ${result.needs}`;
		case "failed":
			return `couldn't check: ${result.why}`;
		default:
			return row.pinned ? "pinned" : "";
	}
}
