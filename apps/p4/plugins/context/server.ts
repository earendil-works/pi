// The context plugin on the server: the context tools kind registered with the things layer (`thingServer`, target
// §4) over its store. The plugin makes no thing itself but through its `seed`.

import { defineFacet } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { ContextToolsKind } from "./contract.ts";
import { ContextToolsStore, FIRST_ROW, serveContextToolsStore } from "./store.ts";

export default defineFacet((host) => {
	serveContextToolsStore(host);
	thingServer(host, ContextToolsKind, {
		implement: ({ thing: contextTools, self }) => {
			const store = self.get(ContextToolsStore, {});
			// Built only for a caller given a value (one live query of the row, shared by both).
			const row = () =>
				self.derive(
					[self.liveQuery(store.rows.ofContextTools, { contextTools }, { first: 1 })],
					([{ rows: found }]) => found[0] ?? FIRST_ROW,
				);
			return {
				disabled: () => self.derive([row()], ([{ disabled }]) => disabled),
				searchLimit: () => self.derive([row()], ([{ searchLimit }]) => searchLimit),
				switchTool: ({ tool, on }, ctx) => store.switchTool({ contextTools, tool, on }, ctx),
				configure: (change, ctx) => store.configure({ contextTools, change }, ctx),
			};
		},
		making: async ({ thing: contextTools, input }, ctx) => {
			await (await ctx.get(ContextToolsStore, {})).set(
				{
					contextTools,
					disabled: input.disabled ?? [],
					searchLimit: input.searchLimit ?? FIRST_ROW.searchLimit,
				},
				ctx,
			);
		},
		deleted: async (contextTools, ctx) => {
			await (await ctx.get(ContextToolsStore, {})).remove({ contextTools }, ctx);
		},
	});
});
