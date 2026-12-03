// The session defaults on the server (`sessions.defaults`, target §20): each defaults thing's values, one row per thing
// in a table of its own (`DefaultsStore`), written by its `making` before the commit that makes it, set with Edit, and
// gone with the thing. `nearestDefaults` reads the nearest one at or above a workspace, as the server: the session
// workspace kind's `making` where a session is made (`session.ts`), the coding plugin's project kind for what a
// project's own Defaults leave out.

import {
	type Ctx,
	defineTable,
	eq,
	type FacetHost,
	json,
	local,
	method,
	obj,
	type P4Principal,
	queries,
	query,
	str,
	ThingsList,
} from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { SessionDefaults, SessionDefaultsKind } from "./contract.ts";

/** Each defaults thing's values. */
const Rows = defineTable("sessions.defaults", {
	version: 1,
	columns: { thing: str(), defaults: json(SessionDefaults, { version: 1 }) },
	key: ["thing"],
});

/** The defaults things' values: one by thing, and the writes. Server code of this plugin only: it checks no caller. */
export const DefaultsStore = local("sessions.defaults-store", {
	version: 1,
	params: {},
	members: {
		/** Defaults thing `thing`'s values (none: no such thing). */
		defaults: queries(SessionDefaults, { of: obj({ thing: str() }) }),
		/** Writes defaults thing `thing`'s values (a new thing's, or a change). */
		set: method(obj({ thing: str(), defaults: SessionDefaults })),
		/** Removes defaults thing `thing`'s values. Safe to repeat. */
		remove: method(obj({ thing: str() })),
	},
});

/** Serves `DefaultsStore` and the defaults kind on `host`. */
export function serveDefaults(host: FacetHost<P4Principal>): void {
	host.serve(DefaultsStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			defaults: self.queries(
				rows,
				{ map: ({ defaults }) => defaults },
				{
					// The key.
					of: ({ thing }: { thing: string }) => query(Rows).where((row) => eq(row.thing, thing)),
				},
			),
			set: ({ thing, defaults }, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { thing, defaults });
					return null;
				}, ctx),
			remove: ({ thing }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { thing });
					return null;
				}, ctx),
		};
	});
	thingServer(host, SessionDefaultsKind, {
		implement: ({ thing, self }) => {
			const store = self.get(DefaultsStore, {});
			return {
				defaults: () => {
					const row = self.liveQuery(store.defaults.of, { thing }, { first: 1 });
					return self.derive([row], ([{ rows: found }]) => found[0] ?? NONE);
				},
				set: ({ defaults }, ctx) => store.set({ thing, defaults }, ctx),
			};
		},
		making: async ({ thing, input }, ctx) => {
			await (await ctx.get(DefaultsStore, {})).set({ thing, defaults: input.defaults }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(DefaultsStore, {})).remove({ thing }, ctx);
		},
	});
}

/**
 * A defaults thing's values while its row is not there (its `making` wrote one; none only once it went), and what a
 * session starts with when no defaults are found (none made, or none at or above).
 */
const NONE: SessionDefaults = { model: null, location: null, shared: true, opensWith: null };

/**
 * The nearest session defaults at or above `workspace`, read as the server (every thing there is given to it): the last
 * row of the server's `ThingsList` of the kind (nearest last, the World's order) that isn't hidden there, its values
 * from its store.
 */
export async function nearestDefaults(workspace: string, ctx: Ctx<P4Principal>): Promise<SessionDefaults> {
	const things = await ctx.get(ThingsList, { workspace, of: SessionDefaultsKind.name, from: "" });
	// The list is sent only while followed: one look, then let go.
	const listed = await things.list.watch(ctx);
	const nearest = listed.value.rows.findLast((row) => !row.hidden);
	await listed.stop();
	if (nearest === undefined) return NONE;
	const store = await ctx.get(DefaultsStore, {});
	return (await store.defaults.of.page({ thing: nearest.id }, 1, ctx)).items[0] ?? NONE;
}
