// The AGENTS.md files store (`pi.prompt.agents-files-store`): each thing's switches, one document keyed by its id.
// All on until first written. Never listed, sorted or searched, so a document, not a table. It checks no caller: the
// things layer admits them; each write passes the lock check in its commit (the files may lock Pi's switches).

import { type FacetHost, keyed, method, obj, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { checkLocks, policySnapshot } from "@earendil-works/pi-roam/v1/server";
import { AgentsFilesId, AgentsFilesKind, AgentsFilesSwitches, SomeSwitches } from "./contract.ts";
import { promptPlugin } from "./plugin.ts";
import { setSwitches } from "./switches-policy.ts";

/** The switches of an AGENTS.md files thing never written: all on. */
export const ALL_ON: AgentsFilesSwitches = { serverGlobal: true, machineGlobal: true, workingFolder: true };

/** Every AGENTS.md files thing's switches, by the thing's id; absent until first written (`at`: all on). */
const Switches = promptPlugin.document("agents-files", {
	schema: AgentsFilesSwitches,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => ALL_ON,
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
export function serveAgentsFilesStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AgentsFilesStore, (_params, self) => {
		const switches = self.document(Switches);
		const policy = policySnapshot(self);
		return {
			switches,
			set: ({ thing, switches: given }, ctx) =>
				self.tx(async (tx) => {
					const changes = setSwitches(await tx.draft(switches, thing), given);
					tx.check(() => checkLocks(policy, AgentsFilesKind.name, thing, changes, ctx));
					return null;
				}, ctx),
			clear: async ({ thing }, ctx) => {
				await switches.retire(thing, ctx);
				return null;
			},
		};
	});
}
