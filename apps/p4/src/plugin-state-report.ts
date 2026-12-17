// What the Pi's `pi.json` `plugins.off` and `plugins.on` entries did (target §21, "On and off"; `p4 config` prints it):
// the reporter `pi.plugin-state`'s entries for one generation, each judged against the plugins listed now and the
// rule's other sources. A name that is no plugin name, or one in both lists, is not applied; an entry asking the other
// way from what the device policy denies, the base keeps on or the required set needs loses to it, saying so with the
// position in force; one asking what those hold applies; a name no plugin has is kept, waiting for one; every other
// entry is applied. Value-free: an entry's text names the plugin, never another value.

import { bool, type PluginName } from "@earendil-works/p4/v1";
import { pluginNameProblem } from "./api/v1/shared/plugin.ts";
import type { PluginSwitch } from "./api/v1/shared/plugin-state.ts";
import type { ConfigEntryReport, ConfigReport, ConfigState } from "./config/config-file.ts";
import { shownValue } from "./config/display.ts";
import { type PiConfig, PLUGIN_STATE_REPORTER } from "./config/pi-config.ts";
import { type ListedPlugin, type SwitchInputs, selectionOf } from "./plugin-switches.ts";

/**
 * The report of each entry of `state`'s Pi layer's `plugins.off` and `plugins.on` (its read value, or the last good one
 * while it is unreadable; none when absent), judged against `listed` under `inputs` (whose `file` is `state`'s). A
 * generation with no entries still gets its (empty) report, so a config check knows this reporter judged it.
 */
export function pluginStateReport<A>(
	state: ConfigState<PiConfig, A>,
	listed: readonly ListedPlugin[],
	inputs: SwitchInputs,
): ConfigReport {
	const layer = state.layers.pi;
	const plugins = (layer.kind === "read" ? layer.value : layer.kind === "unreadable" ? layer.held?.value : undefined)
		?.plugins;
	const off = plugins?.off ?? [];
	const on = plugins?.on ?? [];
	const switches = selectionOf(listed, inputs);
	const offNames = new Set(off);
	const onNames = new Set(on);
	const entry = (list: "off" | "on", other: ReadonlySet<string>) => (name: string, at: number) => ({
		at: `/plugins/${list}/${at}`,
		layer: "pi" as const,
		...outcomeOf(name, list === "on", other.has(name), switches),
	});
	return {
		generation: state.generation,
		reporter: PLUGIN_STATE_REPORTER,
		entries: [...off.map(entry("off", onNames)), ...on.map(entry("on", offNames))],
	};
}

/**
 * One entry's status and words: `name` asked on (`on`) or off, `inBoth` when the other list names it too. A stronger
 * source holding the asked position applies it anyway; one holding the other position wins, the entry not applied, with
 * the position in force (`effective`).
 */
function outcomeOf(
	name: string,
	on: boolean,
	inBoth: boolean,
	switches: ReadonlyMap<PluginName, PluginSwitch>,
): Pick<ConfigEntryReport, "status" | "text" | "rule" | "effective"> {
	const problem = pluginNameProblem(name);
	if (problem !== undefined) return { status: "not-applied", text: `${name}: ${problem}` };
	if (inBoth) return { status: "not-applied", text: `${name} is in both plugins.off and plugins.on: both ignored` };
	// Checked above: a plugin name.
	const current = switches.get(name as PluginName);
	if (current === undefined) return { status: "waiting", text: `no plugin ${name} is installed: kept` };
	const asked = on ? "on" : "off";
	const stronger = strongerOf(name, current);
	if (stronger === undefined) return { status: "applied", text: `${name} ${asked}: set in pi.json` };
	if (stronger.on === on) return { status: "applied", rule: "strongest", text: `${name} ${asked}: ${stronger.why}` };
	const effective = shownValue(stronger.on, bool());
	return {
		status: "not-applied",
		rule: "strongest",
		...(effective === undefined ? {} : { effective }),
		text: `${name} stays ${stronger.on ? "on" : "off"}: ${stronger.why}`,
	};
}

/** What holds `name`'s position over the Pi's file, when something does: the required set, the device policy, the base. */
function strongerOf(name: string, current: PluginSwitch): { readonly on: boolean; readonly why: string } | undefined {
	if (current.kind === "required") return { on: true, why: `${name} is required` };
	if (current.kind === "locked" && current.by.kind === "denied")
		return { on: false, why: `${name} is denied by the device policy` };
	if (current.kind === "locked" && current.by.kind === "base")
		return { on: true, why: `${name} is always on (${current.by.reason})` };
	return undefined;
}
