// The plugins as `pi-roam plugin list` and the agents' `list` tool show them (target §21, "On and off"): each listed
// plugin by its name, with its switch and its state by the Plugins page's one rule (`judgedRows`), what it requires and
// what those that are missing, off or too old lack; and the lines the command prints, with each plugin's source (a
// plugin source's label) and version. Read once per call from the base's views. And a switch's answer with each
// switched plugin's state after it (`switchedAnswer`), by the same rule.

import {
	type ChangeAnswer,
	type Context,
	configSourceText,
	type FollowAttach,
	type PluginName,
	type PluginNeed,
	type PluginSwitch,
} from "@earendil-works/pi-roam/v1";
import type { PluginListAnswer, PluginListRow, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { STATE_WORDS } from "./answer.ts";
import type { PluginEntryState, SwitchedAnswer } from "./contract.ts";
import { type EntryInputs, type JudgedRow, judgedRows, labelOf } from "./plugin-states.ts";

/** Every listed plugin (a row with a manifest) as the command and the tool show it, by name, with its lines. */
export async function pluginList(runtime: ServerRuntime, context: Context): Promise<PluginListAnswer> {
	const sources = await now(runtime.plugins.sources.listed, context);
	// Each plugin source's label by its link: a plugin's source is the link its Chord name starts with.
	const labels = new Map(sources.kind === "ready" ? sources.sources.map((each) => [each.repository, each.label]) : []);
	const listed: { readonly row: PluginListRow; readonly state: PluginEntryState; readonly shown: Shown }[] = [];
	for (const { row, state, switch: current, needs } of await judgedNow(runtime, context)) {
		if (row.manifest === null) continue;
		const { name, title, description, requires } = row.manifest;
		listed.push({
			row: {
				name,
				title,
				description,
				origin: row.origin,
				switch: current,
				state: state.kind,
				requires: [...requires],
				needs: needs.map(({ plugin }) => plugin),
				lacking: needs,
			},
			state,
			shown: { source: labels.get(row.plugin.split("/")[0] ?? "") ?? "", version: row.manifest.version },
		});
	}
	listed.sort((a, b) => (a.row.name < b.row.name ? -1 : a.row.name > b.row.name ? 1 : 0));
	return {
		plugins: listed.map(({ row }) => row),
		lines: listed.map(({ row, state, shown }) => lineOf(row, state, shown)),
	};
}

/**
 * `answer` (`ServerRuntime.plugins.change`'s to a switch) with each plugin it switched in its state now, by the page's
 * one rule (also one whose folder is refused now); a refusal as it is.
 */
export async function switchedAnswer(
	runtime: ServerRuntime,
	answer: ChangeAnswer,
	context: Context,
): Promise<SwitchedAnswer> {
	if (answer.kind === "refused") return answer;
	const judged = await judgedNow(runtime, context);
	const rows = runtime.plugins.rows();
	// Each switched plugin by the folder holding its name (its scope's winner): the chosen one, else the one folder
	// claiming it, refused now (its maker renamed, its manifest no longer whole); a shadowed copy never holds it. A name
	// no scope settles now (two folders claim it, it moved): the chosen row naming it, if any.
	const holderOf = (name: PluginName) => {
		const scope = rows.scopeOf(name);
		if (scope.kind === "refused")
			return judged.find(({ row }) => row.verdict.kind === "chosen" && row.manifest?.name === name);
		const { winner } = scope;
		return judged.find(({ row }) => row.plugin === winner.plugin && row.root === winner.root);
	};
	const states = answer.switched.flatMap(({ plugin }) => {
		const holder = holderOf(plugin);
		return holder === undefined ? [] : [{ plugin, state: holder.state.kind }];
	});
	return { ...answer, states };
}

/** Every row judged by the page's one rule over the base's values now. */
async function judgedNow(runtime: ServerRuntime, context: Context): Promise<JudgedRow[]> {
	const view = runtime.plugins;
	return judgedRows(view.rows().all, await inputsNow(runtime, context), labelOf(view.sources));
}

/** What a row's state is worked out from, as the base has it now. */
export async function inputsNow(runtime: ServerRuntime, context: Context): Promise<EntryInputs> {
	const view = runtime.plugins;
	const [marks, failures, applied, owed, projection] = await Promise.all([
		now(view.marks, context),
		now(view.failures, context),
		now(view.applied, context),
		now(view.owed, context),
		now(view.projection, context),
	]);
	return { marks, failures, applied, owed, projection, requiresFrom: view.rows().requiresFrom };
}

/** The value `attach` follows now, read once. */
export async function now<T>(attach: FollowAttach<T>, context: Context): Promise<T> {
	const attached = await attach({ advance: () => {}, end: () => {} }, context);
	attached?.detach();
	// A base view always attaches with its value.
	return attached!.value;
}

/** What a line shows of a plugin beside its row: its plugin source's label (none: no source) and its version. */
type Shown = { readonly source: string; readonly version: string };

/** One plugin's line: where it comes from, its name, its position, its source and version, and how it stands. */
function lineOf(row: PluginListRow, state: PluginEntryState, shown: Shown): string {
	const position = row.switch === null ? state.kind : positionOf(row.switch);
	// One that is off needs nothing now: turning it on says what it needs.
	const needs = row.switch !== null && positionOf(row.switch) === "off" ? [] : row.lacking.map(needText);
	const notes = [lockOf(row.switch), stateText(state), ...needs].filter((note) => note !== undefined);
	return [
		row.origin.padEnd(10),
		row.name.padEnd(24),
		position.padEnd(10),
		shown.source.padEnd(24),
		shown.version.padEnd(10),
		notes.join("; "),
	]
		.join(" ")
		.trimEnd();
}

/** What a requirement lacks, in words, with the way out. */
export function needText({ plugin, state, source, atLeast }: PluginNeed): string {
	const newer = atLeast === null ? "" : ` ${atLeast} or newer`;
	switch (state) {
		case "missing":
			return source === null
				? `needs ${plugin}, not installed`
				: `needs ${plugin}${newer}, not installed (pi-roam plugin install ${source.request})`;
		case "off":
			return `needs ${plugin}, off`;
		case "old":
			return `needs ${plugin}${newer}: update it`;
	}
}

/** A switch's position in a word or two. */
function positionOf(current: PluginSwitch): string {
	if (current.kind === "required") return "required";
	if (current.kind === "locked" && current.by.kind === "base") return `always on (${current.by.reason})`;
	return current.on ? "on" : "off";
}

/** What locks a switch, when something does (the base's always-on says it in its position). */
function lockOf(current: PluginSwitch | null): string | undefined {
	if (current?.kind !== "locked") return undefined;
	switch (current.by.kind) {
		case "file":
			return `set in ${configSourceText(current.by.origin)}`;
		case "denied":
			return `denied by device policy (${configSourceText(current.by.origin)})`;
		case "base":
			return undefined;
	}
}

/** A state worth saying beside the position: what isn't simply on or off. */
function stateText(state: PluginEntryState): string | undefined {
	switch (state.kind) {
		case "refused":
		case "refused_running":
			return `${STATE_WORDS[state.kind]}: ${state.reason}`;
		case "needs_install":
			return state.next === "apply" ? STATE_WORDS.needs_install : `${STATE_WORDS.needs_install}, then a restart`;
		case "off":
		case "loaded":
			return undefined;
		default:
			return STATE_WORDS[state.kind];
	}
}
