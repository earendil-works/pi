// pi core's claim on `pi.` names (names.md, "Names"): the base and p4's own plugins name everything `pi.…`, and no
// other plugin may serve a type or a registry under that prefix. Chord's hosts ask `HostOptions.mayServe` at each
// staging; a plugin of the user's root serving a `pi.` name is left out (kept on its old code at a reload), as a name
// served twice is. p4's own plugins are those of its required roots: the built-in root (and in a test, the plugins
// under test); the user's root is the one root not required (`bin.ts`, `testServer`). A facet the base passes itself
// (`pi.server`, `chord.http`, a test's fixture) is no discovered plugin, so it is core too. Names nothing serves (entry
// kinds, views, messages) keep the prefix by convention, as Durable's do.

import type { Plugin } from "@earendil-works/chord/plugins";

/**
 * Chord's `mayServe` for a host whose plugins from roots `pluginNamed` finds by name (the server's discovery, a
 * worker's scripts): a `pi.` name only from a plugin of a required root or a facet the base passes, every other name
 * from any.
 */
export function mayServeCore(
	pluginNamed: (plugin: string) => Plugin | undefined,
): (plugin: string, name: string) => boolean {
	return (plugin, name) => !name.startsWith("pi.") || pluginNamed(plugin)?.required !== false;
}
