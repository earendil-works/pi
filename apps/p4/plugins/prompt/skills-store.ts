// The skills store (`pi.prompt.skills-store`): each skills thing's switches, one keyed document per thing (the key is
// the thing's id), all on until first written. Never listed, sorted or searched, so a document, not a table: read by
// key, loaded while held, a write one stored change. It checks no caller (the things layer admits). Server only.

import { type FacetHost, keyed, method, obj, type P4Principal } from "@earendil-works/p4/v1";
import { SkillsId, SkillsSwitches, SomeSkillsSwitches } from "./contract.ts";
import { promptPlugin } from "./plugin.ts";

/** Every skills thing's switches, by the thing's id; absent until first written (`at`: all on). */
const Switches = promptPlugin.document("skills", {
	schema: SkillsSwitches,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => ({ user: true, project: true }),
	// Two booleans: each write stores the whole value as a new base, so only the latest is kept and a load replays
	// nothing.
	checkpointWhen: () => true,
});

/** The skills things' switches and their writes. */
export const SkillsStore = promptPlugin.local("skills-store", {
	version: 1,
	params: {},
	members: {
		/** Skills thing `key`'s switches: `get` answers `undefined` until first written, `at` all on. */
		switches: keyed(SkillsSwitches),
		/**
		 * Sets the switches given of thing `thing`; the others stay. A write still under way when the thing is deleted can
		 * land after `clear` and leave its value behind; nothing reads it then.
		 */
		set: method(obj({ thing: SkillsId, switches: SomeSkillsSwitches })),
		/** Removes thing `thing`'s switches. Safe to repeat. */
		clear: method(obj({ thing: SkillsId })),
	},
});

/** Serves `SkillsStore` on `host`. */
export function serveSkillsStore(host: FacetHost<P4Principal>): void {
	host.serve(SkillsStore, (_params, self) => {
		const switches = self.document(Switches);
		return {
			switches,
			set: async ({ thing, switches: given }, ctx) => {
				await switches.change(
					thing,
					(draft) => {
						if (given.user !== undefined) draft.user = given.user;
						if (given.project !== undefined) draft.project = given.project;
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
