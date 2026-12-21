// The session defaults on the server (`pi.sessions.defaults`, target §20): each defaults thing's values, one row each.
// The things its values name (a location's machine, a model's provider) are indexed columns, so a move's report counts
// the defaults naming a thing without reading every row. A folder is placed on its machine before it is written (the
// folder as the machine spells it). A stored location has no pattern or bounds (a Windows folder too); version 1's
// cells, a POSIX folder only, are read as they are. From version 3 a location is a choice (`LocationChoice`): a folder,
// or a scratch folder made for each session; an older cell's folder is a folder choice, and its `null` (This device's
// home then) is read as the first choice, a scratch folder on This device. Pi's defaults take values from the config
// files (`defaults-policy.ts`).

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
	lit,
	method,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	type Schema,
	type Static,
	str,
	ThingId,
	ThingsList,
	type Tx,
	union,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { type Applied, thingServer } from "@earendil-works/pi-roam/v1/server";
import { placedLocation } from "@earendil-works/pi-roam/v1/server/environments";
import {
	DefaultsFields,
	FIRST_DEFAULTS,
	LocationChoiceOrNull,
	ModelChoiceOrNull,
	SESSION_DEFAULTS_FIELDS,
	SessionDefaults,
	SessionDefaultsId,
	SessionDefaultsKind,
	ViewOrNull,
} from "./contract.ts";
import { convertDefaults, DEFAULTS_FILE_FIELDS } from "./defaults-policy.ts";
import { messages } from "./messages.ts";
import { withPlacedChoice } from "./placed-fields.ts";
import { sessionsPlugin } from "./plugin.ts";
import { LocationOrNullV1, NO_MACHINE, providerOf, StoredLocation, StoredLocationOrNull } from "./tables.ts";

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
		// As version 1 stores them: a POSIX folder only.
		defaults: json(storedDefaults(LocationOrNullV1), { version: 1 }),
		machine: str<MachineId>(),
		provider: str<ProviderId>(),
	},
	key: ["sessionDefaults"],
	indexes: { by_machine: ["machine", "sessionDefaults"], by_provider: ["provider", "sessionDefaults"] },
});

/** The defaults as a version 2 cell stores them: a location or `null` (This device's home then). */
const DefaultsV2 = storedDefaults(StoredLocationOrNull);

/**
 * Each defaults thing's values (see `RowsV1`), version 2: the location stored without pattern or bounds
 * (`StoredLocationOrNull`); a version 1 cell is one already, read as it is.
 */
export const RowsV2 = evolveTable(RowsV1, (t) =>
	t.json(
		"defaults",
		// A version 1 cell passed its stricter schema when it was written: a value of this one too.
		json(DefaultsV2, { version: 2, migrate: (old) => old as Static<typeof DefaultsV2> }),
	),
);

/** A location choice as a cell stores it (`LocationChoiceOrNull`), its folder without pattern or bounds. */
const StoredChoiceOrNull = union([
	obj({ kind: lit("folder"), location: StoredLocation }),
	obj({ kind: lit("scratch"), machine: str<MachineId>() }),
	nul(),
]);

/**
 * Each defaults thing's values (see `RowsV2`), version 3: the location a choice (`StoredChoiceOrNull`); an older
 * cell's folder becomes a folder choice, its `null` stays (now the first choice: a scratch folder on This device).
 */
const Rows = evolveTable(RowsV2, (t) =>
	t.json(
		"defaults",
		json(storedDefaults(StoredChoiceOrNull), {
			version: 3,
			// Versions 1 and 2 passed `storedDefaults(StoredLocationOrNull)` (version 1's a stricter one) when written.
			migrate: (old) => {
				const { location, ...rest } = old as Static<typeof DefaultsV2>;
				return { ...rest, location: location === null ? null : { kind: "folder", location } } as SessionDefaults;
			},
		}),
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

/** `DefaultsFields` as the store writes them: a folder placed. */
const PLACED_FIELDS = { ...DefaultsFields, location: opt(LocationChoiceOrNull) };

/** The defaults things' values: one by thing, and the writes. Server code of this plugin only: it checks no caller. */
export const DefaultsStore = sessionsPlugin.local("defaults-store", {
	// 2: a folder or path in either system's spelling (`FolderPath`: a Windows one too); 3: the location a choice.
	version: 3,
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
export function serveDefaults(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(DefaultsStore, (_params, self) => {
		const rows = self.table(Rows);
		/** Puts defaults thing `sessionDefaults`' row: its values and the things they name. */
		const put = (tx: Tx, sessionDefaults: SessionDefaultsId, defaults: SessionDefaults) =>
			tx.put(rows, {
				sessionDefaults,
				defaults,
				machine: chosenMachine(defaults.location),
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
					// No lock binds session defaults, but a write whose call was cancelled by its commit (a push given up, a
					// page gone) is refused as `checkLocks` refuses one: Chord drops a cancellation once the write is queued.
					tx.check(() => ctx.abortSignal?.throwIfAborted());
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
				setFields: async (asked, ctx) => {
					const fields = await withPlacedChoice(asked, (location) => placedLocation(workspace, location, ctx));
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
		// Pi's defaults from the config files (`defaults-policy.ts`); no lock: a person's change stands.
		policy: {
			value: {
				fields: SESSION_DEFAULTS_FIELDS,
				file: DEFAULTS_FILE_FIELDS,
				convert: (_sessionDefaults, inputs, ctx) => convertDefaults(inputs, ctx),
				read: async (sessionDefaults, ctx) => {
					const store = await ctx.get(DefaultsStore, {});
					return (
						(await store.defaults.ofSessionDefaults.page({ sessionDefaults }, 1, ctx)).items[0] ?? FIRST_DEFAULTS
					);
				},
				apply: async (sessionDefaults, fields, ctx) => {
					// Each field given is in its stored form (`convert` placed a folder): one commit writes them all, each
					// answered written.
					await (await ctx.get(DefaultsStore, {})).setFields({ sessionDefaults, fields }, ctx);
					return Object.fromEntries(Object.keys(fields).map((field) => [field, WRITTEN])) as {
						readonly [K in keyof typeof SESSION_DEFAULTS_FIELDS]?: Applied;
					};
				},
				// Its reasons (a folder not placed, a name that isn't a thing's) in English in pi.json's report.
				messages,
			},
		},
	});
}

/** That `apply` wrote a field. */
const WRITTEN: Applied = { kind: "written" };

/** The machine a location choice names, its row's `machine` (`NO_MACHINE`: the first choice, This device's found later). */
function chosenMachine(location: LocationChoiceOrNull): MachineId {
	if (location === null) return NO_MACHINE;
	return location.kind === "folder" ? location.location.machine : location.machine;
}

/**
 * The nearest session defaults at or above `workspace`, read as the server (every thing there is given to it): the last
 * row of the server's `ThingsList` of the kind (nearest last, the World's order) that isn't hidden there, its values
 * from its store; none there: the first values.
 */
export async function nearestDefaults(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<SessionDefaults> {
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
