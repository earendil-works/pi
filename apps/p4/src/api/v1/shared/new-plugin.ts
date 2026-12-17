// What `pi-roam plugin new` and the agents' `pi__control__plugins__new` ask for and what the scaffold made (target §6,
// "The control plugin's tools"): the wire schemas the base's scaffold and the control plugin's server and worker share.
// Browser-safe: plain schemas.

import { arr, obj, opt, type Static, str } from "@earendil-works/chord";
import { agentTool } from "./agent-names.ts";
import { described } from "./described.ts";
import { FolderPath, PluginName } from "./ids.ts";
import { MANIFEST_BOUNDS } from "./plugin-manifest.ts";
import { SOURCE_TEXT_MAX } from "./plugin-state.ts";

/** A new plugin repository: where, its manifest name, its title (default from the name) and description. */
export const NewPluginArgs = obj({
	// A plugin source's bound: the made folder is added as one. `~/…` is read in This device's home.
	folder: described(
		str({ min: 1, max: SOURCE_TEXT_MAX }),
		"A full path on the server's machine, or ~/… : the new folder (it must not exist yet).",
	),
	name: described(
		PluginName,
		"The plugin's name: dot-separated kebab-case parts (acme.reading-list), never pi. or earendil.",
	),
	title: opt(
		described(
			str({ min: 1, max: MANIFEST_BOUNDS.title }),
			"Its title for people; default from the name's last part.",
		),
	),
	description: described(
		str({ min: 1, max: MANIFEST_BOUNDS.description }),
		"One paragraph: what it does (its README's summary and the manifest's description).",
	),
});

/** A new plugin repository's request (see `NewPluginArgs`). */
export type NewPluginArgs = Static<typeof NewPluginArgs>;

/** The repository the scaffold made: its real path, its files relative to it and sorted. */
export const MadePlugin = obj({ folder: FolderPath, files: arr(str()) });

/** The repository the scaffold made (see `MadePlugin`). */
export type MadePlugin = Static<typeof MadePlugin>;

/**
 * What a plugin name with a dash in a part warns of (none without one): how a kind's tools read it, the dash as `_`
 * (`reading-list` as `reading_list`): agents stumble over the tool names it makes.
 */
export function dashedNameWarning(name: string): string | undefined {
	const dashed = name.split(".").find((part) => part.includes("-"));
	if (dashed === undefined) return undefined;
	return `${dashed} reads ${dashed.replaceAll("-", "_")} in a kind's tool names: ${agentTool(`${name}.counter`, "increment")}`;
}
