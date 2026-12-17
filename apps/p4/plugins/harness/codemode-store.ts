// Code mode things' values on the server: one row per thing (`CodemodeStore`), written by the kind's `making` before
// the commit that makes it, changed by its switch and `configure` in the store's commit (two changes at once both
// hold), and gone with the thing. Server code of this plugin only: it checks no caller.

import {
	bool,
	eq,
	type FacetHost,
	int,
	method,
	obj,
	type P4Principal,
	queries,
	query,
	type Tx,
} from "@earendil-works/p4/v1";
import { CodemodeChange, CodemodeId, CodemodeValues, DEFAULT_MAX_OUTPUT_TOKENS } from "./codemode-kind.ts";
import { harnessPlugin } from "./plugin.ts";

/** Each code mode thing's switch and values, by thing. */
const Rows = harnessPlugin.table("codemode", {
	version: 1,
	columns: { codemode: CodemodeId, enabled: bool(), maxOutputTokens: int() },
	key: ["codemode"],
});

/** A code mode thing's row as the kind reads it: its switch and its values. */
const CodemodeRow = obj({ enabled: bool(), maxOutputTokens: int() });

/** The code mode things' rows: one by thing, and the writes. */
export const CodemodeStore = harnessPlugin.local("codemode-store", {
	version: 1,
	params: {},
	members: {
		/** Code mode `codemode`'s switch and values (none: no such thing). */
		rows: queries(CodemodeRow, { ofCodemode: obj({ codemode: CodemodeId }) }),
		/** Writes a new code mode thing's row. */
		set: method(obj({ codemode: CodemodeId, enabled: bool(), maxOutputTokens: int() })),
		/** Switches code mode `codemode` on or off in one commit. Answers whether it is on then. */
		switchCodemode: method(obj({ codemode: CodemodeId, on: bool() }), bool()),
		/** Changes the values given of code mode `codemode` in one commit, the others kept. Answers the values then. */
		configure: method(obj({ codemode: CodemodeId, change: CodemodeChange }), CodemodeValues),
		/** Removes code mode `codemode`'s row. Safe to repeat. */
		remove: method(obj({ codemode: CodemodeId })),
	},
});

/** A code mode thing's row while it is not there (its `making` wrote one; none only once it went): the first values. */
export const FIRST_ROW = { enabled: true, maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS } as const;

/** Serves the code mode things' store on `host`. */
export function serveCodemodeStore(host: FacetHost<P4Principal>): void {
	host.serve(CodemodeStore, (_params, self) => {
		const rows = self.table(Rows);
		/** Code mode `codemode`'s row as stored in `tx` (the first values without one). */
		const storedIn = async (tx: Tx, codemode: CodemodeId) =>
			(await tx.get(rows, { codemode })) ?? { codemode, ...FIRST_ROW };
		return {
			rows: self.queries(
				rows,
				{ map: ({ enabled, maxOutputTokens }) => ({ enabled, maxOutputTokens }) },
				{
					// The key.
					ofCodemode: ({ codemode }: { codemode: CodemodeId }) =>
						query(Rows).where((row) => eq(row.codemode, codemode)),
				},
			),
			set: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, row);
					return null;
				}, ctx),
			switchCodemode: ({ codemode, on }, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { ...(await storedIn(tx, codemode)), enabled: on });
					return on;
				}, ctx),
			configure: ({ codemode, change }, ctx) =>
				self.tx(async (tx) => {
					const stored = await storedIn(tx, codemode);
					const maxOutputTokens = change.maxOutputTokens ?? stored.maxOutputTokens;
					tx.put(rows, { ...stored, maxOutputTokens });
					return { maxOutputTokens };
				}, ctx),
			remove: ({ codemode }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { codemode });
					return null;
				}, ctx),
		};
	});
}
