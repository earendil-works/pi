// The session defaults on the server (`pi.sessions.defaults`, target §20): each defaults thing's
// values, one row per thing in a table of its own, served as `DefaultsStore` (`defaults-store.ts`), written by its
// `making` before the commit that makes it, set with Edit, and gone with the thing; the things its values name (a
// location's machine, a model's provider) are indexed columns, so a move's report counts the defaults naming a thing
// without reading every row (`references.ts`).

import {
	eq,
	type FacetHost,
	inArray,
	json,
	type P4Principal,
	query,
	str,
	type ThingId,
	type Tx,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { ProviderId } from "@earendil-works/p4/v1/providers";
import { thingServer } from "@earendil-works/p4/v1/server";
import { FIRST_DEFAULTS, SessionDefaults, SessionDefaultsId, SessionDefaultsKind } from "./contract.ts";
import { DefaultsStore } from "./defaults-store.ts";
import { sessionsPlugin } from "./plugin.ts";
import { machineOf, providerOf } from "./tables.ts";

/**
 * Each defaults thing's values, and the things they name (`machine`, `provider`: `NO_MACHINE`, `NO_PROVIDER` for none;
 * indexes `by_machine`, `by_provider`).
 */
const Rows = sessionsPlugin.table("defaults", {
	version: 1,
	columns: {
		sessionDefaults: SessionDefaultsId,
		defaults: json(SessionDefaults, { version: 1 }),
		machine: str<MachineId>(),
		provider: str<ProviderId>(),
	},
	key: ["sessionDefaults"],
	indexes: { by_machine: ["machine", "sessionDefaults"], by_provider: ["provider", "sessionDefaults"] },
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
		implement: ({ thing: sessionDefaults, self }) => {
			const store = self.get(DefaultsStore, {});
			return {
				defaults: () => {
					const row = self.liveQuery(store.defaults.ofSessionDefaults, { sessionDefaults }, { first: 1 });
					// No row only once the thing went (its `making` wrote one): the first values.
					return self.derive([row], ([{ rows: found }]) => found[0] ?? FIRST_DEFAULTS);
				},
				setFields: (fields, ctx) => store.setFields({ sessionDefaults, fields }, ctx),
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
