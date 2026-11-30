// A group as people see it (target §10): `Group`, one object per group and caller, with its info (`name`, who manages
// it), its members a page at a time (one row per source that put a person in), and the two calls of its manager,
// `addMember` and `removeMember`, given by its one tick `change`. Who sees a group and who passes the manager check is
// `group-object.ts`'s. Data only: every host imports it, and `/v1` promises `Group`.

import { listOf, method, obj, remote, Server, type Static, str } from "@earendil-works/p4/v1";
import { ManagedBy, Source } from "./contract.ts";
import { messages } from "./messages.ts";

/** A group as those who may see it see it: its name and who changes its members. */
export const GroupInfo = obj({ group: str(), name: str(), managedBy: ManagedBy });

/** A group as those who may see it see it (see `GroupInfo`). */
export type GroupInfo = Static<typeof GroupInfo>;

/** A member of a group: the person, their name now, and the source that put them in (a second source: a second row). */
export const GroupMember = obj({ person: str(), name: str(), source: Source });

/** A member of a group (see `GroupMember`). */
export type GroupMember = Static<typeof GroupMember>;

/** A group: its info and members for whoever may see it; members changed by whoever passes its manager check. */
export const Group = remote("things.group", {
	version: 1,
	params: { group: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		info: GroupInfo,
		/** The members, by person then source, a page at a time; followed only while watched. */
		members: listOf(GroupMember),
	},
	methods: {
		/** Loads the next page of members. */
		more: method(),
		/** Puts `person` into the group (the caller as its source); refused unless the picker offers them the caller. */
		addMember: method(obj({ person: str() })),
		/** Takes `person` out of the group: every row of theirs but a provider's and a share's (theirs to rewrite). */
		removeMember: method(obj({ person: str() })),
	},
	ticks: { change: { label: messages.message("tickChange"), gives: ["addMember", "removeMember"] } },
});
