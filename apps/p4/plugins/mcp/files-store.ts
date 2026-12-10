// The MCP files store (`pi.mcp.files-store`): each MCP files thing's switches, one keyed document per thing (the key is
// the thing's id), `FIRST_SWITCHES` until first written. Never listed, sorted or searched, so a document, not a table:
// read by key, loaded while held, a write one stored change. It checks no caller (the things layer admits). Server only.

import { type FacetHost, keyed, method, obj, type P4Principal } from "@earendil-works/p4/v1";
import { FIRST_SWITCHES, McpFilesId, McpFilesSwitches, SomeFilesSwitches } from "./files-kind.ts";
import { mcpPlugin } from "./plugin.ts";

/** Every MCP files thing's switches, by the thing's id; absent until first written (`at`: `FIRST_SWITCHES`). */
const Switches = mcpPlugin.document("files", {
	schema: McpFilesSwitches,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => FIRST_SWITCHES,
	// Two booleans: each write stores the whole value as a new base, so only the latest is kept and a load replays
	// nothing.
	checkpointWhen: () => true,
});

/** The MCP files things' switches and their writes. */
export const McpFilesStore = mcpPlugin.local("files-store", {
	version: 1,
	params: {},
	members: {
		/** MCP files thing `key`'s switches: `get` answers `undefined` until first written, `at` `FIRST_SWITCHES`. */
		switches: keyed(McpFilesSwitches),
		/**
		 * Sets the switches given of thing `thing`; the others stay. A write still under way when the thing is deleted can
		 * land after `clear` and leave its value behind; nothing reads it then.
		 */
		set: method(obj({ thing: McpFilesId, switches: SomeFilesSwitches })),
		/** Removes thing `thing`'s switches. Safe to repeat. */
		clear: method(obj({ thing: McpFilesId })),
	},
});

/** Serves `McpFilesStore` on `host`. */
export function serveFilesStore(host: FacetHost<P4Principal>): void {
	host.serve(McpFilesStore, (_params, self) => {
		const switches = self.document(Switches);
		return {
			switches,
			set: async ({ thing, switches: given }, ctx) => {
				await switches.change(
					thing,
					(draft) => {
						if (given.machineFile !== undefined) draft.machineFile = given.machineFile;
						if (given.projectFile !== undefined) draft.projectFile = given.projectFile;
					},
					ctx,
				);
				return null;
			},
			clear: async ({ thing }, ctx) => {
				await switches.retire(thing, ctx);
				return null;
			},
		};
	});
}
