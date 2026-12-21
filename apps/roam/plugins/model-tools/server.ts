// The model tools plugin on the server: the model tools kind registered with the things layer (`thingServer`, target
// §4). Each thing's switches are one row of the plugin's own table keyed by the thing (`ModelToolsStore`), written by
// its `making` before the commit that makes it and gone with the thing. The plugin makes no thing itself but through its
// `seed`; it takes no values from the files (no `policy.value`), and every write of `disabled` passes the lock check in
// its commit.

import {
	arr,
	bool,
	type Ctx,
	defineFacet,
	eq,
	json,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import { checkLocks, policySnapshot, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Disabled, MODEL_SWITCHES, ModelSwitch, ModelToolsId, ModelToolsKind } from "./contract.ts";
import { modelToolsPlugin } from "./plugin.ts";

/**
 * Each model tools thing's switches off, by thing. Stored as plain names: a switch a later version drops (and the
 * kind's `MODEL_SWITCHES` with it) leaves its name in rows written before, which a read leaves out.
 */
const Rows = modelToolsPlugin.table("switches", {
	version: 1,
	columns: { modelTools: ModelToolsId, disabled: json(arr(str({ max: 64 })), { version: 1 }) },
	key: ["modelTools"],
});

/**
 * The model tools things' switches: one by thing, and the writes. Server code of this plugin only: it checks no
 * caller.
 */
export const ModelToolsStore = modelToolsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Model tools `modelTools`' switches off the kind knows, in its order (none: no such thing). */
		disabled: queries(Disabled, { ofModelTools: obj({ modelTools: ModelToolsId }) }),
		/** Writes model tools `modelTools`' switches off (a new thing's, or a change), in the kind's order. */
		set: method(obj({ modelTools: ModelToolsId, disabled: Disabled })),
		/**
		 * Switches switch `tool` (a tool's or `manage`) of model tools `modelTools` on or off in one commit, the others
		 * kept as stored then (two switches at once both hold). Answers the switches off written, in the kind's order.
		 */
		switchTool: method(obj({ modelTools: ModelToolsId, tool: ModelSwitch, on: bool() }), Disabled),
		/** Removes model tools `modelTools`' row. Safe to repeat. */
		remove: method(obj({ modelTools: ModelToolsId })),
	},
});

/**
 * The switches the kind knows among `names`, in its order (`manage` last), each once: one spelling of one set of
 * switches, written so and read so (a stored row may name a switch the kind doesn't know).
 */
const inKindOrder = (names: readonly string[]): ModelSwitch[] => MODEL_SWITCHES.filter((name) => names.includes(name));

/** A model tools thing's switches while its row is not there (its `making` wrote one; none only once it went). */
const NONE: readonly ModelSwitch[] = [];

export default defineFacet((host) => {
	host.serve(ModelToolsStore, (_params, self) => {
		const rows = self.table(Rows);
		const policy = policySnapshot(self);
		/** Model tools `modelTools`' switches off as stored in `tx`, in the kind's order. */
		const storedIn = async (tx: Tx, modelTools: ModelToolsId) =>
			inKindOrder((await tx.get(rows, { modelTools }))?.disabled ?? NONE);
		/**
		 * Writes model tools `modelTools`' `disabled` over `from` (as stored), refused at the commit by a lock or by its
		 * call `ctx` cancelled by then.
		 */
		const put = (
			tx: Tx,
			modelTools: ModelToolsId,
			from: ModelSwitch[],
			disabled: ModelSwitch[],
			ctx: Ctx<PiRoamPrincipal>,
		) => {
			tx.check(() =>
				checkLocks(policy, ModelToolsKind.name, modelTools, [{ field: "disabled", from, to: disabled }], ctx),
			);
			tx.put(rows, { modelTools, disabled });
		};
		return {
			disabled: self.queries(
				rows,
				{ map: ({ disabled }) => inKindOrder(disabled) },
				{
					// The key.
					ofModelTools: ({ modelTools }: { modelTools: ModelToolsId }) =>
						query(Rows).where((row) => eq(row.modelTools, modelTools)),
				},
			),
			set: ({ modelTools, disabled }, ctx) =>
				self.tx(async (tx) => {
					put(tx, modelTools, await storedIn(tx, modelTools), inKindOrder(disabled), ctx);
					return null;
				}, ctx),
			switchTool: ({ modelTools, tool, on }, ctx) =>
				self.tx(async (tx) => {
					const off = await storedIn(tx, modelTools);
					const disabled = inKindOrder(on ? off.filter((name) => name !== tool) : [...off, tool]);
					put(tx, modelTools, off, disabled, ctx);
					return disabled;
				}, ctx),
			remove: ({ modelTools }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { modelTools });
					return null;
				}, ctx),
		};
	});
	thingServer(host, ModelToolsKind, {
		implement: ({ thing: modelTools, self }) => {
			const store = self.get(ModelToolsStore, {});
			return {
				disabled: () => {
					const row = self.liveQuery(store.disabled.ofModelTools, { modelTools }, { first: 1 });
					return self.derive([row], ([{ rows: found }]) => found[0] ?? NONE);
				},
				switchTool: ({ tool, on }, ctx) => store.switchTool({ modelTools, tool, on }, ctx),
			};
		},
		making: async ({ thing: modelTools, input }, ctx) => {
			await (await ctx.get(ModelToolsStore, {})).set({ modelTools, disabled: input.disabled }, ctx);
		},
		deleted: async (modelTools, ctx) => {
			await (await ctx.get(ModelToolsStore, {})).remove({ modelTools }, ctx);
		},
	});
});
