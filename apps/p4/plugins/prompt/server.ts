// The prompt plugin on the server: the instructions kind (`thingServer`: the things layer admits every caller) over
// the store's documents. A caller's object pins its thing's document and reads the text live; `set` writes it; a
// make's input is the first text; the value goes with the thing.

import { defineFacet } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { InstructionsKind } from "./contract.ts";
import { PromptStore, serveStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	thingServer(host, InstructionsKind, {
		implement: ({ thing, self }) => {
			const store = self.get(PromptStore, {});
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const value = store.instructions.at(thing);
			return {
				text: () => self.derive([value], ([{ text }]) => text),
				set: ({ text }, ctx) => store.set({ thing, text }, ctx),
			};
		},
		making: async ({ thing, input }, ctx) => {
			if (input.text === undefined) return;
			await (await ctx.get(PromptStore, {})).set({ thing, text: input.text }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(PromptStore, {})).clear({ thing }, ctx);
		},
	});
});
