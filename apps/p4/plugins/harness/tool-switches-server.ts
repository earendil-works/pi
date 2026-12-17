// Tool switches on the server (`toolSwitches`, target §4): every tool switches kind's things' switches in one store of
// the harness's, one row per thing (`ToolSwitchesStore`), written by the kind's `making` before the commit that makes
// it, flipped one switch at a time in the store's commit (two flips at once both hold), and gone with the thing.
// `serveToolSwitches` registers a plugin's kind over it. Server code: the store checks no caller.

import {
	arr,
	bool,
	type Contract,
	type Ctx,
	eq,
	type FacetHost,
	json,
	method,
	obj,
	type P4Principal,
	queries,
	query,
	str,
	ThingId,
	type ThingKind,
	type Tx,
} from "@earendil-works/p4/v1";
import { type ThingImplementArgs, type ThingImplementation, thingServer } from "@earendil-works/p4/v1/server";
import { harnessPlugin } from "./plugin.ts";

/**
 * Each tool switches thing's tools switched off, by thing. Stored as plain names: a tool its plugin drops leaves its
 * name in rows written before, which a read leaves out.
 */
const Rows = harnessPlugin.table("switches", {
	version: 1,
	columns: { thing: ThingId, disabled: json(arr(str({ max: 64 })), { version: 1 }) },
	key: ["thing"],
});

/** The tools switched off, as the store keeps them: any names (the kind orders and checks them). */
const Names = arr(str({ max: 64 }));

/** The tool switches things' rows: one by thing, and the writes. */
export const ToolSwitchesStore = harnessPlugin.local("switches-store", {
	version: 1,
	params: {},
	members: {
		/** Thing `thing`'s tools switched off (none: no such thing). */
		disabled: queries(Names, { ofThing: obj({ thing: ThingId }) }),
		/** Writes a new thing's tools switched off. */
		set: method(obj({ thing: ThingId, disabled: Names })),
		/** Switches `tool` of thing `thing` on or off in one commit, the others as stored then. Answers them. */
		switchTool: method(obj({ thing: ThingId, tool: str({ max: 64 }), on: bool() }), Names),
		/** Removes thing `thing`'s row. Safe to repeat. */
		remove: method(obj({ thing: ThingId })),
	},
});

/** Serves the tool switches store on `host` (the harness's server facet). */
export function serveToolSwitchesStore(host: FacetHost<P4Principal>): void {
	host.serve(ToolSwitchesStore, (_params, self) => {
		const rows = self.table(Rows);
		const storedIn = async (tx: Tx, thing: ThingId) => (await tx.get(rows, { thing }))?.disabled ?? [];
		return {
			disabled: self.queries(
				rows,
				{ map: ({ disabled }) => disabled },
				{
					// The key.
					ofThing: ({ thing }: { thing: ThingId }) => query(Rows).where((row) => eq(row.thing, thing)),
				},
			),
			set: ({ thing, disabled }, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { thing, disabled });
					return null;
				}, ctx),
			switchTool: ({ thing, tool, on }, ctx) =>
				self.tx(async (tx) => {
					const off = await storedIn(tx, thing);
					const disabled = on
						? off.filter((name) => name !== tool)
						: [...off.filter((name) => name !== tool), tool];
					tx.put(rows, { thing, disabled });
					return disabled;
				}, ctx),
			remove: ({ thing }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { thing });
					return null;
				}, ctx),
		};
	});
}

/**
 * Registers tool switches kind `Kind` (declared by `toolSwitches` over `tools`) on the server, over the harness's
 * store: its things' switches read in `tools`' order, each once (a name `tools` doesn't hold left out), a flip one
 * switch, a made thing's switches its input's.
 */
export function serveToolSwitches<C extends Contract, I extends { readonly disabled: readonly string[] }, F>(
	host: FacetHost<P4Principal>,
	Kind: ThingKind<C, I, F>,
	tools: readonly string[],
): void {
	const inOrder = (names: readonly string[]): string[] => tools.filter((tool) => names.includes(tool));
	const implementation = {
		implement: ({ thing, self }: ThingImplementArgs<C>) => {
			const store = self.get(ToolSwitchesStore, {});
			return {
				disabled: () =>
					self.derive([self.liveQuery(store.disabled.ofThing, { thing }, { first: 1 })], ([{ rows }]) =>
						inOrder(rows[0] ?? []),
					),
				switchTool: async ({ tool, on }: { tool: string; on: boolean }, ctx: Ctx<P4Principal>) =>
					inOrder(await store.switchTool({ thing, tool, on }, ctx)),
			};
		},
		making: async ({ thing, input }: { thing: ThingId; input: I }, ctx: Ctx<P4Principal>) => {
			await (await ctx.get(ToolSwitchesStore, {})).set({ thing, disabled: inOrder(input.disabled) }, ctx);
		},
		deleted: async (thing: ThingId, ctx: Ctx<P4Principal>) => {
			await (await ctx.get(ToolSwitchesStore, {})).remove({ thing }, ctx);
		},
	};
	// `Kind` is a kind `toolSwitches` declared: its members are `disabled` and `switchTool` (the switch's own name
	// checked by the kind's schema), which TypeScript can't follow through a contract generic over its switches.
	thingServer(host, Kind, implementation as unknown as ThingImplementation<C, I, F>);
}
