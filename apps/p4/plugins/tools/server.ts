// The tools plugin on the server: the coding tools kind registered with the things layer (`thingServer`, target §4),
// each thing's switches (`disabled`) one row of the plugin's own table, keyed by the thing (`CodingToolsStore`):
// written by its `making` before the commit that makes it (the seeded one in Pi included), set whole or one switch
// flipped in a commit with Edit, gone with the thing. Written and read as the tools the kind knows, in its order, each once. The plugin makes no thing itself
// but through its `seed`.

import { arr, bool, defineFacet, eq, json, method, obj, queries, query, str } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { CODING_TOOLS, CodingTool, CodingToolsId, CodingToolsKind, Disabled } from "./contract.ts";
import { toolsPlugin } from "./plugin.ts";

/**
 * Each coding tools thing's switched-off tools, by thing. Stored as plain names: a tool a later Durable drops (and the
 * kind's `CODING_TOOLS` with it) leaves its name in rows written before, which a read leaves out.
 */
const Rows = toolsPlugin.table("coding", {
	version: 1,
	columns: { codingTools: CodingToolsId, disabled: json(arr(str({ max: 64 })), { version: 1 }) },
	key: ["codingTools"],
});

/**
 * The coding tools things' switches: one by thing, and the writes. Server code of this plugin only: it checks no
 * caller.
 */
export const CodingToolsStore = toolsPlugin.local("coding-store", {
	version: 1,
	params: {},
	members: {
		/** Coding tools `codingTools`' switched-off tools the kind knows, in its order (none: no such thing). */
		disabled: queries(Disabled, { ofCodingTools: obj({ codingTools: CodingToolsId }) }),
		/** Writes coding tools `codingTools`' switched-off tools (a new thing's, or a change), in the kind's order. */
		set: method(obj({ codingTools: CodingToolsId, disabled: Disabled })),
		/**
		 * Switches tool `tool` of coding tools `codingTools` on or off in one commit, the others kept as stored then (two
		 * switches at once both hold). Answers the switched-off tools written, in the kind's order.
		 */
		switchTool: method(obj({ codingTools: CodingToolsId, tool: CodingTool, on: bool() }), Disabled),
		/** Removes coding tools `codingTools`' row. Safe to repeat. */
		remove: method(obj({ codingTools: CodingToolsId })),
	},
});

/**
 * The tools the kind knows among `names`, in its order, each once: one spelling of one set of switches, written so and
 * read so (a row an older kind version wrote may name a tool the kind no longer knows).
 */
const inKindOrder = (names: readonly string[]): CodingTool[] => CODING_TOOLS.filter((tool) => names.includes(tool));

/** A coding tools thing's switches while its row is not there (its `making` wrote one; none only once it went). */
const NONE: readonly CodingTool[] = [];

export default defineFacet((host) => {
	host.serve(CodingToolsStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			disabled: self.queries(
				rows,
				{ map: ({ disabled }) => inKindOrder(disabled) },
				{
					// The key.
					ofCodingTools: ({ codingTools }: { codingTools: CodingToolsId }) =>
						query(Rows).where((row) => eq(row.codingTools, codingTools)),
				},
			),
			set: ({ codingTools, disabled }, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { codingTools, disabled: inKindOrder(disabled) });
					return null;
				}, ctx),
			switchTool: ({ codingTools, tool, on }, ctx) =>
				self.tx(async (tx) => {
					const off = (await tx.get(rows, { codingTools }))?.disabled ?? NONE;
					const disabled = inKindOrder(on ? off.filter((name) => name !== tool) : [...off, tool]);
					tx.put(rows, { codingTools, disabled });
					return disabled;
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
				switchTool: ({ tool, on }, ctx) => store.switchTool({ codingTools, tool, on }, ctx),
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
