// The tools plugin on the server: the coding tools kind registered with the things layer (`thingServer`, target §4),
// each thing's switches (`disabled`) one row of the plugin's own table, keyed by the thing (`CodingToolsStore`):
// written by its `making` before the commit that makes it (the seeded one in Pi included), set with Edit, gone with
// the thing. The plugin makes no thing itself but through its `seed`.

import { arr, defineFacet, eq, json, method, obj, queries, query, str } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { CodingToolsId, CodingToolsKind } from "./contract.ts";
import { toolsPlugin } from "./plugin.ts";

/** The switched-off tool names, as the kind declares them. */
const Disabled = arr(str({ max: 64 }));

/** Each coding tools thing's switched-off tools, by thing. */
const Rows = toolsPlugin.table("coding", {
	version: 1,
	columns: { codingTools: CodingToolsId, disabled: json(Disabled, { version: 1 }) },
	key: ["codingTools"],
});

/** The coding tools things' switches: one by thing, and the writes. Server code of this plugin only: it checks no caller. */
export const CodingToolsStore = toolsPlugin.local("coding-store", {
	version: 1,
	params: {},
	members: {
		/** Coding tools `codingTools`' switched-off tools (none: no such thing). */
		disabled: queries(Disabled, { ofCodingTools: obj({ codingTools: CodingToolsId }) }),
		/** Writes coding tools `codingTools`' switched-off tools (a new thing's, or a change), deduplicated and sorted. */
		set: method(obj({ codingTools: CodingToolsId, disabled: Disabled })),
		/** Removes coding tools `codingTools`' row. Safe to repeat. */
		remove: method(obj({ codingTools: CodingToolsId })),
	},
});

/** A coding tools thing's switches while its row is not there (its `making` wrote one; none only once it went). */
const NONE: readonly string[] = [];

export default defineFacet((host) => {
	host.serve(CodingToolsStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			disabled: self.queries(
				rows,
				{ map: ({ disabled }) => disabled },
				{
					// The key.
					ofCodingTools: ({ codingTools }: { codingTools: CodingToolsId }) =>
						query(Rows).where((row) => eq(row.codingTools, codingTools)),
				},
			),
			set: ({ codingTools, disabled }, ctx) =>
				self.tx(async (tx) => {
					// One spelling of a set of names: what the switches compare stays the same for the same set.
					tx.put(rows, { codingTools, disabled: [...new Set(disabled)].sort() });
					return null;
				}, ctx),
			remove: ({ codingTools }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { codingTools });
					return null;
				}, ctx),
		};
	});
	thingServer(host, CodingToolsKind, {
		implement: ({ thing: codingTools, self }) => {
			const store = self.get(CodingToolsStore, {});
			return {
				disabled: () => {
					const row = self.liveQuery(store.disabled.ofCodingTools, { codingTools }, { first: 1 });
					return self.derive([row], ([{ rows: found }]) => found[0] ?? NONE);
				},
				setDisabled: (disabled, ctx) => store.set({ codingTools, disabled }, ctx),
			};
		},
		making: async ({ thing: codingTools, input }, ctx) => {
			await (await ctx.get(CodingToolsStore, {})).set({ codingTools, disabled: input.disabled }, ctx);
		},
		deleted: async (codingTools, ctx) => {
			await (await ctx.get(CodingToolsStore, {})).remove({ codingTools }, ctx);
		},
	});
});
