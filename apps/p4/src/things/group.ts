// A group as people see it (target §10): `Group`, one object per group and caller, with its info (`name`, who manages
// it), its members whole (one row per source that put a person in), and the calls of its manager, `addMember`,
// `removeMember` and `renameGroup`, given by its one tick `change`. Its removal is `Workspace.removeGroup`'s: a removal
// ends every hold of the group, so a call over one could not answer. Who sees a group and who passes the manager check
// is `group-object.ts`'s. Data only: every host imports it, and `/v1` promises `Group`.

import { bool, GroupId, listOf, method, obj, PersonId, Server, type Static, str } from "@earendil-works/p4/v1";
import { ManagedBy, Source } from "./contract.ts";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";

/** A group as those who may see it see it: its name now and who manages it (the manager never changes). */
export const GroupInfo = obj({ group: GroupId, name: str(), managedBy: ManagedBy });

/**
 * A member of a group, in the one row shape: the person's id, their name now, the source that put them in (a second
 * source: a second row), and whether `removeMember` takes this row (`removable`: every source's but a provider's and a
 * thing's, theirs to rewrite; the store's rule, answered so a page asks nothing of it).
 */
export const GroupMember = obj({ person: PersonId, name: str(), source: Source, removable: bool() });

/** A member of a group (see `GroupMember`). */
export type GroupMember = Static<typeof GroupMember>;

/**
 * A group: its info and members for whoever may see it; its members and name changed by whoever passes its manager
 * check, asked again at each change's write.
 */
export const Group = thingsPlugin.remote("group", {
	// 2: a member row says whether `removeMember` takes it (`removable`). 3: `renameGroup`; `info` is the row read
	// live. 4: the admission carries the info its first allow read again, where the object's info starts.
	version: 4,
	params: { group: GroupId },
	hostAddress: () => Server(),
	// The info the first allow read (the group's row): the object's info starts there and follows the row.
	admission: obj({ info: GroupInfo }),
	state: {
		info: GroupInfo,
		/** The members, whole (at most an organization), by person then source; followed only while watched. */
		members: listOf(GroupMember),
	},
	methods: {
		/** Puts `person` into the group (the caller as its source); refused unless the picker offers them the caller. */
		addMember: method(obj({ person: PersonId })),
		/** Takes `person` out of the group: every row of theirs but a provider's and a share's (theirs to rewrite). */
		removeMember: method(obj({ person: PersonId })),
		/** Renames the group: the name as sent, 1 to 200 characters as every name (the page trims it). */
		renameGroup: method(obj({ name: str({ min: 1, max: 200 }) })),
	},
	ticks: {
		change: {
			label: messages.message("tickChange"),
			gives: ["addMember", "removeMember", "renameGroup"],
		},
	},
});
