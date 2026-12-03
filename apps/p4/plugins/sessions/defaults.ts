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
	int,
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
import { machineOf, providerOf } from "./store.ts";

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

/** One defaults thing naming a thing in its values: the defaults thing (`defaults`) and the thing it names. */
const DefaultsNaming = obj({ defaults: str(), thing: str() });

/** How many defaults things name a thing. */
const DefaultsTally = obj({ thing: str(), count: int() });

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
		/** How many values name one of `things` (counted in the indexes `by_machine` and `by_provider`). */
		namingCount: method(obj({ things: arr(str()) }), int()),
		/**
		 * The defaults things whose values name one of `things`, once per thing named (read by the indexes). Server code
		 * only: it has no bound of its own; a move's report reads it only when `namingCount` is below the number of
		 * workspaces it counts in.
		 */
		naming: method(obj({ things: arr(str()) }), arr(DefaultsNaming)),
		/** How many of defaults things `defaults` name each of `things` (read by each one's key). */
		namingOf: method(obj({ defaults: arr(str()), things: arr(str()) }), arr(DefaultsTally)),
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
			namingCount: async ({ things }, ctx) =>
				(await rows.count(
					query(Rows).where((row) => inArray(row.machine, things)),
					ctx,
				)) +
				(await rows.count(
					query(Rows).where((row) => inArray(row.provider, things)),
					ctx,
				)),
			naming: async ({ things }, ctx) => {
				const found: Static<typeof DefaultsNaming>[] = [];
				for (const column of NAMING) {
					for await (const row of rows.rows(
						query(Rows).where((r) => inArray(r[column], things)),
						ctx,
					)) {
						found.push({ defaults: row.thing, thing: row[column] });
					}
				}
				return found;
			},
			namingOf: async ({ defaults, things }, ctx) => {
				const named = new Set(things);
				const counts = new Map<string, number>();
				for await (const row of rows.rows(
					query(Rows).where((r) => inArray(r.thing, defaults)),
					ctx,
				)) {
					for (const column of NAMING) {
						if (named.has(row[column])) counts.set(row[column], (counts.get(row[column]) ?? 0) + 1);
					}
				}
				return [...counts].map(([thing, count]) => ({ thing, count }));
			},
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

/** The columns naming things. */
const NAMING = ["machine", "provider"] as const;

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
