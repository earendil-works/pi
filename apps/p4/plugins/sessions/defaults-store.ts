// The session defaults' store contract (`DefaultsStore`, served by `defaults.ts`) and `nearestDefaults`, which reads the
// nearest defaults at or above a workspace as the server: the session workspace kind's `making` where a session is
// made (`session.ts`), the coding plugin's project kind for what a project's own Defaults leave out
// (`contract.server.ts`). The table stays in `defaults.ts`: this module is copied into other plugins' bundles through
// `contract.server.ts`, so it declares no stored data (plugins.md §6).

import {
	arr,
	type Ctx,
	idOf,
	method,
	obj,
	type P4Principal,
	queries,
	type Static,
	str,
	ThingId,
	ThingsList,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { ProviderId } from "@earendil-works/p4/v1/providers";
import { DefaultsFields, FIRST_DEFAULTS, SessionDefaults, SessionDefaultsId, SessionDefaultsKind } from "./contract.ts";
import { sessionsPlugin } from "./plugin.ts";

/** A defaults thing as a move's report reads it: its id and the things its values name (none: `NO_MACHINE`, ...). */
export const DefaultsNames = obj({
	sessionDefaults: SessionDefaultsId,
	machine: str<MachineId>(),
	provider: str<ProviderId>(),
});

/** A defaults thing as a move's report reads it (see `DefaultsNames`). */
export type DefaultsNames = Static<typeof DefaultsNames>;

/** The defaults things' values: one by thing, and the writes. Server code of this plugin only: it checks no caller. */
export const DefaultsStore = sessionsPlugin.local("defaults-store", {
	version: 1,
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
		setFields: method(obj({ sessionDefaults: SessionDefaultsId, fields: obj(DefaultsFields) }), SessionDefaults),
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
