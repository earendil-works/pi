// Coding in a fresh Pi (target §8, the built-in workspace kinds): a Pi comes with one Coding, made once by the coding
// plugin. At its server facet's start (and again after a failed pass, with backoff) one pass reads its own record;
// with none, it asks whether a Coding exists anywhere below Pi, live or archived, not removed
// (`Things.hasWorkspaceOfKind`), and makes one in Pi, as the plugin, when none does; then it writes the record, in
// every case. So a Pi that has a Coding gets nothing, one without gets exactly one, and a Coding removed or archived
// once the record is written never comes back (the record stays). A crash or a failed write between the make and the
// record makes no second while that Coding stands: the next pass finds it, also once archived, and only writes the
// record. One removed before that pass leaves a Pi with no Coding and no record, like a fresh one: it gets a new one.

import {
	type Ctx,
	contribute,
	eq,
	type FacetHost,
	method,
	obj,
	type P4Principal,
	type PluginName,
	queries,
	query,
	type Source,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import { Coding } from "./contract.ts";
import { codingPlugin } from "./plugin.ts";

/** The coding plugin, as the maker of a fresh Pi's Coding. */
// Its own package name: the name the base discovers it by.
const PLUGIN: Source = { kind: "plugin", plugin: "@earendil-works/p4-coding" as PluginName };

/** The starter Coding's name: stored data, so one language (people rename it). */
const NAME = "Coding";

/** The record that Pi's starter Coding was decided (made, or not needed): one row per Pi. */
const Rows = codingPlugin.table("starter", {
	version: 1,
	columns: { pi: WorkspaceId },
	key: ["pi"],
});

/** The starter's record: Pi's row, and its write. Server code of this plugin only: it checks no caller. */
export const StarterStore = codingPlugin.local("starter-store", {
	version: 1,
	params: {},
	members: {
		/** Pi `pi`'s record (none: not decided yet). */
		decided: queries(obj({ pi: WorkspaceId }), { one: obj({ pi: WorkspaceId }) }),
		/** Records that Pi `pi`'s starter Coding was decided. */
		decide: method(obj({ pi: WorkspaceId })),
	},
});

/** Serves the starter's record and its pass on `host`. */
export function serveStarter(host: FacetHost<P4Principal>): void {
	host.serve(StarterStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			decided: self.queries(
				rows,
				{ map: ({ pi }) => ({ pi }) },
				{ one: ({ pi }: { pi: WorkspaceId }) => query(Rows).where((row) => eq(row.pi, pi)) },
			),
			decide: ({ pi }, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { pi });
					return null;
				}, ctx),
		};
	});
	contribute(host, codingPlugin.id("starter"), (self) => {
		// Once at the start; a pass that throws runs again after the backoff.
		self.onLive((ctx) => starterPass(ctx));
		return {};
	});
}

/** The pass (see the file's head). */
async function starterPass(ctx: Ctx<P4Principal>): Promise<void> {
	const things = await ctx.get(Things, {});
	const store = await ctx.get(StarterStore, {});
	const pi = await things.pi({}, ctx);
	if ((await store.decided.one.page({ pi }, 1, ctx)).items.length > 0) return;
	if (!(await things.hasWorkspaceOfKind({ kind: Coding.name }, ctx)))
		await makeWorkspace(things, Coding, { workspace: pi, name: NAME, input: {}, by: PLUGIN }, ctx);
	await store.decide({ pi }, ctx);
}
