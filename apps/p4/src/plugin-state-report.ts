// What the Pi's `pi.json` `plugins.off` and `plugins.on` entries did (target §21, "On and off"; `p4 config` prints it):
// the reporter `pi.plugin-state`'s entries for one generation, each judged against the plugins listed now and the
// rule's other sources. A name that is no plugin name, or one in both lists, is not applied; one the device policy
// denies, the base keeps on or the required set needs loses to them, saying so; a name no plugin has is kept, waiting
// for one; every other entry is applied. Value-free: an entry's text names the plugin, never another value.

import type { PluginName } from "@earendil-works/p4/v1";
import { pluginNameProblem } from "./api/v1/shared/plugin.ts";
import type { PluginSwitch } from "./api/v1/shared/plugin-state.ts";
import type { ConfigEntryReport, ConfigReport, ConfigState } from "./config/config-file.ts";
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
	const entry = (list: "off" | "on", other: readonly string[]) => (name: string, at: number) => ({
		at: `/plugins/${list}/${at}`,
		layer: "pi" as const,
		...outcomeOf(name, list === "on", other.includes(name), switches),
	});
	return {
		generation: state.generation,
		reporter: PLUGIN_STATE_REPORTER,
		entries: [...off.map(entry("off", on)), ...on.map(entry("on", off))],
	};
}

/** One entry's status and words: `name` asked on (`on`) or off, `inBoth` when the other list names it too. */
function outcomeOf(
	name: string,
	on: boolean,
	inBoth: boolean,
	switches: ReadonlyMap<PluginName, PluginSwitch>,
): Pick<ConfigEntryReport, "status" | "text"> {
	const problem = pluginNameProblem(name);
	if (problem !== undefined) return { status: "not-applied", text: `${name}: ${problem}` };
	if (inBoth) return { status: "not-applied", text: `${name} is in both plugins.off and plugins.on: both ignored` };
	// Checked above: a plugin name.
	const current = switches.get(name as PluginName);
	if (current === undefined) return { status: "waiting", text: `no plugin ${name} is installed: kept` };
	const asked = on ? "on" : "off";
	if (current.kind === "required") return { status: "not-applied", text: `${name} is required: it stays on` };
	if (current.kind === "locked" && current.by.kind === "denied")
		return { status: "not-applied", text: `${name} is denied by the device policy: it stays off` };
	if (current.kind === "locked" && current.by.kind === "base")
		return { status: "not-applied", text: `${name} is always on: ${current.by.reason}` };
	return { status: "applied", text: `${name} ${asked}: set in pi.json` };
}
