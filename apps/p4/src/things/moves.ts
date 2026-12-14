// What moving a workspace answers and what its pre-move report says (target §8, "Moving a workspace"): the shapes the
// server and the page share. The report is read before a person confirms a move, under the move's own check, so it
// says nothing the move wouldn't: the things its places' agents stop getting from above (named where the caller is
// let in on them, else counted), the people who lose it (named where the caller sees people, else counted), the
// group uses the move removes, and the stored choices naming a lost thing in its live places (archived ones left out
// and said so). `MovePreview` keeps one destination's report live while it is held.

import {
	arr,
	bool,
	int,
	KindName,
	MessageSchema,
	nul,
	obj,
	Server,
	type Static,
	str,
	ThingId,
	union,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { shareRowFields } from "./lists.ts";
import { thingsPlugin } from "./plugin.ts";
import { Role, Rung } from "./rungs.ts";

/** How many uses of groups managed by a workspace it leaves a move removed: role rows, invites. */
export const MovedUses = obj({ roles: int(), invites: int() });

/** The uses a move removed (see `MovedUses`). */
export type MovedUses = Static<typeof MovedUses>;

/** A thing a move takes away, in the one row shape: its id, kind and name. */
export const LostThing = obj({ thing: ThingId, kind: KindName, name: str() });

/** A thing a move takes away (see `LostThing`). */
export type LostThing = Static<typeof LostThing>;

/** How many stored choices of one kind (`what`: its plugin's message) name a lost thing in the moved subtree. */
export const ChoiceCount = obj({ thing: ThingId, what: MessageSchema, count: int() });

/** Stored choices naming a lost thing (see `ChoiceCount`). */
export type ChoiceCount = Static<typeof ChoiceCount>;

/**
 * A party a move takes the workspace from, as the caller's share list at the parent shows it, but without `owner` (an
 * owner never loses a workspace: their Admin row at Pi holds everywhere), with what it would have there without its own
 * row (`inherited`) and keep were the parent Private (`whenPrivate`).
 */
export const LostParty = obj({
	...shareRowFields(),
	inherited: union([obj({ role: Rung, from: WorkspaceId }), nul()]),
	whenPrivate: union([Role, nul()]),
});

/** A party a move takes away (see `LostParty`). */
export type LostParty = Static<typeof LostParty>;

/** What a move would take from a workspace, read before it (see the file's head). */
export const MoveReport = obj({
	things: arr(LostThing),
	unseenThings: int(),
	parties: arr(LostParty),
	unseenParties: int(),
	groupUses: MovedUses,
	choices: arr(ChoiceCount),
	/** Whether archived places below are left out of `choices` (they are unreadable until restored). */
	archivedLeftOut: bool(),
});

/** A pre-move report (see `MoveReport`). */
export type MoveReport = Static<typeof MoveReport>;

/**
 * What moving `workspace`, right below `parent`, to right below `to` would take from it (target §8, the move dialog's
 * report): for a caller holding Move at `parent`, read at the store's turn under the move's own check (refused exactly
 * as the move would be: the member fails with the refusal), and read again whole, the stored choices included, at each
 * change of the World that can touch it (presence, names, what comes down at either place, the group uses and archived
 * places below), so it is never a mix of two moments (`move-preview.ts`).
 */
export const MovePreview = thingsPlugin.remote("move-preview", {
	version: 1,
	params: { parent: WorkspaceId, workspace: WorkspaceId, to: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { report: MoveReport },
});
