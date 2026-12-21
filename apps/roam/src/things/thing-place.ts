// Where a thing lives (`ThingPlace`, target §14), for a caller who knows a thing's id and not its place; and what a
// place asks of the caller to place it there (`PlaceNeeds`).
// It answers only a caller whose rung at that place by rule (c) with X = L gives at least one tick on the thing's kind.
// One denial for every case they aren't let in (gone, archived, no role there, no tick on the kind), so it is no
// existence oracle; a move to a place where they aren't let in denies them without the new id ever being sent.
//
// Import order: `/v1` is the entry (see `contract.ts`).

import { KindName, lit, nul, obj, Server, type Static, ThingId, union, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { thingsPlugin } from "./plugin.ts";
// The rung schema from its file: `/v1` re-exports this module, a value read at load needs its source.
import { Rung } from "./rungs.ts";

/**
 * Where `thing` lives, for a caller let in on it there (its rung at the place, or its own row on the thing). The frame
 * that denies a holder carries `workspace: ""`: no place, never Pi's id though `""` spells `PI_WORKSPACE` in params;
 * read it only while admitted, never pass it on.
 */
export const ThingPlace = thingsPlugin.remote("thing-place", {
	version: 1,
	params: { thing: ThingId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { workspace: WorkspaceId },
});

/** The World's answer for one thing and caller: the place it lives in, or one `denied` (see `ThingPlace`). */
export const PlacedAnswer = union([obj({ kind: lit("ready"), workspace: WorkspaceId }), obj({ kind: lit("denied") })]);

/** The World's answer for one thing and caller (see `PlacedAnswer`). */
export type PlacedAnswer = Static<typeof PlacedAnswer>;

/**
 * The rung the caller lacks at `workspace` to hide or show, move or remove a thing of kind `kind` there, as the kind's
 * `placeAtLeast` asks (`placeShortfall`, the commit's rule; `null`: none lacking, or a kind asking none), for a caller
 * present there, live: what a move dialog asks of the destination chosen.
 */
export const PlaceNeeds = thingsPlugin.remote("place-needs", {
	version: 1,
	params: { workspace: WorkspaceId, kind: KindName },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { needs: union([Rung, nul()]) },
});
