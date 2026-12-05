// The session defaults on the server (`sessions.defaults`, target §20): each defaults thing's values, one row per thing
// in a table of its own (`DefaultsStore`), written by its `making` before the commit that makes it, set with Edit, and
// gone with the thing; the things its values name (a location's machine, a model's provider) are indexed columns, so a
// move's report counts the defaults naming a thing without reading every row (`references.ts`). `nearestDefaults`
// reads the nearest one at or above a workspace, as the server: the session workspace kind's `making` where a session
// is made (`session.ts`), the coding plugin's project kind for what a project's own Defaults leave out.

import {
	arr,
	type Ctx,
	defineTable,
	eq,
	type FacetHost,
	inArray,
	json,
	local,
	method,
	obj,
	type P4Principal,
	queries,
	query,
	type Static,
	str,
	ThingsList,
} from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { SessionDefaults, SessionDefaultsKind } from "./contract.ts";
import { machineOf, providerOf } from "./tables.ts";

/**
 * Each defaults thing's values, and the things they name (`machine`, `provider`: `""` for none; indexes `by_machine`,
 * `by_provider`).
 */
const Rows = defineTable("sessions.defaults", {
	version: 1,
	columns: { thing: str(), defaults: json(SessionDefaults, { version: 1 }), machine: str(), provider: str() },
	key: ["thing"],
	indexes: { by_machine: ["machine", "thing"], by_provider: ["provider", "thing"] },
});

/** A defaults thing as a move's report reads it: its id and the things its values name (`""` for none). */
export const DefaultsNames = obj({ thing: str(), machine: str(), provider: str() });

/** A defaults thing as a move's report reads it (see `DefaultsNames`). */
export type DefaultsNames = Static<typeof DefaultsNames>;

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
		/**
		 * The defaults things naming things (a move's report): those whose location's machine (`byMachine`) or model's
		 * provider (`byProvider`) is one of `things`, each in its index's order; those of ids `defaults` (the key).
		 */
		names: queries(DefaultsNames, {
			byMachine: obj({ things: arr(str()) }),
			byProvider: obj({ things: arr(str()) }),
			ofThings: obj({ defaults: arr(str()) }),
		}),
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
					const machine = machineOf(defaults.location);
					tx.put(rows, { thing, defaults, machine, provider: providerOf(defaults.model) });
					return null;
				}, ctx),
			remove: ({ thing }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { thing });
					return null;
				}, ctx),
			names: self.queries(
				rows,
				{ map: ({ thing, machine, provider }) => ({ thing, machine, provider }) },
				{
					// Index `by_machine`, in its order (the key appended: `thing`).
					byMachine: ({ things }: { things: string[] }) =>
						query(Rows)
							.where((row) => inArray(row.machine, things))
							.orderBy((row) => row.machine),
					// Index `by_provider`, in its order.
					byProvider: ({ things }: { things: string[] }) =>
						query(Rows)
							.where((row) => inArray(row.provider, things))
							.orderBy((row) => row.provider),
					// The key.
					ofThings: ({ defaults }: { defaults: string[] }) =>
						query(Rows).where((row) => inArray(row.thing, defaults)),
				},
			),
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
	return (await store.defaults.of.page({ thing: nearest.thing }, 1, ctx)).items[0] ?? NONE;
}
