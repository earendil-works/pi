// How the harness's worker registries compose (`contract.worker.ts`): the always-installed extensions by name,
// Durable's run settings with one owner per field, and the session's inputs that one plugin gives (the holding, the
// settings).

import type { ComposeContext, RegistryTable, TableItem } from "@earendil-works/pi-roam/v1";
import type { Extension } from "@earendil-works/pi-roam/v1/worker";
import type { RunSettings } from "./contract.worker.ts";

/**
 * `HarnessPlugins`' value: every contribution's extensions by name, in table order (by plugin name); a name taken
 * already, by another plugin or the same contribution, is reported and the first keeps it.
 */
export function pluginsByName(
	table: RegistryTable<readonly Extension[]>,
	{ report }: ComposeContext,
): ReadonlyMap<string, TableItem<Extension>> {
	const byName = new Map<string, TableItem<Extension>>();
	for (const { value, plugin } of table) {
		for (const extension of value) {
			const taken = byName.get(extension.name);
			if (taken !== undefined) {
				report({
					message: `the extension "${extension.name}" is contributed twice`,
					plugins: [taken.plugin, plugin],
				});
				continue;
			}
			byName.set(extension.name, { value: extension, plugin });
		}
	}
	return byName;
}

/**
 * The run settings Pi Roam gives where no plugin sets them: every queued steer joins the run at its next step together,
 * and every queued follow-up starts one next run together (Durable's default places one per turn: two subagents'
 * reports, or two corrections typed while the agent works, would each get a turn of their own).
 */
const PI_ROAM_RUN_SETTINGS: RunSettings = { steeringMode: "all", followUpMode: "all" };

/**
 * `HarnessSettings`' value: each top-level field from the first contribution (by plugin name) that sets it; another
 * that sets it too is reported, that field of it left out. An object field is one field (not merged across plugins).
 * A field no contribution sets is Pi Roam's (`PI_ROAM_RUN_SETTINGS`), else Durable's default.
 */
export function runSettings(table: RegistryTable<RunSettings>, { report }: ComposeContext): RunSettings {
	const settings: Record<string, unknown> = {};
	const owners = new Map<string, string>();
	for (const { value, plugin } of table) {
		for (const [field, setting] of Object.entries(value)) {
			if (setting === undefined) continue;
			const owner = owners.get(field);
			if (owner !== undefined) {
				report({ message: `the run setting "${field}" is set twice`, plugins: [owner, plugin] });
				continue;
			}
			owners.set(field, plugin);
			settings[field] = setting;
		}
	}
	// Built from the contributions' own fields: each one a field of `RunSettings`.
	return { ...PI_ROAM_RUN_SETTINGS, ...(settings as RunSettings) };
}

/**
 * The value of a session input one plugin gives (`HeldThings`, `SessionSettings`): its contribution, `null` when none
 * does; a second contribution is reported and the first by plugin name kept.
 */
export function onlyContribution<T>(table: RegistryTable<T>, { report }: ComposeContext): T | null {
	const [first, ...more] = table;
	if (first === undefined) return null;
	if (more.length > 0) report({ message: "only one plugin gives this", plugins: table.map(({ plugin }) => plugin) });
	return first.value;
}
