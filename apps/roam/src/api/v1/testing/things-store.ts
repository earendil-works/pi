// A test's things layer (`thingsStore`): the things layer's data on a test's host, written and read as server code.
// A curated handle over the things layer's own store (no API: its members change with Pi Roam's versions), so a
// plugin's test never holds the store itself. Server code is trusted: no write checks a caller.

import type { Context } from "@earendil-works/chord/context";
import type {
	GroupId,
	Host,
	KindName,
	Party,
	PersonId,
	PiRoamPrincipal,
	Reference,
	Source,
	Static,
	ThingId,
	ThingOrWorkspaceId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	type ElevationRow as ElevationRowSchema,
	type GroupMemberNamed as GroupMemberNamedSchema,
	type GroupMemberRow as GroupMemberRowSchema,
	type GroupRow as GroupRowSchema,
	type PersonRow as PersonRowSchema,
	type PlaceRow as PlaceRowSchema,
	type RoleRow as RoleRowSchema,
	type SwitchRow as SwitchRowSchema,
	type ThingRow as ThingRowSchema,
	ThingsStore,
	type WorkspaceRow as WorkspaceRowSchema,
} from "../../../things/contract.server.ts";
import { partyKey, sourceKey } from "../../../things/contract.ts";

/** A thing as the things layer stores it: its id, kind, name, own default view (`""`: none), maker and make time. */
export type ThingRow = Static<typeof ThingRowSchema>;

/**
 * A workspace as the things layer stores it: its id, workspace kind, name, what it opens with, the workspace above,
 * whether it is Private, whether things from above show by default, its path from Pi, and `archivedAt` (0 while live).
 */
export type WorkspaceRow = Static<typeof WorkspaceRowSchema>;

/** A thing's place: the workspace it lives in, its kind and its name. */
export type PlaceRow = Static<typeof PlaceRowSchema>;

/** A role row: a party's role at a workspace or on a thing, its plugin roles, what wrote it and who set it. */
export type RoleRow = Static<typeof RoleRowSchema>;

/** An elevation: a party's Admin at a workspace on top of its role there, who gave it, when and until when. */
export type ElevationRow = Static<typeof ElevationRowSchema>;

/** A thing from above, shown or hidden by hand in a workspace. */
export type SwitchRow = Static<typeof SwitchRowSchema>;

/** A person: their id, name, whether they have the owner flag, and who made them. */
export type PersonRow = Static<typeof PersonRowSchema>;

/** A group: its id, name, and who changes its members. */
export type GroupRow = Static<typeof GroupRowSchema>;

/** A person in a group, as one source put them there. */
export type GroupMemberRow = Static<typeof GroupMemberRowSchema>;

/** A member of a group with their name, as one source put them there, and whether a person may take them out. */
export type GroupMemberNamed = Static<typeof GroupMemberNamedSchema>;

/** The things layer's store as server code holds it (internal: `TestThings` is what a test gets). */
type Store = Reference<typeof ThingsStore>;

/** A store call's arguments as server code passes them: no `caller` to check. */
type Args<M extends keyof Store> = Store[M] extends (args: infer A, context: Context) => unknown
	? Omit<A, "caller">
	: never;

/** A store call's answer. */
type Answer<M extends keyof Store> = Store[M] extends (...args: never[]) => Promise<infer R> ? R : never;

/** A store call (a write, or a read such as `moveReport`) as `TestThings` offers it. */
type StoreCall<M extends keyof Store> = (args: Args<M>, context: Context) => Promise<Answer<M>>;

/** The things layer's data on a test's host, written and read as server code (`thingsStore`). */
export type TestThings = {
	/** Pi's id: the root workspace. */
	readonly pi: WorkspaceId;
	/** Makes a thing of `kind` in `workspace` with `input`, by `by` (its maker's row: `by`'s Admin); answers its id. */
	readonly make: StoreCall<"make">;
	/** Makes a workspace of `kind` right below `workspace`, its kind's `making` run; answers its id. */
	readonly makeWorkspace: StoreCall<"makeWorkspace">;
	/** Removes (deletes) thing `thing` living in `workspace`: its kind's `deleted` runs; a fixed one is refused. */
	readonly remove: StoreCall<"remove">;
	/** Removes workspace `workspace` and everything below it. */
	readonly removeWorkspace: StoreCall<"removeWorkspace">;
	/** Archives (`archived: true`) or restores workspace `workspace` right below `parent`; answers whether it is. */
	readonly setArchived: StoreCall<"setArchived">;
	/** Moves thing `thing` from workspace `from`, where it lives, into `workspace`. */
	readonly move: StoreCall<"move">;
	/** Moves workspace `workspace` from right below `parent` to right below `to`, with everything below it. */
	readonly moveWorkspace: StoreCall<"moveWorkspace">;
	/** What moving `workspace` from right below `parent` to right below `to` would take from it; nothing written. */
	readonly moveReport: StoreCall<"moveReport">;
	/** Renames thing `thing`. */
	readonly rename: StoreCall<"rename">;
	/** Renames workspace `workspace`. */
	readonly renameWorkspace: StoreCall<"renameWorkspace">;
	/**
	 * Sets `party`'s role at `workspace`, or on `thing` there (a rung or `none`), written by `source` and set by `by`;
	 * replaces the row there.
	 */
	readonly setRole: StoreCall<"setRole">;
	/** Removes `party`'s role row at `workspace`, or on `thing` there. */
	readonly unsetRole: StoreCall<"unsetRole">;
	/**
	 * Elevates `party` to Admin at `workspace` (target §11, "Elevations") until `until` (`NO_TIME`: until taken back),
	 * given by `by`; replaces the party's one there.
	 */
	readonly elevate: StoreCall<"elevate">;
	/** Takes back `party`'s elevation at `workspace` (its role row there stays). */
	readonly takeBack: StoreCall<"takeBack">;
	/** Shows or hides `item` from above in `workspace` (`shown` left out: the default decides). */
	readonly setSwitch: StoreCall<"setSwitch">;
	/** Sets whether things from above show in `workspace` by default. */
	readonly setDefaults: StoreCall<"setDefaults">;
	/** Makes `workspace` Private or not. */
	readonly setPrivate: StoreCall<"setPrivate">;
	/** Sets what `workspace` opens with: a view, an app, or `null`. */
	readonly setOpensWith: StoreCall<"setOpensWith">;
	/** Sets the install's default app. */
	readonly setDefaultApp: StoreCall<"setDefaultApp">;
	/** Makes a person named `name`, made by `madeBy` (that source's cleanup takes them); answers their id. */
	readonly createPerson: StoreCall<"createPerson">;
	/** Renames person `person`. */
	readonly renamePerson: StoreCall<"renamePerson">;
	/** Gives person `person` the owner flag with their Admin row at Pi, or takes both (`AllPeople.setOwner`'s write). */
	readonly setOwner: StoreCall<"setOwner">;
	/** Makes a group named `name` managed by `managedBy`; answers its id. */
	readonly makeGroup: StoreCall<"makeGroup">;
	/** Makes a group workspace `workspace` manages (no role row: give it one with `setRole`); answers its id. */
	readonly makeWorkspaceGroup: StoreCall<"makeWorkspaceGroup">;
	/** Renames group `group` to `name`. */
	readonly renameGroup: StoreCall<"renameGroup">;
	/** Puts `person` into `group` as `source` did. */
	readonly addToGroup: StoreCall<"addToGroup">;
	/** Takes `source`'s row of `person` in `group` away. */
	readonly removeFromGroup: StoreCall<"removeFromGroup">;
	/**
	 * The cleanup when an automated source goes: what `source` wrote (role rows, group members, invite links), the
	 * groups it manages, and the persons it made of whom nothing else is left.
	 */
	readonly deleteEverythingFrom: StoreCall<"deleteEverythingFrom">;
	/**
	 * Writes an invite link to `workspace` (or `target` there) giving `role`, made by `by`; answers the link
	 * (`<invite>.<secret>`) and its id.
	 */
	readonly createInvite: StoreCall<"createInvite">;
	/** Redeems invite link `link` for signed-in `person`, or for a newcomer named `name`. */
	readonly redeemInvite: StoreCall<"redeemInvite">;
	/** Sets row `row`'s facts (when it was last active, what it asks of its viewers, its summary), its kind `kind`'s. */
	readonly setFacts: StoreCall<"setFacts">;
	/** Sets person `person`'s mark `mark` on row `row` in `workspace` to `value` (its fallback deletes it). */
	readonly setMark: StoreCall<"setMark">;
	/**
	 * The committed makes whose `made` has not succeeded yet: per thing, how often its hooks failed and the last error.
	 */
	readonly madePending: Store["madePending"];
	/** Thing `thing`'s row; `undefined` once it is gone. */
	thing(thing: ThingId, context: Context): Promise<ThingRow | undefined>;
	/** The things of `kind` that `by` made, in id order. */
	madeBy(by: Source, kind: KindName, context: Context): Promise<readonly ThingRow[]>;
	/** Workspace `workspace`'s row, live or archived; `undefined` once it is gone. */
	workspace(workspace: WorkspaceId, context: Context): Promise<WorkspaceRow | undefined>;
	/** The workspaces right below `parent`, in id order. */
	children(parent: WorkspaceId, context: Context): Promise<readonly WorkspaceRow[]>;
	/** Thing `thing`'s place: the workspace it lives in; `undefined` once it is gone. */
	placeOf(thing: ThingId, context: Context): Promise<PlaceRow | undefined>;
	/** The things living in `workspace`, in id order. */
	placesIn(workspace: WorkspaceId, context: Context): Promise<readonly PlaceRow[]>;
	/** The role rows at `at` (a workspace, or a thing). */
	rolesAt(at: ThingOrWorkspaceId, context: Context): Promise<readonly RoleRow[]>;
	/** `party`'s role rows, wherever they are. */
	rolesOf(party: Party, context: Context): Promise<readonly RoleRow[]>;
	/** The elevations at `at`, live and archived. */
	elevationsAt(at: WorkspaceId, context: Context): Promise<readonly ElevationRow[]>;
	/** `party`'s elevations, wherever they are, live and archived. */
	elevationsOf(party: Party, context: Context): Promise<readonly ElevationRow[]>;
	/** The switches set by hand in `workspace`: each item from above shown or hidden there. */
	switchesIn(workspace: WorkspaceId, context: Context): Promise<readonly SwitchRow[]>;
	/** Person `person`'s row; `undefined` once they are gone. */
	person(person: PersonId, context: Context): Promise<PersonRow | undefined>;
	/** Every person, in id order. */
	persons(context: Context): Promise<readonly PersonRow[]>;
	/** Group `group`'s row; `undefined` once it is gone. */
	group(group: GroupId, context: Context): Promise<GroupRow | undefined>;
	/** The groups `person` is in, one row per source that put them there. */
	groupsOf(person: PersonId, context: Context): Promise<readonly GroupMemberRow[]>;
	/** Group `group`'s members with their names, one row per source that put them there. */
	membersOf(group: GroupId, context: Context): Promise<readonly GroupMemberNamed[]>;
};

/**
 * Each host's facade: one binding of the things store per host for its life (a test asks often; a binding per ask
 * would pile up until the host closes). A failed start is forgotten, so the next ask tries again.
 */
const facades = new WeakMap<Host<PiRoamPrincipal>, Promise<TestThings>>();

/** The things layer's data on `host` (a test server's, a kind server's), written and read as server code. */
export function thingsStore(host: Host<PiRoamPrincipal>, context: Context): Promise<TestThings> {
	let facade = facades.get(host);
	if (facade === undefined) {
		const opening = openFacade(host, context);
		facade = opening;
		facades.set(host, opening);
		opening.catch(() => {
			if (facades.get(host) === opening) facades.delete(host);
		});
	}
	return facade;
}

/** `host`'s things store bound once, Pi read: its facade; the binding released when Pi can't be read. */
async function openFacade(host: Host<PiRoamPrincipal>, context: Context): Promise<TestThings> {
	const store = await host.get(ThingsStore, {}, context);
	try {
		return testThings(store, await store.pi({}, context));
	} catch (error) {
		store.release();
		throw error;
	}
}

/** `TestThings` over `store`, Pi being `pi`. */
function testThings(store: Store, pi: WorkspaceId): TestThings {
	return {
		pi,
		make: (args, ctx) => store.make(args, ctx),
		makeWorkspace: (args, ctx) => store.makeWorkspace(args, ctx),
		remove: (args, ctx) => store.remove(args, ctx),
		removeWorkspace: (args, ctx) => store.removeWorkspace(args, ctx),
		setArchived: (args, ctx) => store.setArchived(args, ctx),
		move: (args, ctx) => store.move(args, ctx),
		moveWorkspace: (args, ctx) => store.moveWorkspace(args, ctx),
		moveReport: (args, ctx) => store.moveReport(args, ctx),
		rename: (args, ctx) => store.rename(args, ctx),
		renameWorkspace: (args, ctx) => store.renameWorkspace(args, ctx),
		setRole: (args, ctx) => store.setRole(args, ctx),
		unsetRole: (args, ctx) => store.unsetRole(args, ctx),
		elevate: (args, ctx) => store.elevate(args, ctx),
		takeBack: (args, ctx) => store.takeBack(args, ctx),
		setSwitch: (args, ctx) => store.setSwitch(args, ctx),
		setDefaults: (args, ctx) => store.setDefaults(args, ctx),
		setPrivate: (args, ctx) => store.setPrivate(args, ctx),
		setOpensWith: (args, ctx) => store.setOpensWith(args, ctx),
		setDefaultApp: (args, ctx) => store.setDefaultApp(args, ctx),
		createPerson: (args, ctx) => store.createPerson(args, ctx),
		renamePerson: (args, ctx) => store.renamePerson(args, ctx),
		setOwner: (args, ctx) => store.setOwner(args, ctx),
		makeGroup: (args, ctx) => store.makeGroup(args, ctx),
		makeWorkspaceGroup: (args, ctx) => store.makeWorkspaceGroup(args, ctx),
		renameGroup: (args, ctx) => store.renameGroup(args, ctx),
		addToGroup: (args, ctx) => store.addToGroup(args, ctx),
		removeFromGroup: (args, ctx) => store.removeFromGroup(args, ctx),
		deleteEverythingFrom: (args, ctx) => store.deleteEverythingFrom(args, ctx),
		createInvite: (args, ctx) => store.createInvite(args, ctx),
		redeemInvite: (args, ctx) => store.redeemInvite(args, ctx),
		setFacts: (args, ctx) => store.setFacts(args, ctx),
		setMark: (args, ctx) => store.setMark(args, ctx),
		madePending: store.madePending,
		thing: async (thing, ctx) => (await store.things.one.page({ thing }, 1, ctx)).items[0],
		madeBy: (by, kind, ctx) =>
			every((after) => store.things.ofMaker.page({ sourceKey: sourceKey(by), kind }, PAGE, ctx, { after })),
		workspace: async (workspace, ctx) => (await store.workspaces.one.page({ workspace }, 1, ctx)).items[0],
		children: (parent, ctx) => every((after) => store.workspaces.children.page({ parent }, PAGE, ctx, { after })),
		placeOf: async (thing, ctx) => (await store.places.one.page({ thing }, 1, ctx)).items[0],
		placesIn: (workspace, ctx) => every((after) => store.places.here.page({ workspace }, PAGE, ctx, { after })),
		rolesAt: (at, ctx) => every((after) => store.roles.at.page({ at }, PAGE, ctx, { after })),
		rolesOf: (party, ctx) =>
			every((after) => store.roles.ofParty.page({ partyKey: partyKey(party) }, PAGE, ctx, { after })),
		elevationsAt: (at, ctx) => every((after) => store.elevations.at.page({ at }, PAGE, ctx, { after })),
		elevationsOf: (party, ctx) =>
			every((after) => store.elevations.ofParty.page({ partyKey: partyKey(party) }, PAGE, ctx, { after })),
		switchesIn: (workspace, ctx) => every((after) => store.switches.here.page({ workspace }, PAGE, ctx, { after })),
		person: async (person, ctx) => (await store.persons.one.page({ person }, 1, ctx)).items[0],
		persons: (ctx) => every((after) => store.persons.all.page({}, PAGE, ctx, { after })),
		group: async (group, ctx) => (await store.groups.one.page({ group }, 1, ctx)).items[0],
		groupsOf: (person, ctx) => every((after) => store.groupMembers.ofPerson.page({ person }, PAGE, ctx, { after })),
		membersOf: (group, ctx) =>
			every((after) => store.groupMembersNamed.ofGroup.page({ group }, PAGE, ctx, { after })),
	};
}

/** How many rows a list read asks for at a time (it reads every page). */
const PAGE = 100;

/** Every item of a paged read, page after page. */
async function every<T>(
	page: (after: string | undefined) => Promise<{ readonly items: readonly T[]; readonly next?: string }>,
): Promise<readonly T[]> {
	const all: T[] = [];
	let after: string | undefined;
	do {
		const { items, next } = await page(after);
		all.push(...items);
		after = next;
	} while (after !== undefined);
	return all;
}
