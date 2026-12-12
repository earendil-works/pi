// A person as they and the owners see them (target §10): `Person`, one object per person and caller, with their info
// (name now, the owner flag), their groups whole (one row per source that put them in), and their own rename, given by
// the tick `rename`. Who holds it is `person-object.ts`'s: the person themself (with `rename`) and the owners. What
// anyone else sees of a person is their row in the people lists (`Locate`, `usePeople`). Data only: every host imports
// it, and `/v1` promises `Person`.

import {
	bool,
	GroupId,
	listOf,
	method,
	obj,
	PersonId,
	Server,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { ManagedBy, Source } from "./contract.ts";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";

/** A person as they and the owners see them: their id, name now, and whether they are an owner. */
export const PersonInfo = obj({ person: PersonId, name: str(), owner: bool() });

/** A person as they and the owners see them (see `PersonInfo`). */
export type PersonInfo = Static<typeof PersonInfo>;

/**
 * One of a person's groups as one source put them there (two sources: two rows, as `Group.members`), in the one row
 * shape: the group's id and name, who manages it, its home (where its page opens for its members: its managing
 * workspace, else Pi's id, which a member present nowhere couldn't read otherwise), and the source.
 */
export const PersonGroup = obj({
	group: GroupId,
	name: str(),
	managedBy: ManagedBy,
	home: WorkspaceId,
	source: Source,
});

/** One of a person's groups (see `PersonGroup`). */
export type PersonGroup = Static<typeof PersonGroup>;

/** A person: their info and groups for themselves and the owners; their name changed by themselves. */
export const Person = thingsPlugin.remote("person", {
	// 2: a group row's `home`.
	version: 2,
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
	},
	ticks: { rename: { label: messages.message("tickRename"), gives: ["renamePerson"] } },
});
