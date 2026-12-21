// The prompt plugin's store (`pi.prompt.store`): each instructions thing's text, one document keyed by the thing's id.
// Never listed, sorted or searched, so a document, not a table. It checks no caller (the things layer admits). Server
// only.

import { type FacetHost, keyed, method, obj, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { InstructionsId, InstructionsText } from "./contract.ts";
import { promptPlugin } from "./plugin.ts";

/** An instructions thing's stored value. */
const Value = obj({ text: InstructionsText });

/** Every instructions thing's value, by the thing's id; absent until first written (`at` answers the initial `""`). */
const Texts = promptPlugin.document("texts", {
	schema: Value,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => ({ text: "" }),
	// Each write stores the whole text as a new base, and a base drops the revisions before it: only the latest text is
	// kept, and a load replays nothing. A delta would hold the whole new text anyway (`set` replaces it).
	checkpointWhen: () => true,
});

/** The instructions' values and their writes. */
export const PromptStore = promptPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Instructions thing `key`'s value: `get` answers `undefined` until first written, `at` the initial `""`. */
		instructions: keyed(Value),
		/**
		 * Writes instructions thing `thing`'s text. A write still under way when the thing is deleted can land after
		 * `clear` and leave its text behind; nothing reads it then.
		 */
		set: method(obj({ thing: InstructionsId, text: InstructionsText })),
		/** Removes instructions thing `thing`'s value. Safe to repeat. */
		clear: method(obj({ thing: InstructionsId })),
	},
});

/** Serves `PromptStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PromptStore, (_params, self) => {
		const instructions = self.document(Texts);
		return {
			instructions,
			set: async ({ thing, text }, ctx) => {
				await instructions.change(
					thing,
					(draft) => {
						draft.text = text;
					},
					ctx,
				);
				return null;
			},
			clear: async ({ thing }, ctx) => {
				await instructions.retire(thing, ctx);
				return null;
			},
		};
	});
}
