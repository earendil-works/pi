// The tools plugin on the server: the coding tools kind registered with the things layer (`thingServer`, target §4).
// Each thing's switches are one row of the plugin's own table keyed by the thing (`CodingToolsStore`), written by its
// `making` before the commit that makes it and gone with the thing. The plugin makes no thing itself but through its
// `seed`. Pi's coding tools take their switched-off tools from the files (`policy.value`, target §4 "Policy"), and a
// lock there withholds Edit; every write of `disabled` passes the lock check in its commit.

import {
	arr,
	bool,
	type Ctx,
	defineFacet,
	eq,
	json,
	method,
	obj,
	type P4Principal,
	queries,
	query,
	str,
	type Tx,
} from "@earendil-works/p4/v1";
import { type Applied, checkLocks, policySnapshot, thingServer } from "@earendil-works/p4/v1/server";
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
 * read so (a stored row may name a tool the kind doesn't know).
 */
const inKindOrder = (names: readonly string[]): CodingTool[] => CODING_TOOLS.filter((tool) => names.includes(tool));

/** A coding tools thing's switches while its row is not there (its `making` wrote one; none only once it went). */
const NONE: readonly CodingTool[] = [];

/** Coding tools `codingTools`' switched-off tools as stored now, in the kind's order (none: no row). */
async function storedDisabled(codingTools: CodingToolsId, ctx: Ctx<P4Principal>): Promise<CodingTool[]> {
	const store = await ctx.get(CodingToolsStore, {});
	return (await store.disabled.ofCodingTools.page({ codingTools }, 1, ctx)).items[0] ?? [];
}

/** That `apply` wrote a field. */
const WRITTEN: Applied = { kind: "written" };

export default defineFacet((host) => {
	host.serve(CodingToolsStore, (_params, self) => {
		const rows = self.table(Rows);
		const policy = policySnapshot(self);
		/** Coding tools `codingTools`' switched-off tools as stored in `tx`, in the kind's order. */
		const storedIn = async (tx: Tx, codingTools: CodingToolsId) =>
			inKindOrder((await tx.get(rows, { codingTools }))?.disabled ?? NONE);
		/** Writes coding tools `codingTools`' `disabled` over `from` (as stored), refused at the commit by a lock. */
		const put = (tx: Tx, codingTools: CodingToolsId, from: CodingTool[], disabled: CodingTool[]) => {
			tx.check(() =>
				checkLocks(policy, CodingToolsKind.name, codingTools, [{ field: "disabled", from, to: disabled }]),
			);
			tx.put(rows, { codingTools, disabled });
		};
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
					put(tx, codingTools, await storedIn(tx, codingTools), inKindOrder(disabled));
					return null;
				}, ctx),
			switchTool: ({ codingTools, tool, on }, ctx) =>
				self.tx(async (tx) => {
					const off = await storedIn(tx, codingTools);
					const disabled = inKindOrder(on ? off.filter((name) => name !== tool) : [...off, tool]);
					put(tx, codingTools, off, disabled);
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
				switchTool: ({ tool, on }, ctx) => store.switchTool({ codingTools, tool, on }, ctx),
			};
		},
		making: async ({ thing: codingTools, input }, ctx) => {
			await (await ctx.get(CodingToolsStore, {})).set({ codingTools, disabled: input.disabled }, ctx);
		},
		deleted: async (codingTools, ctx) => {
			await (await ctx.get(CodingToolsStore, {})).remove({ codingTools }, ctx);
		},
		policy: {
			value: {
				fields: { disabled: Disabled },
				// The file's form is the stored one: a given value passed `Disabled`'s check in the compile.
				convert: async (_codingTools, { disabled }) => {
					if (disabled === undefined) return {};
					if (disabled.kind === "invalid") return { disabled: { kind: "leftOut", why: disabled.why } };
					// Checked against `Disabled`: tool names the kind knows, stored in its order, each once.
					return { disabled: { kind: "converted", value: inKindOrder(disabled.value as CodingTool[]) } };
				},
				read: async (codingTools, ctx) => ({ disabled: await storedDisabled(codingTools, ctx) }),
				apply: async (codingTools, { disabled }, ctx) => {
					if (disabled === undefined) return {};
					await (await ctx.get(CodingToolsStore, {})).set({ codingTools, disabled: [...disabled] }, ctx);
					return { disabled: WRITTEN };
				},
			},
			lock: { withholds: ["edit"] },
		},
	});
});
