// What a host need not report about a plugin turned off (target §21, "On and off"): with a plugin excluded on purpose
// (off, denied), what other plugins contribute to its registries and what they wait for of its types is expected, not
// a mistake. Chord carries no names of absent plugins, so p4 filters its own reporters (the server's, each worker's,
// the page's) by the names of the plugins the installed discovery excluded.

import type { HostError, PluginName, PluginRow } from "@earendil-works/p4/v1";

/**
 * Whether `error` is about a name of a plugin in `excluded`: a registry no plugin serves (`registry_undeclared`) or a
 * wait unbound for long (`unbound_long`) whose registry's or type's plugin, the name's part before its last dot (as
 * `plugin(...)` makes names), is excluded. Excluding `acme` never silences `acme.polls.vote`, and a name a plugin
 * serves outside its own (`pi.session-access`, the sessions plugin's) stays reported: it says what is missing.
 */
export function aboutExcluded(error: HostError, excluded: ReadonlySet<PluginName>): boolean {
	switch (error.kind) {
		case "registry_undeclared":
			return excluded.has(pluginOf(error.registry));
		case "unbound_long":
			return excluded.has(pluginOf(error.waitingFor.replace(/^registry /, "")));
		default:
			return false;
	}
}

/**
 * The names of the chosen plugins of `rows` (the installed discovery's) whose switch excludes them (off, denied),
 * sorted: what the hosts' reporters filter by and what `OffPlugins` tells the pages. A refused folder or a shadowed
 * copy is no plugin turned off.
 */
export function excludedNames(rows: readonly PluginRow[]): PluginName[] {
	const off: PluginName[] = [];
	// Not required and not on (`selected`'s rule, here without the switches' module: every host imports this file).
	for (const row of rows)
		if (
			row.verdict.kind === "chosen" &&
			row.manifest !== null &&
			row.switch !== null &&
			row.switch.kind !== "required" &&
			!row.switch.on
		)
			off.push(row.manifest.name);
	return off.sort();
}

/** The plugin a name of a registry or type belongs to: its part before the last dot. */
function pluginOf(name: string): PluginName {
	// `plugin(...)` makes every name `<plugin>.<short>`: the part before the last dot is the plugin's.
	return name.slice(0, name.lastIndexOf(".")) as PluginName;
}
