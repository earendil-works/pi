// The things layer's computed lists on the server (target §14): each list object of `lists.ts`, admitted for a caller
// present in its workspace, a person or a session's agents alike (the pickers and the invite links: holding Share
// there; the archive list: present or inert there). A whole list (things, the management listing, Share's list, the
// invite links, the people and groups picker) is one object per question and caller: its rows a Chord list read whole
// (`self.list` without a page size) over the ordered member of a source object per list, workspace, caller and filter,
// which follows the World through the handle the store contributes (`AccessHandles`, as `Gives` does): the World
// computes the rows and tells their splices in the commit that changed them (`world-rows.ts`, `list-rows.ts`), so a
// list comes whole and then as row diffs. The paged ones keep a window: the agents picker over the World's view of the
// agents offered for the query `search` set last (`picker.ts`), the archive list read from the store
// (`archived-lists.ts`), a page at a time. And `Locate`, a keyed answer followed the same way (one source object per
// target and caller), whose admission is its answer: denied wherever no list would show the target; `ThingPlace` the
// same, where one thing lives for a caller let in on it there; `ArchivedPlace` where one archived workspace would come
// back, read from the store as the archive list is, for a caller an archive list would show it to. The owners' All people also carries their acts on a
// person (the store's writes, which check the caller and the person again at their turn).

import {
	type Admission,
	type AdmitSelf,
	AllPeople,
	ArchivedRow,
	allow,
	arr,
	bool,
	CallerKey,
	type Context,
	constant,
	deny,
	type FacetHost,
	type FollowAttachment,
	type FollowObserver,
	GroupId,
	type JsonValue,
	KindName,
	Locate,
	LocateAnswer,
	ManagedThingsList,
	method,
	nul,
	type OrderedRows,
	obj,
	oneOf,
	PartyKey,
	PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type RolePlaceRow,
	RolePlaces,
	type Self,
	sessionOf,
	str,
	ThingId,
	ThingsList,
	union,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey } from "@earendil-works/pi-roam/v1/server";
import { DENIED } from "./admission.ts";
import type { ArchivedSource } from "./archived-lists.ts";
import { ArchivedPlace } from "./archived-place.ts";
import { callerOfKey, callerOfPrincipal } from "./callers.ts";
import {
	type AccessHandle,
	AccessHandles,
	attachToWorld,
	Gives,
	heldIdOf,
	OnPath,
	ThingsStore,
} from "./contract.server.ts";
import { NO_WORKSPACE } from "./contract.ts";
import type { ComputedSource } from "./list-rows.ts";
import {
	AgentElevationOrder,
	type AgentPickRow,
	AgentPickRowOrder,
	AgentsPicker,
	AgentsThingOrder,
	AllGroups,
	AllInviteLinks,
	ArchivedList,
	ArchivedRowOrder,
	InheritedRole,
	InviteAgents,
	InviteLink,
	InviteLinks,
	LinkPersonOrder,
	LinkRowOrder,
	ManagedRowOrder,
	PartyInherited,
	PersonRoleRowOrder,
	PersonRoles,
	PickerList,
	PickerRowOrder,
	PiGroupRowOrder,
	PiLinkRowOrder,
	PiPersonRowOrder,
	PrivateLeavingOrder,
	PrivatePreview,
	Query,
	RolePlaceRowOrder,
	SessionElevations,
	ShareList,
	ShareRowOrder,
	ThingRowOrder,
} from "./lists.ts";
import { messages } from "./messages.ts";
import { admitOwner } from "./owner-access.ts";
import type { InviteId } from "./people.ts";
import { thingsPlugin } from "./plugin.ts";
import type { PathAsker } from "./presence-paths.ts";
import { Rung } from "./rungs.ts";
import { idsOfText, TARGET_NAMES_CHUNK, TargetNames, TargetThingOrder, TargetWorkspaceOrder } from "./target-names.ts";
import { PlacedAnswer, PlaceNeeds, ThingPlace } from "./thing-place.ts";

/** How many rows a paged list's first page and each `more` take (target §14: a page of 50). */
export const PAGE = 50;

/** Where things come from, as a list's param says it (`""`: both). */
const From = oneOf("", "here", "above");

/** The things a caller sees in a workspace (`ThingsList`), nearest last, one source per caller and filter. */
const ThingRows = thingsPlugin.local("thing-rows", {
	// 3: a row's `kept`. 4: a row's `blocked`. 5: a row's `places`.
	version: 5,
	params: { workspace: WorkspaceId, callerKey: CallerKey, kind: KindName, from: From },
	members: { rows: ThingRowOrder },
});

/** The parties with a role at a workspace, or on a thing there (`""`: none), as one caller sees them (`ShareList`). */
const ShareRows = thingsPlugin.local("share-rows", {
	// 2: rows without `inherited` and `whenPrivate`, with `extrasHere`. 3: a row's `elevation` (`ShareList` 3).
	version: 3,
	params: { workspace: WorkspaceId, callerKey: CallerKey, thing: ThingId },
	members: { rows: ShareRowOrder },
});

/** A workspace's open invite links, for one caller holding Share there (`InviteLinks`). */
const LinkRows = thingsPlugin.local("link-rows", {
	// 2: rows without their people.
	version: 2,
	params: { workspace: WorkspaceId, callerKey: CallerKey },
	members: { rows: LinkRowOrder },
});

/** The persons and groups a picker offers one caller in a workspace (`PickerList`), "people" or "inviteGroup". */
const PickerRows = thingsPlugin.local("picker-rows", {
	version: 4,
	params: { workspace: WorkspaceId, callerKey: CallerKey, purpose: oneOf("people", "inviteGroup") },
	members: { rows: PickerRowOrder },
});

/**
 * The sessions' agents one caller is offered in a workspace, for one screen (`AgentsPicker`): the World's view of them
 * for the query `search` set last (the input of its rows: a new query starts its windows again).
 */
const AgentRows = thingsPlugin.local("agent-rows", {
	version: 2,
	params: { workspace: WorkspaceId, callerKey: CallerKey, screen: str(), parent: WorkspaceId },
	members: { rows: AgentPickRowOrder, search: method(obj({ query: Query })) },
});

/** The management listing of a workspace for one caller and filter (`ManagedThingsList`). */
const ManagedRows = thingsPlugin.local("managed-rows", {
	// 3: a row's `kept`. 4: a row's `blocked`. 5: a row's `places`.
	version: 5,
	params: { workspace: WorkspaceId, callerKey: CallerKey, kind: KindName, from: From },
	members: { rows: ManagedRowOrder },
});

/** The archive list of a workspace for one caller (`ArchivedList`), read from the store. */
const ArchivedRows = thingsPlugin.local("archived-rows", {
	version: 2,
	params: { workspace: WorkspaceId, callerKey: CallerKey },
	members: { rows: ArchivedRowOrder },
});

/** Every open invite link in the Pi, for one owner (`AllInviteLinks`). */
const PiLinkRows = thingsPlugin.local("pi-link-rows", {
	// 2: rows without their people.
	version: 2,
	params: { callerKey: CallerKey },
	members: { rows: PiLinkRowOrder },
});

/** Every group in the Pi, for one owner (`AllGroups`). */
const PiGroupRows = thingsPlugin.local("pi-group-rows", {
	version: 1,
	params: { callerKey: CallerKey },
	members: { rows: PiGroupRowOrder },
});

/** Every person in the Pi, for one owner (`AllPeople`). */
const PiPersonRows = thingsPlugin.local("pi-person-rows", {
	// 2: a row's `machineOwner`. 3: its roles summed up, its groups gone.
	// 4: a roster-created person's provider and whether they have direct grants.
	version: 4,
	params: { callerKey: CallerKey },
	members: { rows: PiPersonRowOrder },
});

/** The workspaces at or below one where one caller has a role, of a kind or holding workspaces (`RolePlaces`). */
const RolePlaceRows = thingsPlugin.local("role-place-rows", {
	// 4: `activity`.
	version: 4,
	params: {
		under: WorkspaceId,
		callerKey: CallerKey,
		kind: str(),
		containers: bool(),
		makes: str(),
		activity: bool(),
	},
	members: { rows: RolePlaceRowOrder },
});

/** The workspaces and things of one `TargetNames` chunk one caller may hold, by id (`TargetNames`). */
const TargetNameRows = thingsPlugin.local("target-name-rows", {
	// 2: `at`.
	version: 2,
	params: { callerKey: CallerKey, workspaces: str(), things: str(), at: WorkspaceId },
	members: { workspaces: TargetWorkspaceOrder, things: TargetThingOrder },
});

/** The people of one open invite link, for one caller holding Share where it was made (`InviteLink`). */
const LinkPeopleRows = thingsPlugin.local("link-people-rows", {
	version: 1,
	params: { workspace: WorkspaceId, callerKey: CallerKey, invite: str<InviteId>() },
	members: { rows: LinkPersonOrder },
});

/** One person's role rows, for one owner (`PersonRoles`). */
const PersonRoleRows = thingsPlugin.local("person-role-rows", {
	version: 1,
	params: { callerKey: CallerKey, person: PersonId },
	members: { rows: PersonRoleRowOrder },
});

/** The things a place's own agents work on, of one interface, for one caller holding Share there (`InviteAgents`). */
const InviteAgentsRows = thingsPlugin.local("invite-agents-rows", {
	version: 1,
	params: { workspace: WorkspaceId, callerKey: CallerKey, agentsOn: KindName },
	members: { rows: AgentsThingOrder },
});

/** The parties Private would stop coming in, for one caller holding Share there (`PrivatePreview`). */
const PrivateLeavingRows = thingsPlugin.local("private-leaving-rows", {
	version: 1,
	params: { workspace: WorkspaceId, callerKey: CallerKey },
	members: { rows: PrivateLeavingOrder },
});

/** The elevations a session's agents hold, for one caller present in the session (`SessionElevations`). */
const SessionElevationRows = thingsPlugin.local("session-elevation-rows", {
	version: 1,
	params: { workspace: WorkspaceId, callerKey: CallerKey },
	members: { rows: AgentElevationOrder },
});

/** What one party would have without its own row on one target, for one caller holding Share there (`PartyInherited`). */
const InheritedValue = thingsPlugin.local("inherited-value", {
	version: 1,
	params: { workspace: WorkspaceId, thing: ThingId, party: PartyKey, callerKey: CallerKey },
	members: { inherited: InheritedRole },
});

/** Serves the computed lists' sources and list objects, and `Locate`, on `host`. */
export function serveLists(host: FacetHost<PiRoamPrincipal>): void {
	serveLocate(host);
	servePlace(host);
	servePlaceNeeds(host);
	serveArchivedPlace(host);
	serveTargetNames(host);
	serveArchived(host);
	serveRolePlaces(host);
	servePreviews(host);
	host.serve(ThingRows, ({ workspace, callerKey: caller, kind, from }, self) => ({
		rows: rowsOf(self, { list: "things", workspace, asker: callerOfKey(caller), kind, from }),
	}));
	host.serve(ManagedRows, ({ workspace, callerKey: caller, kind, from }, self) => ({
		rows: rowsOf(self, { list: "managed", workspace, asker: callerOfKey(caller), kind, from }),
	}));
	host.serve(ShareRows, ({ workspace, callerKey: caller, thing }, self) => ({
		rows: rowsOf(self, { list: "share", workspace, asker: callerOfKey(caller), thing }),
	}));
	host.serve(LinkRows, ({ workspace, callerKey: caller }, self) => ({
		rows: rowsOf(self, { list: "links", workspace, asker: callerOfKey(caller) }),
	}));
	host.serve(PiLinkRows, ({ callerKey: caller }, self) => ({
		rows: rowsOf(self, { list: "allLinks", workspace: PI_WORKSPACE, asker: callerOfKey(caller) }),
	}));
	host.serve(PiGroupRows, ({ callerKey: caller }, self) => ({
		rows: rowsOf(self, { list: "allGroups", workspace: PI_WORKSPACE, asker: callerOfKey(caller) }),
	}));
	host.serve(
		AllInviteLinks,
		(_params, principal, _admitted, self) => ({
			list: self.list("rows", self.get(PiLinkRows, { callerKey: callerKey(principal) }).rows).value,
		}),
		{ admit: admitOwner },
	);
	host.serve(
		AllGroups,
		(_params, principal, _admitted, self) => ({
			list: self.list("rows", self.get(PiGroupRows, { callerKey: callerKey(principal) }).rows).value,
		}),
		{ admit: admitOwner },
	);
	host.serve(PiPersonRows, ({ callerKey: caller }, self) => ({
		rows: rowsOf(self, { list: "allPeople", workspace: PI_WORKSPACE, asker: callerOfKey(caller) }),
	}));
	host.serve(
		AllPeople,
		(_params, principal, _admitted, self) => {
			const store = self.get(ThingsStore, {});
			const caller = callerOfPrincipal(principal);
			return {
				list: self.list("rows", self.get(PiPersonRows, { callerKey: callerKey(principal) }).rows).value,
				removePerson: ({ person }, ctx) => store.removePerson({ person, caller }, ctx),
				revokeDirectAccess: ({ person }, ctx) => store.revokeDirectAccess({ person, caller }, ctx),
				setOwner: ({ person, owner }, ctx) => store.setOwner({ person, owner, caller }, ctx),
			};
		},
		{ admit: admitOwner },
	);
	host.serve(PickerRows, ({ workspace, callerKey: caller, purpose }, self) => ({
		rows: rowsOf(self, { list: "picker", workspace, asker: callerOfKey(caller), purpose }),
	}));
	host.serve(
		ThingsList,
		({ workspace, kind, from }, principal, _admitted, self) => ({
			list: self.list("rows", self.get(ThingRows, { workspace, callerKey: callerKey(principal), kind, from }).rows)
				.value,
		}),
		{ admit: admitPresentAtHeld },
	);
	host.serve(
		ManagedThingsList,
		({ workspace, kind, from }, principal, _admitted, self) => ({
			list: self.list("rows", self.get(ManagedRows, { workspace, callerKey: callerKey(principal), kind, from }).rows)
				.value,
		}),
		{ admit: admitPresent },
	);
	host.serve(
		ShareList,
		({ workspace, thing }, principal, _admitted, self) => ({
			list: self.list("rows", self.get(ShareRows, { workspace, callerKey: callerKey(principal), thing }).rows).value,
		}),
		{ admit: admitPresent },
	);
	host.serve(
		InviteLinks,
		({ workspace }, principal, _admitted, self) => ({
			list: self.list("rows", self.get(LinkRows, { workspace, callerKey: callerKey(principal) }).rows).value,
		}),
		{ admit: admitSharer },
	);
	host.serve(
		PickerList,
		({ workspace, purpose }, principal, _admitted, self) => ({
			list: self.list("rows", self.get(PickerRows, { workspace, callerKey: callerKey(principal), purpose }).rows)
				.value,
		}),
		{ admit: admitSharer },
	);
	host.serve(AgentRows, ({ workspace, callerKey: caller, parent }, self) => {
		const handles = self.registry(AccessHandles);
		// A store object that ended (it failed) ends this source's attachment: the next store's handle attaches again.
		self.retryOn(handles);
		const asker = callerOfKey(caller);
		const typed = self.writable("");
		return {
			rows: self.ordered(typed, (query, observer, ctx) =>
				attachToWorld(
					handles,
					// The agents list's rows are `AgentPickRow`s (`rowsSpecOf`).
					async (handle) =>
						(await handle.rows(
							{ list: "agents", workspace, asker, query, parent: parent === NO_WORKSPACE ? undefined : parent },
							observer,
							ctx,
						)) as FollowAttachment<AgentPickRow[]> | undefined,
					ctx,
				),
			),
			search: async ({ query }) => {
				typed.set(query);
				return null;
			},
		};
	});
	host.serve(
		AgentsPicker,
		({ workspace, screen, parent }, principal, _admitted, self) => {
			const source = self.get(AgentRows, { workspace, callerKey: callerKey(principal), screen, parent });
			const list = self.list("rows", source.rows, { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx), search: (args, ctx) => source.search(args, ctx) };
		},
		{ admit: admitSharer },
	);
}

/**
 * Serves `ArchivedList` over its source object: the archive list read from the store through the World
 * (`World.attachArchived`), for a caller present or inert in its workspace (a person or a session's agents).
 */
function serveArchived(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ArchivedRows, ({ workspace, callerKey: caller }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		// The admission lets in persons and agents only.
		const source = { kind: "below", workspace, caller: callerOfKey(caller) as ArchivedSource["caller"] } as const;
		return {
			rows: self.ordered<ArchivedRow>((observer, ctx) =>
				attachToWorld(
					handles,
					// Told arrays are never changed (each read makes a new one).
					async (handle) =>
						(await handle.archived(source, observer, ctx)) as FollowAttachment<ArchivedRow[]> | undefined,
					ctx,
				),
			),
		};
	});
	host.serve(
		ArchivedList,
		({ workspace }, principal, _admitted, self) => {
			const source = self.get(ArchivedRows, { workspace, callerKey: callerKey(principal) });
			const list = self.list("rows", source.rows, { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{
			admit: (params, principal, self) =>
				principal.kind === "server" ? constant(NOT_A_PARTY) : admitStanding(params, principal, self),
		},
	);
}

/**
 * Serves `RolePlaces` over its source object: the World's view of the workspaces at or below its `under` where the
 * caller has a role (`World.attachRolePlaces`, `role-places.ts`), read whole, for a caller present or inert at `under`
 * (a person or a session's agents).
 */
function serveRolePlaces(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(RolePlaceRows, ({ under, callerKey: caller, kind, containers, makes, activity }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		// The admission lets in persons and agents only.
		const source = {
			under,
			asker: callerOfKey(caller) as PathAsker,
			// The kind's name the caller sent: compared with each place's kind.
			kind: kind === "" ? undefined : (kind as KindName),
			containers,
			// The kind's name the caller sent: checked against the catalog where the rows are built.
			makes: makes === "" ? undefined : (makes as KindName),
			activity,
		};
		return {
			rows: self.ordered<RolePlaceRow>((observer, ctx) =>
				attachToWorld(
					handles,
					// Told arrays are never changed (each change tells a new one).
					async (handle) =>
						(await handle.rolePlaces(source, observer, ctx)) as FollowAttachment<RolePlaceRow[]> | undefined,
					ctx,
				),
			),
		};
	});
	host.serve(
		RolePlaces,
		({ under, kind, containers, makes, activity }, principal, _admitted, self) => ({
			list: self.list(
				"rows",
				self.get(RolePlaceRows, { under, callerKey: callerKey(principal), kind, containers, makes, activity }).rows,
			).value,
		}),
		{
			admit: ({ under }, principal, self) =>
				principal.kind === "server" ? constant(NOT_A_PARTY) : admitStanding({ workspace: under }, principal, self),
		},
	);
}

/** Where one target sits for one caller (`Locate`): the World's keyed answer, followed. */
const Located = thingsPlugin.local("located", {
	// 3: its answer's `group` placement (`Locate` 3). 4: a people row without `inherited` and `whenPrivate`, with
	// `extrasHere` (`Locate` 4). 5: a thing row's `kept` (`Locate` 5). 6: a thing row's `blocked` (`Locate` 6). 7: a
	// thing row's `places` (`Locate` 7). 8: a people row's `elevation` (`Locate` 8).
	version: 8,
	params: {
		workspace: WorkspaceId,
		thing: ThingId,
		person: PersonId,
		group: GroupId,
		under: WorkspaceId,
		callerKey: CallerKey,
	},
	members: { located: LocateAnswer },
});

/** Serves `Locate` on `host` over its source object `Located`, admitted by its answer (one `denied` for every case). */
function serveLocate(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Located, ({ callerKey: caller, ...target }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		const source = { kind: "locate", ...target, asker: callerOfKey(caller) } as const;
		return {
			located: self.follow<LocateAnswer>(
				// The World answers a `locate` source with `locatedOf`'s value (`attachValue` holds any keyed value).
				(observer, ctx) =>
					attachToWorld(
						handles,
						async (handle) => (await handle.value(source, observer, ctx)) as FollowAttachment<LocateAnswer>,
						ctx,
					),
			) as Watchable<LocateAnswer>,
		};
	});
	host.serve(
		Locate,
		(params, principal, _admitted, self) => ({
			located: self.get(Located, { ...params, callerKey: callerKey(principal) }).located,
		}),
		{
			admit: (params, principal, self) =>
				self.derive([self.get(Located, { ...params, callerKey: callerKey(principal) }).located], ([answer]) =>
					answer.kind === "denied" ? DENIED : PRESENT,
				),
		},
	);
}

/**
 * Serves `TargetNames` on `host` over its source object `TargetNameRows`: each side the World's view of its chunk's
 * ids for the caller (`World.attachTargetNames`, `target-names-view.ts`), read whole; a side asking nothing attaches
 * nothing. For a person or a session's agents; a chunk of more than `TARGET_NAMES_CHUNK` ids is refused.
 */
function serveTargetNames(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(TargetNameRows, ({ callerKey: caller, workspaces, things, at }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		// The admission lets in persons and agents only.
		const asker = callerOfKey(caller) as PathAsker;
		// The ids the caller sent: each read by key, so an id of no workspace or thing has no row.
		const workspaceIds = idsOfText(workspaces) as readonly WorkspaceId[];
		const thingIds = idsOfText(things) as readonly ThingId[];
		/** One side's rows: none attached for no ids, else the World's view through `attach`. */
		const side = <T extends JsonValue>(
			ids: readonly unknown[],
			attach: (
				handle: AccessHandle,
				observer: FollowObserver<unknown>,
				ctx: Context,
			) => Promise<FollowAttachment<readonly T[]> | undefined>,
		): OrderedRows<T> =>
			self.ordered<T>((observer, ctx) =>
				ids.length === 0
					? NO_ROWS
					: attachToWorld(
							handles,
							// Told arrays are never changed (each change tells a new one).
							async (handle) => (await attach(handle, observer, ctx)) as FollowAttachment<T[]> | undefined,
							ctx,
						),
			);
		return {
			workspaces: side(workspaceIds, (handle, observer, ctx) =>
				handle.targetWorkspaces({ asker, ids: workspaceIds }, observer, ctx),
			),
			things: side(thingIds, (handle, observer, ctx) =>
				handle.targetThings({ asker, ids: thingIds, at: at === "" ? undefined : at }, observer, ctx),
			),
		};
	});
	host.serve(
		TargetNames,
		({ workspaces, things, at }, principal, _admitted, self) => {
			const source = self.get(TargetNameRows, { callerKey: callerKey(principal), workspaces, things, at });
			return {
				workspaces: self.list("workspaces", source.workspaces).value,
				things: self.list("things", source.things).value,
			};
		},
		{
			admit: ({ workspaces, things }, principal) => {
				if (principal.kind === "server") return constant(NOT_A_PARTY);
				const chunk = (text: string) => idsOfText(text).length <= TARGET_NAMES_CHUNK;
				return constant(chunk(workspaces) && chunk(things) ? PRESENT : TOO_MANY);
			},
		},
	);
}

/** A side asking no id: no rows, nothing attached. */
const NO_ROWS = Promise.resolve({ value: [], detach: () => {} });

/** A `TargetNames` chunk of more ids than `TARGET_NAMES_CHUNK` (the page's hook never sends one). */
const TOO_MANY: Admission<never> = deny(
	`things: at most ${TARGET_NAMES_CHUNK} ids per chunk`,
	messages.message("targetNamesTooMany"),
);

/** Where one thing lives for one caller (`ThingPlace`): the World's keyed answer, followed. */
const Placed = thingsPlugin.local("placed", {
	version: 1,
	params: { thing: ThingId, callerKey: CallerKey },
	members: { placed: PlacedAnswer },
});

/**
 * Serves `ThingPlace` on `host` over its source object `Placed`, admitted by its answer (one `denied` for every case),
 * its state the answer's workspace.
 */
function servePlace(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Placed, ({ thing, callerKey: caller }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		const source = { kind: "place", thing, asker: callerOfKey(caller) } as const;
		return {
			placed: self.follow<PlacedAnswer>(
				// The World answers a `place` source with `placedOf`'s value.
				(observer, ctx) =>
					attachToWorld(
						handles,
						async (handle) => (await handle.value(source, observer, ctx)) as FollowAttachment<PlacedAnswer>,
						ctx,
					),
			) as Watchable<PlacedAnswer>,
		};
	});
	host.serve(
		ThingPlace,
		({ thing }, principal, _admitted, self) => {
			const { placed } = self.get(Placed, { thing, callerKey: callerKey(principal) });
			// A denied answer names no place: its holders see `NOWHERE` in the frame that denies them, never the id of a
			// place they aren't let in at.
			return {
				workspace: self.derive([placed], ([answer]) => (answer.kind === "ready" ? answer.workspace : NOWHERE)),
			};
		},
		{
			admit: ({ thing }, principal, self) =>
				self.derive([self.get(Placed, { thing, callerKey: callerKey(principal) }).placed], ([answer]) =>
					answer.kind === "denied" ? DENIED : PRESENT,
				),
		},
	);
}

/** What placing a thing of one kind at one workspace asks of one caller (`PlaceNeeds`): the World's answer, followed. */
const PlacesNeeded = thingsPlugin.local("places-needed", {
	version: 1,
	params: { workspace: WorkspaceId, kind: KindName, callerKey: CallerKey },
	members: { needs: union([Rung, nul()]) },
});

/** Serves `PlaceNeeds` on `host` over its source object `PlacesNeeded`, for a caller present at its workspace. */
function servePlaceNeeds(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PlacesNeeded, ({ workspace, kind, callerKey: caller }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		const source = { kind: "places", workspace, thingKind: kind, asker: callerOfKey(caller) } as const;
		return {
			needs: self.follow<Rung | null>(
				// The World answers a `places` source with `placesOf`'s value.
				(observer, ctx) =>
					attachToWorld(
						handles,
						async (handle) => (await handle.value(source, observer, ctx)) as FollowAttachment<Rung | null>,
						ctx,
					),
			) as Watchable<Rung | null>,
		};
	});
	host.serve(
		PlaceNeeds,
		({ workspace, kind }, principal, _admitted, self) => ({
			needs: self.get(PlacesNeeded, { workspace, kind, callerKey: callerKey(principal) }).needs,
		}),
		{ admit: admitPresent },
	);
}

/** `ThingPlace`'s state for a denied answer: no place (see `servePlace`). */
const NOWHERE = "" as WorkspaceId;

/** Where one archived workspace would come back for one caller (`ArchivedPlace`): its row, or none, read whole. */
const ArchivedPlaced = thingsPlugin.local("archived-placed", {
	version: 1,
	params: { workspace: WorkspaceId, callerKey: CallerKey },
	members: { rows: arr(ArchivedRow) },
});

/**
 * Serves `ArchivedPlace` on `host` over its source object `ArchivedPlaced` (`World.attachArchived` of one workspace),
 * admitted while it finds the workspace's row (one `denied` for every other case), its state the row's parent and name.
 */
function serveArchivedPlace(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ArchivedPlaced, ({ workspace, callerKey: caller }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		// The admission lets in persons and agents only.
		const source = { kind: "one", workspace, caller: callerOfKey(caller) as ArchivedSource["caller"] } as const;
		return {
			rows: self.follow<ArchivedRow[]>((observer, ctx) =>
				attachToWorld(
					handles,
					// Told arrays are never changed (each read makes a new one).
					async (handle) =>
						(await handle.archived(source, observer, ctx)) as FollowAttachment<ArchivedRow[]> | undefined,
					ctx,
				),
			),
		};
	});
	host.serve(
		ArchivedPlace,
		({ workspace }, principal, _admitted, self) => {
			const { rows } = self.get(ArchivedPlaced, { workspace, callerKey: callerKey(principal) });
			// A denied holder sees `NOWHERE` and no name in the frame that denies it, never its parent.
			return {
				parent: self.derive([rows], ([found]) => found[0]?.parent ?? NOWHERE),
				name: self.derive([rows], ([found]) => found[0]?.name ?? ""),
			};
		},
		{
			admit: ({ workspace }, principal, self) =>
				principal.kind === "server"
					? constant(NOT_A_PARTY)
					: self.derive(
							[self.get(ArchivedPlaced, { workspace, callerKey: callerKey(principal) }).rows],
							([found]) => (found.length === 0 ? DENIED : PRESENT),
						),
		},
	);
}

/**
 * A source's rows: the World's list `source` names, followed through the store's handle; a store that ended (its next
 * attempt's handle not yet there) is waited for, never attached to.
 */
function rowsOf<T extends JsonValue>(self: Self, source: ComputedSource): OrderedRows<T> {
	const handles = self.registry(AccessHandles);
	// A store object that ended (it failed) ends this source's attachment: the next store's handle attaches again.
	self.retryOn(handles);
	return self.ordered<T>((observer, ctx) =>
		attachToWorld(
			handles,
			// The World's rows of `source` are of the list it names (`rowsSpecOf`): the rows of `T`.
			async (handle) => (await handle.rows(source, observer, ctx)) as FollowAttachment<T[]> | undefined,
			ctx,
		),
	);
}

/**
 * The selected link's people, a person's roles and the confirmations' previews (target §10, §11, §14): each a whole list
 * over the World's source, or a party's inherited role, a value followed as `Locate`'s is; admitted for a Share holder
 * (Admin) at its workspace (a person's roles: the owners).
 */
function servePreviews(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(LinkPeopleRows, ({ workspace, callerKey: caller, invite }, self) => ({
		rows: rowsOf(self, { list: "linkPeople", workspace, asker: callerOfKey(caller), invite }),
	}));
	host.serve(
		InviteLink,
		({ workspace, invite }, principal, _admitted, self) => ({
			people: self.list(
				"rows",
				self.get(LinkPeopleRows, { workspace, callerKey: callerKey(principal), invite }).rows,
			).value,
		}),
		{ admit: admitSharer },
	);
	host.serve(PersonRoleRows, ({ callerKey: caller, person }, self) => ({
		rows: rowsOf(self, { list: "personRoles", workspace: PI_WORKSPACE, asker: callerOfKey(caller), person }),
	}));
	host.serve(
		PersonRoles,
		({ person }, principal, _admitted, self) => ({
			roles: self.list("rows", self.get(PersonRoleRows, { callerKey: callerKey(principal), person }).rows).value,
		}),
		{ admit: admitOwner },
	);
	host.serve(InviteAgentsRows, ({ workspace, callerKey: caller, agentsOn }, self) => ({
		rows: rowsOf(self, { list: "inviteAgents", workspace, asker: callerOfKey(caller), agentsOn }),
	}));
	host.serve(
		InviteAgents,
		({ workspace, agentsOn }, principal, _admitted, self) => ({
			agents: self.list(
				"rows",
				self.get(InviteAgentsRows, { workspace, callerKey: callerKey(principal), agentsOn }).rows,
			).value,
		}),
		{ admit: admitSharer },
	);
	host.serve(InheritedValue, ({ callerKey: caller, ...target }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		const source = { kind: "inherited", ...target, asker: callerOfKey(caller) } as const;
		return {
			inherited: self.follow<InheritedRole>((observer, ctx) =>
				attachToWorld(
					handles,
					async (handle) => (await handle.value(source, observer, ctx)) as FollowAttachment<InheritedRole>,
					ctx,
				),
			) as Watchable<InheritedRole>,
		};
	});
	host.serve(
		PartyInherited,
		(params, principal, _admitted, self) => ({
			inherited: self.get(InheritedValue, { ...params, callerKey: callerKey(principal) }).inherited,
		}),
		{ admit: admitSharer },
	);
	host.serve(PrivateLeavingRows, ({ workspace, callerKey: caller }, self) => ({
		rows: rowsOf(self, { list: "privateLeaving", workspace, asker: callerOfKey(caller) }),
	}));
	host.serve(
		PrivatePreview,
		({ workspace }, principal, _admitted, self) => ({
			leaving: self.list("rows", self.get(PrivateLeavingRows, { workspace, callerKey: callerKey(principal) }).rows)
				.value,
		}),
		{ admit: admitSharer },
	);
	host.serve(SessionElevationRows, ({ workspace, callerKey: caller }, self) => ({
		rows: rowsOf(self, { list: "sessionElevations", workspace, asker: callerOfKey(caller) }),
	}));
	host.serve(
		SessionElevations,
		({ workspace: session }, principal, _admitted, self) => {
			const store = self.get(ThingsStore, {});
			const agents = { kind: "agent", session: sessionOf(session) } as const;
			const caller = callerOfPrincipal(principal);
			return {
				elevations: self.list(
					"rows",
					self.get(SessionElevationRows, { workspace: session, callerKey: callerKey(principal) }).rows,
				).value,
				takeBack: ({ workspace }, ctx) => store.takeBack({ workspace, party: agents, caller }, ctx),
			};
		},
		{ admit: admitPresent },
	);
}

/** A list object's admission: the caller present in its workspace (their answer on its own thing, through `Gives`). */
function admitPresent(
	{ workspace }: { readonly workspace: WorkspaceId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Present>> {
	const gives = self.get(Gives, { workspace, callerKey: callerKey(principal) }).answers;
	return self.derive([gives], ([answers]) => (answers[workspace] === undefined ? DENIED : PRESENT));
}

/**
 * `ThingsList`'s admission: `admitPresent`'s, where `""` (`PI_WORKSPACE`) is Pi, whatever its id, as `Workspace`'s
 * (the World resolves it for `Gives`, whose answer is keyed by Pi's id, and files the list's rows at Pi's).
 */
function admitPresentAtHeld(
	{ workspace }: { readonly workspace: WorkspaceId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Present>> {
	const gives = self.get(Gives, { workspace, callerKey: callerKey(principal) }).answers;
	return self.derive([heldIdOf(workspace, self), gives], ([id, answers]) =>
		answers[id] === undefined ? DENIED : PRESENT,
	);
}

/**
 * The pickers' and the invite links' admission (target §14): the caller holds Share in its workspace (Admin there; their
 * answer on the workspace, through `Gives`), live: a caller who loses it is denied.
 */
function admitSharer(
	{ workspace }: { readonly workspace: WorkspaceId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Present>> {
	const gives = self.get(Gives, { workspace, callerKey: callerKey(principal) }).answers;
	return self.derive([gives], ([answers]) => {
		return answers[workspace]?.ticks.includes("share") === true ? PRESENT : DENIED;
	});
}

/**
 * The archive list's admission: the caller present in its workspace, or inert there (on a path to where they are
 * present: `OnPath`), live.
 */
function admitStanding(
	{ workspace }: { readonly workspace: WorkspaceId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Present>> {
	const caller = callerKey(principal);
	const gives = self.get(Gives, { workspace, callerKey: caller }).answers;
	const onPath = self.get(OnPath, { workspace, callerKey: caller }).onPath;
	return self.derive([gives, onPath], ([answers, inert]) =>
		answers[workspace] !== undefined || inert ? PRESENT : DENIED,
	);
}

/** What a present caller is admitted with: nothing (a list has no ticks). */
type Present = Record<string, never>;

/** A present caller's admission: one value, so an unchanged one re-admits nobody. */
const PRESENT: Admission<Present> = allow({});

/** The archive list and a person's role places are a person's or a session's agents': never the server's. */
const NOT_A_PARTY: Admission<never> = deny(
	"things: this list is a person's or an agent's",
	messages.message("notGiven"),
);
