// The session defaults on the server (`pi.sessions.defaults`, target §20): each defaults thing's
// values, one row per thing in a table of its own (`DefaultsStore`), written by its `making` before the commit that
// makes it, set with Edit, and gone with the thing; the things its values name (a location's machine, a model's
// provider) are indexed columns, so a move's report counts the defaults naming a thing without reading every row
// (`references.ts`). `nearestDefaults` reads the nearest one at or above a workspace, as the server: the session
// workspace kind's `making` where a session is made (`session.ts`), the coding plugin's project kind for what a
// project's own Defaults leave out. A location `setFields` names is placed on its machine before it is written
// (`placedLocation`: the folder as the machine spells it; a missing one refuses); a make's comes placed (its input). The table's version 2 stores the location without pattern or bounds
// (`StoredLocationOrNull`: a Windows folder too), where version 1 stored a POSIX folder only.

import {
	arr,
	bool,
	type Ctx,
	eq,
	evolveTable,
	type FacetHost,
	idOf,
	inArray,
	json,
	method,
	obj,
	opt,
	type P4Principal,
	queries,
	query,
	type Schema,
	type Static,
	str,
	ThingId,
	ThingsList,
	type Tx,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { ProviderId } from "@earendil-works/p4/v1/providers";
import { thingServer } from "@earendil-works/p4/v1/server";
import { placedLocation } from "@earendil-works/p4/v1/server/environments";
import {
	DefaultsFields,
	FIRST_DEFAULTS,
	LocationOrNull,
	ModelChoiceOrNull,
	SessionDefaults,
	SessionDefaultsId,
	SessionDefaultsKind,
	ViewOrNull,
} from "./contract.ts";
import { sessionsPlugin } from "./plugin.ts";
import { LocationOrNullV1, machineOf, providerOf, StoredLocationOrNull } from "./tables.ts";

/** The defaults (`SessionDefaults`) as a cell stores them, with `location` as its location's schema. */
function storedDefaults<L>(location: Schema<L>) {
	return obj({ model: ModelChoiceOrNull, location, shared: bool(), opensWith: ViewOrNull });
}

/**
 * Each defaults thing's values, and the things they name (`machine`, `provider`: `NO_MACHINE`, `NO_PROVIDER` for none;
 * indexes `by_machine`, `by_provider`).
 */
export const RowsV1 = sessionsPlugin.table("defaults", {
	version: 1,
	columns: {
		sessionDefaults: SessionDefaultsId,
		// As version 1 stored them: `SessionDefaults` then, a POSIX folder only.
		defaults: json(storedDefaults(LocationOrNullV1), { version: 1 }),
		machine: str<MachineId>(),
		provider: str<ProviderId>(),
	},
	key: ["sessionDefaults"],
	indexes: { by_machine: ["machine", "sessionDefaults"], by_provider: ["provider", "sessionDefaults"] },
});

/**
 * Each defaults thing's values (see `RowsV1`), version 2: the location stored without pattern or bounds
 * (`StoredLocationOrNull`); a version 1 cell is one already, read as it is.
 */
const Rows = evolveTable(RowsV1, (t) =>
	t.json(
		"defaults",
		// A version 1 cell passed its stricter schema when it was written: a value of this one too.
		json(storedDefaults(StoredLocationOrNull), { version: 2, migrate: (old) => old as SessionDefaults }),
	),
);

/** A defaults thing as a move's report reads it: its id and the things its values name (none: `NO_MACHINE`, ...). */
export const DefaultsNames = obj({
	sessionDefaults: SessionDefaultsId,
	machine: str<MachineId>(),
	provider: str<ProviderId>(),
});

/** A defaults thing as a move's report reads it (see `DefaultsNames`). */
export type DefaultsNames = Static<typeof DefaultsNames>;

/** `DefaultsFields` as the store writes them: the location placed. */
const PLACED_FIELDS = { ...DefaultsFields, location: opt(LocationOrNull) };

/** The defaults things' values: one by thing, and the writes. Server code of this plugin only: it checks no caller. */
export const DefaultsStore = sessionsPlugin.local("defaults-store", {
	// 2: a folder or path in either system's spelling (`FolderPath`: a Windows one too).
	version: 2,
	params: {},
	members: {
		/** Defaults thing `sessionDefaults`' values (none: no such thing). */
		defaults: queries(SessionDefaults, { ofSessionDefaults: obj({ sessionDefaults: SessionDefaultsId }) }),
		/** Writes defaults thing `sessionDefaults`' values (a new thing's, or a change). */
		set: method(obj({ sessionDefaults: SessionDefaultsId, defaults: SessionDefaults })),
		/**
		 * Changes defaults thing `sessionDefaults`' values in one commit: each field of `fields` given replaces its own,
		 * the others kept as stored then (two changes at once both hold). Answers the values written.
		 */
		setFields: method(obj({ sessionDefaults: SessionDefaultsId, fields: obj(PLACED_FIELDS) }), SessionDefaults),
		/** Removes defaults thing `sessionDefaults`' values. Safe to repeat. */
		remove: method(obj({ sessionDefaults: SessionDefaultsId })),
		/**
		 * The defaults things naming things (a move's report): those whose location's machine (`byMachine`) or model's
		 * provider (`byProvider`) is one of `things` (of any kind: the things a move loses), each in its index's order;
		 * those of `sessionDefaults` (the key).
		 */
		names: queries(DefaultsNames, {
			byMachine: obj({ things: arr(ThingId) }),
			byProvider: obj({ things: arr(ThingId) }),
			ofSessionDefaults: obj({ sessionDefaults: arr(SessionDefaultsId) }),
		}),
	},
});

/** Serves `DefaultsStore` and the defaults kind on `host`. */
export function serveDefaults(host: FacetHost<P4Principal>): void {
	host.serve(DefaultsStore, (_params, self) => {
		const rows = self.table(Rows);
		/** Puts defaults thing `sessionDefaults`' row: its values and the things they name. */
		const put = (tx: Tx, sessionDefaults: SessionDefaultsId, defaults: SessionDefaults) =>
			tx.put(rows, {
				sessionDefaults,
				defaults,
				machine: machineOf(defaults.location),
				provider: providerOf(defaults.model),
			});
		return {
			defaults: self.queries(
				rows,
				{ map: ({ defaults }) => defaults },
				{
					// The key.
					ofSessionDefaults: ({ sessionDefaults }: { sessionDefaults: SessionDefaultsId }) =>
						query(Rows).where((row) => eq(row.sessionDefaults, sessionDefaults)),
				},
			),
			set: ({ sessionDefaults, defaults }, ctx) =>
				self.tx(async (tx) => {
					put(tx, sessionDefaults, defaults);
					return null;
				}, ctx),
			setFields: ({ sessionDefaults, fields }, ctx) =>
				self.tx(async (tx) => {
					const defaults = {
						...((await tx.get(rows, { sessionDefaults }))?.defaults ?? FIRST_DEFAULTS),
						...fields,
					};
					put(tx, sessionDefaults, defaults);
					return defaults;
				}, ctx),
			remove: ({ sessionDefaults }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { sessionDefaults });
					return null;
				}, ctx),
			names: self.queries(
				rows,
				{ map: ({ sessionDefaults, machine, provider }) => ({ sessionDefaults, machine, provider }) },
				{
					// Index `by_machine`, in its order (the key appended: `sessionDefaults`).
					byMachine: ({ things }: { things: ThingId[] }) =>
						query(Rows)
							.where((row) => inArray<ThingId>(row.machine, things))
							.orderBy((row) => row.machine),
					// Index `by_provider`, in its order.
					byProvider: ({ things }: { things: ThingId[] }) =>
						query(Rows)
							.where((row) => inArray<ThingId>(row.provider, things))
							.orderBy((row) => row.provider),
					// The key.
					ofSessionDefaults: ({ sessionDefaults }: { sessionDefaults: SessionDefaultsId[] }) =>
						query(Rows).where((row) => inArray(row.sessionDefaults, sessionDefaults)),
				},
			),
		};
	});
	thingServer(host, SessionDefaultsKind, {
		implement: ({ thing: sessionDefaults, workspace, self }) => {
			const store = self.get(DefaultsStore, {});
			return {
				defaults: () => {
					const row = self.liveQuery(store.defaults.ofSessionDefaults, { sessionDefaults }, { first: 1 });
					// No row only once the thing went (its `making` wrote one): the first values.
					return self.derive([row], ([{ rows: found }]) => found[0] ?? FIRST_DEFAULTS);
				},
				setFields: async ({ location, ...rest }, ctx) => {
					const placed =
						location === undefined || location === null
							? location
							: await placedLocation(workspace, location, ctx);
					const fields = { ...rest, ...(placed === undefined ? {} : { location: placed }) };
					return store.setFields({ sessionDefaults, fields }, ctx);
				},
			};
		},
		making: async ({ thing: sessionDefaults, input }, ctx) => {
			await (await ctx.get(DefaultsStore, {})).set({ sessionDefaults, defaults: input.defaults }, ctx);
		},
		deleted: async (sessionDefaults, ctx) => {
			await (await ctx.get(DefaultsStore, {})).remove({ sessionDefaults }, ctx);
		},
	});
}

/**
 * The nearest session defaults at or above `workspace`, read as the server (every thing there is given to it): the last
 * row of the server's `ThingsList` of the kind (nearest last, the World's order) that isn't hidden there, its values
 * from its store; none there: the first values.
 */
export async function nearestDefaults(workspace: WorkspaceId, ctx: Ctx<P4Principal>): Promise<SessionDefaults> {
	const things = await ctx.get(ThingsList, { workspace, kind: SessionDefaultsKind.name, from: "" });
	// The list is sent only while followed: one look, then let go.
	const listed = await things.list.watch(ctx);
	const nearest = listed.value.rows.findLast((row) => !row.hidden);
	await listed.stop();
	if (nearest === undefined) return FIRST_DEFAULTS;
	const store = await ctx.get(DefaultsStore, {});
	// The rows are of the kind asked for: each one's thing is a defaults thing.
	const sessionDefaults = idOf(SessionDefaultsKind, nearest);
	if (sessionDefaults === undefined) return FIRST_DEFAULTS;
	return (await store.defaults.ofSessionDefaults.page({ sessionDefaults }, 1, ctx)).items[0] ?? FIRST_DEFAULTS;
}
