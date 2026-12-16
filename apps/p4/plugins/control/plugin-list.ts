// The plugins as `p4 plugin list` and the agents' `list` tool show them (target §21, "On and off"): each listed plugin
// by its name, with its switch and its state by the Plugins page's one rule (`entryState`), what it requires and which
// of those are off; and the lines the command prints. Read once per call from the base's views.

import {
	type Context,
	configSourceText,
	type FollowAttach,
	type JsonValue,
	type PluginName,
	type PluginSwitch,
} from "@earendil-works/p4/v1";
import type { PluginListAnswer, PluginListRow, ServerRuntime } from "@earendil-works/p4/v1/server";
import type { PluginEntryState } from "./contract.ts";
import { entryState } from "./plugin-states.ts";

/** Every listed plugin (a row with a manifest) as the command and the tool show it, by name, with its lines. */
export async function pluginList(runtime: ServerRuntime, context: Context): Promise<PluginListAnswer> {
	const view = runtime.plugins;
	const [marks, failures, applied, owed] = await Promise.all([
		now(view.marks, context),
		now(view.failures, context),
		now(view.applied, context),
		now(view.owed, context),
	]);
	const rows = view.rows().all;
	const on = new Map<PluginName, boolean>();
	for (const row of rows)
		if (row.manifest !== null && row.switch !== null) on.set(row.manifest.name, isOn(row.switch));
	const listed: { readonly row: PluginListRow; readonly state: PluginEntryState }[] = [];
	for (const row of rows) {
		if (row.manifest === null) continue;
		const { name, title, description, requires } = row.manifest;
		const state = entryState(row, { marks, failures, applied, owed });
		const needs = requires.filter((each) => on.get(each) !== true);
		listed.push({
			row: {
				name,
				title,
				description,
				origin: row.origin,
				switch: row.switch,
				state: state.kind,
				requires: [...requires],
				needs,
			},
			state,
		});
	}
	listed.sort((a, b) => (a.row.name < b.row.name ? -1 : a.row.name > b.row.name ? 1 : 0));
	return { plugins: listed.map(({ row }) => row), lines: listed.map(({ row, state }) => lineOf(row, state)) };
}

/** Whether `current` selects its plugin: required, or on. */
function isOn(current: PluginSwitch): boolean {
	return current.kind === "required" || current.on;
}

/** The value `attach` follows now, read once. */
async function now<T extends JsonValue>(attach: FollowAttach<T>, context: Context): Promise<T> {
	const attached = await attach({ advance: () => {}, end: () => {} }, context);
	attached?.detach();
	// A base view always attaches with its value.
	return attached!.value as T;
}

/** One plugin's line: where it comes from, its name, its position, and what else says how it stands. */
function lineOf(row: PluginListRow, state: PluginEntryState): string {
	const position = row.switch === null ? state.kind : positionOf(row.switch);
	const notes = [lockOf(row.switch), stateText(state)].filter((note) => note !== undefined);
	return [row.origin.padEnd(10), row.name.padEnd(24), position.padEnd(10), notes.join("; ")].join(" ").trimEnd();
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
			return `refused: ${state.reason}`;
		case "shadowed":
			return "shadowed";
		case "off_pending":
			return "not removed everywhere yet";
		case "on_pending":
			return "not running everywhere yet";
		case "needs_install":
			return "needs install";
		case "failed":
			return "failed";
		case "changed":
			return "changed";
		case "off":
		case "loaded":
			return undefined;
	}
}
