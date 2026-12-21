// The tools plugin on the server: the coding tools kind registered with the things layer (`thingServer`, target §4).
// Each thing's switches and values are one row of the plugin's own table keyed by the thing (`CodingToolsStore`),
// written by its `making` before the commit that makes it and gone with the thing. The plugin makes no thing itself but through its
// `seed`. Pi's coding tools take their switches off from the files (`policy.value`, target §4 "Policy"), `manage`'s
// too, and a lock there withholds Edit; every write of `disabled` passes the lock check in its commit.

import {
	arr,
	bool,
	type Ctx,
	defineFacet,
	eq,
	evolveTable,
	type FacetHost,
	int,
	json,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import { type Applied, checkLocks, policySnapshot, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	CODING_CHANGE_FIELDS,
	CODING_SWITCHES,
	CODING_TOOLS,
	CodingChange,
	CodingSwitch,
	type CodingTool,
	CodingToolsId,
	CodingToolsKind,
	CodingValues,
	DEFAULT_MAX_BYTES,
	DEFAULT_MAX_LINES,
	Disabled,
} from "./contract.ts";
import { toolsPlugin } from "./plugin.ts";

/**
 * Version 1: each coding tools thing's switches off, by thing. Stored as plain names: a tool a later Durable drops (and
 * the kind's `CODING_TOOLS` with it) leaves its name in rows written before, which a read leaves out. Kept as the
 * history's base (a test writes it).
 */
export const RowsV1 = toolsPlugin.table("coding", {
	version: 1,
	columns: { codingTools: CodingToolsId, disabled: json(arr(str({ max: 64 })), { version: 1 }) },
	key: ["codingTools"],
});

/** Version 2: also each thing's values (`maxLines`, `maxBytes`); a row of version 1 takes Durable's defaults. */
const Rows = evolveTable(RowsV1, (t) =>
	t.add("maxLines", int({ default: DEFAULT_MAX_LINES })).add("maxBytes", int({ default: DEFAULT_MAX_BYTES })),
);

/**
 * The coding tools things' switches: one by thing, and the writes. Server code of this plugin only: it checks no
 * caller.
 */
export const CodingToolsStore = toolsPlugin.local("coding-store", {
	// 2: the values (`values`, `configure`; `set` takes them).
	version: 2,
	params: {},
	members: {
		/** Coding tools `codingTools`' switches off the kind knows, in its order (none: no such thing). */
		disabled: queries(Disabled, { ofCodingTools: obj({ codingTools: CodingToolsId }) }),
		/** Coding tools `codingTools`' values (none: no such thing). */
		values: queries(CodingValues, { ofCodingTools: obj({ codingTools: CodingToolsId }) }),
		/**
		 * Writes coding tools `codingTools`' switches off (a new thing's, or a change), in the kind's order, and the
		 * values given (each left out: as stored, or Durable's default for a new thing).
		 */
		set: method(obj({ codingTools: CodingToolsId, disabled: Disabled, ...CODING_CHANGE_FIELDS })),
		/**
		 * Switches `tool` (a tool's switch or `manage`) of coding tools `codingTools` on or off in one commit, the others
		 * kept as stored then (two switches at once both hold). Answers the switches off written, in the kind's order.
		 */
		switchTool: method(obj({ codingTools: CodingToolsId, tool: CodingSwitch, on: bool() }), Disabled),
		/** Changes the values given of coding tools `codingTools` in one commit, the others kept. Answers the values. */
		configure: method(obj({ codingTools: CodingToolsId, change: CodingChange }), CodingValues),
		/** Removes coding tools `codingTools`' row. Safe to repeat. */
		remove: method(obj({ codingTools: CodingToolsId })),
	},
});

/**
 * The switches the kind knows among `names`, in its order (`manage` last), each once: one spelling of one set of
 * switches, written so and read so (a stored row may name a tool the kind doesn't know).
 */
const inKindOrder = (names: readonly string[]): CodingSwitch[] =>
	CODING_SWITCHES.filter((name) => names.includes(name));

/** The tools among switches off `off`: what version 1's holders read (they know no `manage`). */
const toolsOf = (off: readonly CodingSwitch[]) => CODING_TOOLS.filter((tool) => off.includes(tool));

/** A coding tools thing's switches while its row is not there (its `making` wrote one; none only once it went). */
const NONE: readonly CodingSwitch[] = [];

/** A coding tools thing's values while its row is not there: Durable's defaults. */
const DEFAULTS: CodingValues = { maxLines: DEFAULT_MAX_LINES, maxBytes: DEFAULT_MAX_BYTES };

/** Coding tools `codingTools`' switches off as stored now, in the kind's order (none: no row). */
async function storedDisabled(codingTools: CodingToolsId, ctx: Ctx<PiRoamPrincipal>): Promise<CodingSwitch[]> {
	const store = await ctx.get(CodingToolsStore, {});
	return (await store.disabled.ofCodingTools.page({ codingTools }, 1, ctx)).items[0] ?? [];
}

/** That `apply` wrote a field. */
const WRITTEN: Applied = { kind: "written" };

export default defineFacet((host) => {
	serveCodingToolsStore(host);
	thingServer(host, CodingToolsKind, {
		implement: ({ thing: codingTools, self }) => {
			const store = self.get(CodingToolsStore, {});
			return {
				disabled: () => {
					const row = self.liveQuery(store.disabled.ofCodingTools, { codingTools }, { first: 1 });
					return self.derive([row], ([{ rows: found }]) => found[0] ?? NONE);
				},
				// Each value a live query of its own, made only for a caller given that value.
				maxLines: () => {
					const row = self.liveQuery(store.values.ofCodingTools, { codingTools }, { first: 1 });
					return self.derive([row], ([{ rows: found }]) => (found[0] ?? DEFAULTS).maxLines);
				},
				maxBytes: () => {
					const row = self.liveQuery(store.values.ofCodingTools, { codingTools }, { first: 1 });
					return self.derive([row], ([{ rows: found }]) => (found[0] ?? DEFAULTS).maxBytes);
				},
				switchTool: ({ tool, on }, ctx) => store.switchTool({ codingTools, tool, on }, ctx),
				configure: (change, ctx) => store.configure({ codingTools, change }, ctx),
			};
		},
		making: async ({ thing: codingTools, input }, ctx) => {
			await (await ctx.get(CodingToolsStore, {})).set({ codingTools, ...input }, ctx);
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
					// Checked against `Disabled`: switch names the kind knows, stored in its order, each once.
					return { disabled: { kind: "converted", value: inKindOrder(disabled.value as CodingSwitch[]) } };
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
		// Version 1 knows the tools' switches alone: it reads and is answered them without `manage`; its switch, always a
		// tool's, passes as it is.
		accepts: {
			1: {
				state: { disabled: toolsOf },
				methods: { switchTool: { args: (old: { tool: CodingTool; on: boolean }) => old, result: toolsOf } },
			},
		},
	});
});

/** Serves the coding tools things' store on `host` (also what a test of an older store opens). */
export function serveCodingToolsStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CodingToolsStore, (_params, self) => {
		const rows = self.table(Rows);
		const policy = policySnapshot(self);
		/** Coding tools `codingTools`' row as stored in `tx`: its switches off in the kind's order (none, defaults: no row). */
		const storedIn = async (tx: Tx, codingTools: CodingToolsId) => {
			const row = await tx.get(rows, { codingTools });
			return {
				disabled: inKindOrder(row?.disabled ?? NONE),
				maxLines: row?.maxLines ?? DEFAULTS.maxLines,
				maxBytes: row?.maxBytes ?? DEFAULTS.maxBytes,
			};
		};
		/**
		 * Writes coding tools `codingTools`' `disabled` over `from` (as stored), refused at the commit by a lock or by its
		 * call `ctx` cancelled by then, with `values`.
		 */
		const put = (
			tx: Tx,
			codingTools: CodingToolsId,
			from: CodingSwitch[],
			disabled: CodingSwitch[],
			values: CodingValues,
			ctx: Ctx<PiRoamPrincipal>,
		) => {
			tx.check(() =>
				checkLocks(policy, CodingToolsKind.name, codingTools, [{ field: "disabled", from, to: disabled }], ctx),
			);
			tx.put(rows, { codingTools, disabled, ...values });
		};
		return {
			disabled: self.queries(
				rows,
				{ map: ({ disabled }) => inKindOrder(disabled), reads: ["disabled"] },
				{
					// The key.
					ofCodingTools: ({ codingTools }: { codingTools: CodingToolsId }) =>
						query(Rows).where((row) => eq(row.codingTools, codingTools)),
				},
			),
			values: self.queries(
				rows,
				{ map: ({ maxLines, maxBytes }) => ({ maxLines, maxBytes }), reads: ["maxLines", "maxBytes"] },
				{
					// The key.
					ofCodingTools: ({ codingTools }: { codingTools: CodingToolsId }) =>
						query(Rows).where((row) => eq(row.codingTools, codingTools)),
				},
			),
			set: ({ codingTools, disabled, maxLines, maxBytes }, ctx) =>
				self.tx(async (tx) => {
					const stored = await storedIn(tx, codingTools);
					put(
						tx,
						codingTools,
						stored.disabled,
						inKindOrder(disabled),
						{ maxLines: maxLines ?? stored.maxLines, maxBytes: maxBytes ?? stored.maxBytes },
						ctx,
					);
					return null;
				}, ctx),
			switchTool: ({ codingTools, tool, on }, ctx) =>
				self.tx(async (tx) => {
					const { disabled: off, ...values } = await storedIn(tx, codingTools);
					const disabled = inKindOrder(on ? off.filter((name) => name !== tool) : [...off, tool]);
					put(tx, codingTools, off, disabled, values, ctx);
					return disabled;
				}, ctx),
			configure: ({ codingTools, change }, ctx) =>
				self.tx(async (tx) => {
					const { disabled, ...stored } = await storedIn(tx, codingTools);
					const values = {
						maxLines: change.maxLines ?? stored.maxLines,
						maxBytes: change.maxBytes ?? stored.maxBytes,
					};
					put(tx, codingTools, disabled, disabled, values, ctx);
					return values;
				}, ctx),
			remove: ({ codingTools }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { codingTools });
					return null;
				}, ctx),
		};
	});
}
