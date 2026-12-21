// How the server's reports name plugins (an apply's, a switch's): `name (path)`, the manifest's name beside the Chord
// name a record keeps, from the rows judged after the change and, for a plugin it removed, from those before it.

import type { PluginPath } from "@earendil-works/pi-roam/v1";
import type { PluginRows } from "@earendil-works/pi-roam/v1/server";
import type { Named } from "./answer.ts";

/**
 * Names each plugin by its manifest's name in `after` (the change's installed discovery), else in `before` (the rows
 * when it started: a plugin it removed), as `name (path)`; its Chord name alone where neither knows one.
 */
export function namedBy(after: PluginRows, before: PluginRows): Named {
	return (plugin) => {
		// A record names plugins by their Chord names: one enters Pi Roam here.
		const path = plugin as PluginPath;
		const name = after.byPath(path)?.manifest?.name ?? before.byPath(path)?.manifest?.name;
		return name === undefined ? plugin : `${name} (${plugin})`;
	};
}
