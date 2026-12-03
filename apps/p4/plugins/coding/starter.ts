// Coding in a fresh Pi (target §8, the built-in workspace kinds): a Pi comes with one Coding, made once by the coding
// plugin. At its server facet's start (and once more after a failed pass, with backoff) one pass reads its own record;
// with none, it asks whether a live Coding is anywhere below Pi (`Things.hasWorkspaceOf`: one keyed read) and makes one
// in Pi, as the plugin, when there is none; then it writes the record, in every case. So a Pi that already has a
// Coding gets nothing, one without gets exactly one, and a Coding removed or archived later never comes back (the record stays).
// A crash between the make and the record is safe: the next pass finds the Coding and only writes the record.

import {
	type Ctx,
	contribute,
	defineTable,
	eq,
	type FacetHost,
	int,
	local,
	method,
	obj,
	type P4Principal,
	queries,
	query,
	str,
} from "@earendil-works/p4/v1";
import { makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import { Coding } from "./contract.ts";

/** The coding plugin, as the maker of a fresh Pi's Coding. */
const PLUGIN = { kind: "plugin", plugin: "@earendil-works/p4-coding" } as const;

/** The starter Coding's name: stored data, so one language (people rename it). */
const NAME = "Coding";

/** The record that Pi's starter Coding was decided (made, or not needed): one row per Pi. */
const Rows = defineTable("coding.starter", {
	version: 1,
	columns: { pi: str(), at: int() },
	key: ["pi"],
});

/** The starter's record: Pi's row, and its write. Server code of this plugin only: it checks no caller. */
export const StarterStore = local("coding.starter-store", {
	version: 1,
	params: {},
	members: {
		/** Pi `pi`'s record (none: not decided yet). */
		decided: queries(obj({ pi: str(), at: int() }), { of: obj({ pi: str() }) }),
		/** Records that Pi `pi`'s starter Coding was decided. */
		decide: method(obj({ pi: str() })),
	},
});

/** Serves the starter's record and its pass on `host`. */
export function serveStarter(host: FacetHost<P4Principal>): void {
	host.serve(StarterStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			decided: self.queries(
				rows,
				{ map: ({ pi, at }) => ({ pi, at }) },
				{ of: ({ pi }: { pi: string }) => query(Rows).where((row) => eq(row.pi, pi)) },
			),
			decide: ({ pi }, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { pi, at: Date.now() });
					return null;
				}, ctx),
		};
	});
	contribute(host, "coding.starter", (self) => {
		// One pass at the start: a pass that fails runs again after its backoff.
		self.on(self.writable(true), (_start, ctx) => starterPass(ctx));
		return {};
	});
}

/** The pass (see the file's head). */
async function starterPass(ctx: Ctx<P4Principal>): Promise<void> {
	const things = await ctx.get(Things, {});
	const store = await ctx.get(StarterStore, {});
	const pi = await things.pi({}, ctx);
	if ((await store.decided.of.page({ pi }, 1, ctx)).items.length > 0) return;
	if (!(await things.hasWorkspaceOf({ kind: Coding.name }, ctx)))
		await makeWorkspace(things, Coding, { workspace: pi, name: NAME, input: {}, by: PLUGIN }, ctx);
	await store.decide({ pi }, ctx);
}
