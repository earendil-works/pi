// The prompt plugin's store (`p4.prompt.store`): each instructions thing's text, one keyed document per thing (the key
// is the thing's id). A value never listed, sorted or searched, so a document, not a table: read by key, loaded while
// held, a write one stored change. It checks no caller (the things layer admits). Server only.

import { type FacetHost, keyed, method, obj, type P4Principal } from "@earendil-works/p4/v1";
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
export function serveStore(host: FacetHost<P4Principal>): void {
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
