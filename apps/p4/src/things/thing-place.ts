// Where a thing lives (`ThingPlace`, target §14), for a caller who knows a thing's id and not its place.
// It answers only a caller whose rung at that place by rule (c) with X = L gives at least one tick on the thing's kind.
// One denial for every case they aren't let in (gone, archived, no role there, no tick on the kind), so it is no
// existence oracle; a move to a place where they aren't let in denies them without the new id ever being sent.
//
// Import order: `/v1` is the entry (see `contract.ts`).

import { lit, obj, Server, type Static, ThingId, union, WorkspaceId } from "@earendil-works/p4/v1";
import { thingsPlugin } from "./plugin.ts";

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
