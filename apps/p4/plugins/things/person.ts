// A person as they and the owners see them (target §10): `Person`, one object per person and caller, with their info
// (name now, the owner flag), their groups whole (one row per source that put them in), their own rename, given by
// the tick `rename`, and an owner's removal of them and ending of their sign-ins, given by the tick `manage` (on a
// person who is no owner). Who holds it is `person-object.ts`'s: the person themself (with `rename`) and the owners. What
// anyone else sees of a person is their row in the people lists (`Locate`, `usePeople`). Data only: every host imports
// it, and `/v1` promises `Person`.

import { bool, GroupId, listOf, method, obj, PersonId, Server, type Static, str } from "@earendil-works/p4/v1";
import { ManagedBy, Source } from "./contract.ts";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";

/** A person as they and the owners see them: their id, name now, and whether they are an owner. */
export const PersonInfo = obj({ person: PersonId, name: str(), owner: bool() });

/** A person as they and the owners see them (see `PersonInfo`). */
export type PersonInfo = Static<typeof PersonInfo>;

/**
 * One of a person's groups as one source put them there (two sources: two rows, as `Group.members`), in the one row
 * shape: the group's id and name, who manages it, and the source.
 */
export const PersonGroup = obj({ group: GroupId, name: str(), managedBy: ManagedBy, source: Source });

/** One of a person's groups (see `PersonGroup`). */
export type PersonGroup = Static<typeof PersonGroup>;

/** A person: their info and groups for themselves and the owners; their name changed by themselves. */
export const Person = thingsPlugin.remote("person", {
	version: 1,
	params: { person: PersonId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		info: PersonInfo,
		/** Their groups, whole (a handful to tens), by group then source; followed only while watched. */
		groups: listOf(PersonGroup),
	},
	methods: {
		/** Renames the person: the name as sent, 1 to 200 characters as every name (the page trims it). */
		renamePerson: method(obj({ name: str({ min: 1, max: 200 }) })),
		/**
		 * Removes the person from the Pi in one commit: every role row and group membership naming them, their marks and
		 * the invite links they made go with them, and their sign-ins end; the rows they set for others, the things and
		 * sessions they made and whom they brought in stay.
		 */
		removePerson: method(),
		/** Ends every sign-in of the person (their links close); they stay a person and may sign in again by a link. */
		endSignIns: method(),
	},
	ticks: {
		rename: { label: messages.message("tickRename"), gives: ["renamePerson"] },
		manage: { label: messages.message("tickManagePerson"), gives: ["removePerson", "endSignIns"] },
	},
});
