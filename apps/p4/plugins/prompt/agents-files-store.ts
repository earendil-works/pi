// The AGENTS.md files store (`p4.prompt.agents-files-store`): each AGENTS.md files thing's switches, one keyed document
// per thing (the key is the thing's id), all on until first written. Never listed, sorted or searched, so a document,
// not a table: read by key, loaded while held, a write one stored change. It checks no caller (the things layer
// admits). Server only.

import { type FacetHost, keyed, method, obj, type P4Principal } from "@earendil-works/p4/v1";
import { AgentsFilesId, AgentsFilesSwitches, SomeSwitches } from "./contract.ts";
import { promptPlugin } from "./plugin.ts";

/** Every AGENTS.md files thing's switches, by the thing's id; absent until first written (`at`: all on). */
const Switches = promptPlugin.document("agents-files", {
	schema: AgentsFilesSwitches,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => ({ serverGlobal: true, machineGlobal: true, workingFolder: true }),
	// Three booleans: each write stores the whole value as a new base, so only the latest is kept and a load replays
	// nothing.
	checkpointWhen: () => true,
});

/** The AGENTS.md files things' switches and their writes. */
export const AgentsFilesStore = promptPlugin.local("agents-files-store", {
	version: 1,
	params: {},
	members: {
		/** AGENTS.md files thing `key`'s switches: `get` answers `undefined` until first written, `at` all on. */
		switches: keyed(AgentsFilesSwitches),
		/**
		 * Sets the switches given of thing `thing`; the others stay. A write still under way when the thing is deleted can
		 * land after `clear` and leave its value behind; nothing reads it then.
		 */
		set: method(obj({ thing: AgentsFilesId, switches: SomeSwitches })),
		/** Removes thing `thing`'s switches. Safe to repeat. */
		clear: method(obj({ thing: AgentsFilesId })),
	},
});

/** Serves `AgentsFilesStore` on `host`. */
export function serveAgentsFilesStore(host: FacetHost<P4Principal>): void {
	host.serve(AgentsFilesStore, (_params, self) => {
		const switches = self.document(Switches);
		return {
			switches,
			set: async ({ thing, switches: given }, ctx) => {
				await switches.change(
					thing,
					(draft) => {
						if (given.serverGlobal !== undefined) draft.serverGlobal = given.serverGlobal;
						if (given.machineGlobal !== undefined) draft.machineGlobal = given.machineGlobal;
						if (given.workingFolder !== undefined) draft.workingFolder = given.workingFolder;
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
