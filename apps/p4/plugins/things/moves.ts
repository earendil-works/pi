// What moving a workspace answers and what its pre-move report says (target §8, "Moving a workspace"): the shapes the
// server and the page share. The report is read before a person confirms a move, under the move's own check, so it
// says nothing the move wouldn't: the things its sessions' agents stop getting from above (named where the caller is
// let in on them, else counted), the people who lose it (named where the caller sees people, else counted), the
// group uses the move removes, and the stored choices naming a lost thing in its live sessions (archived ones left out
// and said so).

import { arr, bool, int, KindName, MessageSchema, obj, type Static, str, ThingId } from "@earendil-works/p4/v1";
import { partyRowFields } from "./lists.ts";

/** How many uses of groups managed by a workspace it leaves a move removed: put-ins, tick rows, invites. */
export const MovedUses = obj({ members: int(), ticks: int(), invites: int() });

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
 * A party a move takes the workspace from, as the caller's people list at the parent shows it, but without `owner`: an
 * owner never loses a workspace (present wherever one exists), and the report keeps the row it had before owners were
 * listed (its wire is `Workspace`'s and the store's).
 */
export const LostParty = obj(partyRowFields());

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
	/** Whether archived sessions below are left out of `choices` (they are unreadable until restored). */
	archivedLeftOut: bool(),
});

/** A pre-move report (see `MoveReport`). */
export type MoveReport = Static<typeof MoveReport>;
