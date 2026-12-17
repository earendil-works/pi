// The context tools things' switches and values on the server: one row per thing (`ContextToolsStore`), written by the
// kind's `making` before the commit that makes it, changed by a switch or `configure` in the store's commit (two at once
// both hold), and gone with the thing. Server code of this plugin only: it checks no caller.

import {
	arr,
	bool,
	eq,
	type FacetHost,
	int,
	json,
	method,
	obj,
	type P4Principal,
	queries,
	query,
	str,
	type Tx,
} from "@earendil-works/p4/v1";
import {
	CONTEXT_TOOLS,
	ContextChange,
	ContextTool,
	ContextToolsId,
	ContextValues,
	DEFAULT_SEARCH_LIMIT,
	Disabled,
} from "./contract.ts";
import { contextPlugin } from "./plugin.ts";

/**
 * Each context tools thing's switched-off tools and values, by thing. The tools are stored as plain names: one the
 * kind drops later leaves its name in rows written before, which a read leaves out.
 */
const Rows = contextPlugin.table("tools", {
	version: 1,
	columns: {
		contextTools: ContextToolsId,
		disabled: json(arr(str({ max: 64 })), { version: 1 }),
		searchLimit: int(),
	},
	key: ["contextTools"],
});

/** A context tools thing's row as the kind reads it. */
const ContextRow = obj({ disabled: Disabled, searchLimit: int() });

/** The context tools things' rows: one by thing, and the writes. */
export const ContextToolsStore = contextPlugin.local("tools-store", {
	version: 1,
	params: {},
	members: {
		/** Context tools `contextTools`' switched-off tools the kind knows, in its order, and values (none: no thing). */
		rows: queries(ContextRow, { ofContextTools: obj({ contextTools: ContextToolsId }) }),
		/** Writes a new context tools thing's row. */
		set: method(obj({ contextTools: ContextToolsId, disabled: Disabled, searchLimit: int() })),
		/** Switches `tool` of `contextTools` on or off in one commit, the others kept. Answers the tools switched off. */
		switchTool: method(obj({ contextTools: ContextToolsId, tool: ContextTool, on: bool() }), Disabled),
		/** Changes the values given of `contextTools` in one commit, the others kept. Answers the values then. */
		configure: method(obj({ contextTools: ContextToolsId, change: ContextChange }), ContextValues),
		/** Removes `contextTools`' row. Safe to repeat. */
		remove: method(obj({ contextTools: ContextToolsId })),
	},
});

/** A context tools thing's row while it is not there (its `making` wrote one; none only once it went). */
export const FIRST_ROW = { disabled: [], searchLimit: DEFAULT_SEARCH_LIMIT } as const satisfies {
	readonly disabled: readonly ContextTool[];
	readonly searchLimit: number;
};

/** The tools the kind knows among `names`, in its order, each once. */
export const inKindOrder = (names: readonly string[]): ContextTool[] =>
	CONTEXT_TOOLS.filter((tool) => names.includes(tool));

/** Serves the context tools things' store on `host`. */
export function serveContextToolsStore(host: FacetHost<P4Principal>): void {
	host.serve(ContextToolsStore, (_params, self) => {
		const rows = self.table(Rows);
		/** `contextTools`' row as stored in `tx` (the first values without one). */
		const storedIn = async (tx: Tx, contextTools: ContextToolsId) =>
			(await tx.get(rows, { contextTools })) ?? { contextTools, disabled: [], searchLimit: FIRST_ROW.searchLimit };
		return {
			rows: self.queries(
				rows,
				{ map: ({ disabled, searchLimit }) => ({ disabled: inKindOrder(disabled), searchLimit }) },
				{
					// The key.
					ofContextTools: ({ contextTools }: { contextTools: ContextToolsId }) =>
						query(Rows).where((row) => eq(row.contextTools, contextTools)),
				},
			),
			set: ({ contextTools, disabled, searchLimit }, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { contextTools, disabled: inKindOrder(disabled), searchLimit });
					return null;
				}, ctx),
			switchTool: ({ contextTools, tool, on }, ctx) =>
				self.tx(async (tx) => {
					const stored = await storedIn(tx, contextTools);
					const off = inKindOrder(stored.disabled);
					const disabled = inKindOrder(on ? off.filter((name) => name !== tool) : [...off, tool]);
					tx.put(rows, { ...stored, disabled });
					return disabled;
				}, ctx),
			configure: ({ contextTools, change }, ctx) =>
				self.tx(async (tx) => {
					const stored = await storedIn(tx, contextTools);
					const searchLimit = change.searchLimit ?? stored.searchLimit;
					tx.put(rows, { ...stored, searchLimit });
					return { searchLimit };
				}, ctx),
			remove: ({ contextTools }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { contextTools });
					return null;
				}, ctx),
		};
	});
}
