// The things layer's computed lists on the server (target §14): each list object of `lists.ts`, admitted for a caller
// present in its workspace, a person or a session's agents alike (the pickers and the invite links: holding Share
// there; the archived fold: present or inert there). A whole list (things, the management listing, Share's list, the
// invite links, the people and groups picker) is one object per question and caller: its rows a Chord list read whole (`self.list` without a page size) over the
// ordered member of a source object per list, workspace, caller and filter, which follows the World through the handle
// the store contributes (`AccessHandles`, as `Gives` does): the World computes the rows and tells their splices in the
// commit that changed them (`world-rows.ts`, `list-rows.ts`), so a list comes whole and then as row diffs. The paged
// ones keep a window: the agents' pages read now by `agents` (`picker.ts`), the archived fold read from the store
// (`archived-lists.ts`), a page at a time. And `Locate`, a keyed answer followed the same way (one source object per
// target and caller), whose admission is its answer: denied wherever no list would show the target; `ThingPlace` the
// same, where one thing lives for a caller let in on it there.

import {
	type Admission,
	type AdmitSelf,
	AgentsPicker,
	ArchivedList,
	type ArchivedRow,
	ArchivedRowOrder,
	allow,
	CallerKey,
	constant,
	type DescendantRow,
	DescendantRowOrder,
	DescendantsList,
	deny,
	type FacetHost,
	type FollowAttachment,
	GroupId,
	InviteLinks,
	type JsonValue,
	KindName,
	LinkRowOrder,
	Locate,
	LocateAnswer,
	ManagedRowOrder,
	ManagedThingsList,
	type OrderedRows,
	type OrderedValueObserver,
	oneOf,
	type P4Principal,
	PersonId,
	PickerList,
	PickerRowOrder,
	type RolePlaceRow,
	RolePlaceRowOrder,
	RolePlaces,
	type Self,
	ShareList,
	ShareRowOrder,
	str,
	ThingId,
	ThingRowOrder,
	ThingsList,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { DENIED } from "./admission.ts";
import type { ArchivedSource } from "./archived-lists.ts";
import type { WorkspaceLine } from "./caches.ts";
import { callerOfKey, callerOfPrincipal } from "./callers.ts";
import { AccessHandles, attachToWorld, Gives, OnPath } from "./contract.server.ts";
import type { ComputedSource } from "./list-rows.ts";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";
import type { PathAsker } from "./presence-paths.ts";
import { pathOf } from "./tables.ts";
import { PlacedAnswer, ThingPlace } from "./thing-place.ts";
import type { DescendantsSource } from "./world.ts";
import type { Ref } from "./world-view.ts";

/** How many rows a paged list's first page and each `more` take (target §14: a page of 50). */
const PAGE = 50;

/** Where things come from, as a list's param says it (`""`: both). */
const From = oneOf("", "here", "above");

/** The things a caller sees in a workspace (`ThingsList`), nearest last, one source per caller and filter. */
const ThingRows = thingsPlugin.local("thing-rows", {
	version: 2,
	params: { workspace: WorkspaceId, callerKey: CallerKey, kind: KindName, from: From },
	members: { rows: ThingRowOrder },
});

/** The parties with a role at a workspace, or on a thing there (`""`: none), as one caller sees them (`ShareList`). */
const ShareRows = thingsPlugin.local("share-rows", {
	version: 1,
	params: { workspace: WorkspaceId, callerKey: CallerKey, thing: ThingId },
	members: { rows: ShareRowOrder },
});

/** A workspace's open invite links, for one caller holding Share there (`InviteLinks`). */
const LinkRows = thingsPlugin.local("link-rows", {
	version: 1,
	params: { workspace: WorkspaceId, callerKey: CallerKey },
	members: { rows: LinkRowOrder },
});

/** The persons and groups a picker offers one caller in a workspace (`PickerList`), "people" or "inviteGroup". */
const PickerRows = thingsPlugin.local("picker-rows", {
	version: 1,
	params: { workspace: WorkspaceId, callerKey: CallerKey, purpose: oneOf("people", "inviteGroup") },
	members: { rows: PickerRowOrder },
});

/** The management listing of a workspace for one caller and filter (`ManagedThingsList`). */
const ManagedRows = thingsPlugin.local("managed-rows", {
	version: 2,
	params: { workspace: WorkspaceId, callerKey: CallerKey, kind: KindName, from: From },
	members: { rows: ManagedRowOrder },
});

/** The archived fold of a workspace for one caller (`ArchivedList`), read from the store. */
const ArchivedRows = thingsPlugin.local("archived-rows", {
	version: 1,
	params: { workspace: WorkspaceId, callerKey: CallerKey },
	members: { rows: ArchivedRowOrder },
});

/** The live workspaces below one, at any depth, one caller is present in, of some kinds (`DescendantsList`). */
const DescendantRows = thingsPlugin.local("descendant-rows", {
	version: 1,
	params: { workspace: WorkspaceId, callerKey: CallerKey, kinds: str() },
	members: { rows: DescendantRowOrder },
});

/** The workspaces at or below one where one caller has a role, of some kinds (`RolePlaces`). */
const RolePlaceRows = thingsPlugin.local("role-place-rows", {
	version: 2,
	params: { under: WorkspaceId, callerKey: CallerKey, kinds: str(), makes: str() },
	members: { rows: RolePlaceRowOrder },
});

/** Serves the computed lists' sources and list objects, and `Locate`, on `host`. */
export function serveLists(host: FacetHost<P4Principal>): void {
	serveLocate(host);
	servePlace(host);
	serveArchived(host);
	serveDescendants(host);
	serveRolePlaces(host);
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
	host.serve(PickerRows, ({ workspace, callerKey: caller, purpose }, self) => ({
		rows: rowsOf(self, { list: "picker", workspace, asker: callerOfKey(caller), purpose }),
	}));
	host.serve(
		ThingsList,
		({ workspace, kind, from }, principal, _admitted, self) => ({
			list: self.list("rows", self.get(ThingRows, { workspace, callerKey: callerKey(principal), kind, from }).rows)
				.value,
		}),
		{ admit: admitPresent },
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
	host.serve(
		AgentsPicker,
		({ workspace }, principal, _admitted, self) => {
			const handles = self.registry(AccessHandles);
			const caller = callerOfPrincipal(principal);
			return {
				// One page of the agents read now (never the whole offer, never held): from `after`, by the walk's order.
				agents: async ({ query, after }, ctx) => {
					const page = await attachToWorld(
						handles,
						(handle) => handle.agents({ workspace, caller, query }, after, PAGE, ctx),
						ctx,
					);
					return { rows: page.rows, next: page.next ?? null };
				},
			};
		},
		{ admit: admitSharer },
	);
}

/**
 * Serves `ArchivedList` over its source object: the archived fold read from the store through the World
 * (`World.attachArchived`), for a caller present or inert in its workspace (a person or a session's agents).
 */
function serveArchived(host: FacetHost<P4Principal>): void {
	host.serve(ArchivedRows, ({ workspace, callerKey: caller }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		// The admission lets in persons and agents only.
		const source = { workspace, caller: callerOfKey(caller) as ArchivedSource["caller"] };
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
 * Serves `DescendantsList` over its source object: the World view of the workspaces of its kinds below its workspace
 * (`World.attachDescendants`), read whole, for a caller present in its workspace (a person or a session's agents).
 */
function serveDescendants(host: FacetHost<P4Principal>): void {
	host.serve(DescendantRows, ({ workspace, callerKey: caller, kinds }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		// The admission lets in persons and agents only.
		const viewer = callerOfKey(caller) as DescendantsSource["viewer"];
		// The `,`-joined kind names the page sent (no kind's name holds a `,`).
		const source = { workspace, viewer, kinds: kinds === "" ? [] : (kinds.split(",") as KindName[]) };
		return {
			rows: self.ordered(
				(observer: OrderedValueObserver<Ref>, ctx) =>
					attachToWorld(handles, (handle) => handle.descendants(source, observer, ctx), ctx),
				// A descendants view selects workspace kinds only (`World.attachDescendants`): its rows are lines.
				{ project: (ref: Ref) => descendantRowOf(ref as WorkspaceLine) },
			),
		};
	});
	host.serve(
		DescendantsList,
		({ workspace, kinds }, principal, _admitted, self) => ({
			list: self.list("rows", self.get(DescendantRows, { workspace, callerKey: callerKey(principal), kinds }).rows)
				.value,
		}),
		{
			admit: (params, principal, self) =>
				principal.kind === "server" ? constant(NOT_A_PARTY) : admitPresent(params, principal, self),
		},
	);
}

/**
 * Serves `RolePlaces` over its source object: the World's view of the workspaces at or below its `under` where the
 * caller has a role (`World.attachRolePlaces`, `role-places.ts`), read whole, for a caller present or inert at `under`
 * (a person or a session's agents).
 */
function serveRolePlaces(host: FacetHost<P4Principal>): void {
	host.serve(RolePlaceRows, ({ under, callerKey: caller, kinds, makes }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		// The admission lets in persons and agents only; the `,`-joined kind names the caller sent.
		const source = {
			under,
			asker: callerOfKey(caller) as PathAsker,
			kinds: kinds === "" ? [] : (kinds.split(",") as KindName[]),
			// The kind's name the caller sent: checked against the catalog where the rows are built.
			makes: makes === "" ? undefined : (makes as KindName),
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
		({ under, kinds, makes }, principal, _admitted, self) => ({
			list: self.list("rows", self.get(RolePlaceRows, { under, callerKey: callerKey(principal), kinds, makes }).rows)
				.value,
		}),
		{
			admit: ({ under }, principal, self) =>
				principal.kind === "server" ? constant(NOT_A_PARTY) : admitStanding({ workspace: under }, principal, self),
		},
	);
}

/** A workspace's line as `DescendantsList` shows it: its id, kind and name, and its ids from Pi (`pathText`: `<id>/` each). */
function descendantRowOf(line: WorkspaceLine): DescendantRow {
	return { workspace: line.workspace, kind: line.kind, name: line.name, path: pathOf(line.pathText) };
}

/** Where one target sits for one caller (`Locate`): the World's keyed answer, followed. */
const Located = thingsPlugin.local("located", {
	version: 2,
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
function serveLocate(host: FacetHost<P4Principal>): void {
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
function servePlace(host: FacetHost<P4Principal>): void {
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

/** `ThingPlace`'s state for a denied answer: no place (see `servePlace`). */
const NOWHERE = "" as WorkspaceId;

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

/** A list object's admission: the caller present in its workspace (their answer on its own thing, through `Gives`). */
function admitPresent(
	{ workspace }: { readonly workspace: WorkspaceId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Present>> {
	const gives = self.get(Gives, { workspace, callerKey: callerKey(principal) }).answers;
	return self.derive([gives], ([answers]) => (answers[workspace] === undefined ? DENIED : PRESENT));
}

/**
 * The pickers' and the invite links' admission (target §14): the caller holds Share in its workspace (Admin there; their
 * answer on the workspace, through `Gives`), live: a caller who loses it is denied.
 */
function admitSharer(
	{ workspace }: { readonly workspace: WorkspaceId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Present>> {
	const gives = self.get(Gives, { workspace, callerKey: callerKey(principal) }).answers;
	return self.derive([gives], ([answers]) => {
		return answers[workspace]?.ticks.includes("share") === true ? PRESENT : DENIED;
	});
}

/**
 * The archived fold's admission: the caller present in its workspace, or inert there (on a path to where they are
 * present: `OnPath`), live.
 */
function admitStanding(
	{ workspace }: { readonly workspace: WorkspaceId },
	principal: P4Principal,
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

/** The archived fold and the descendants list are a person's or a session's agents': never the server's. */
const NOT_A_PARTY: Admission<never> = deny(
	"things: this list is a person's or an agent's",
	messages.message("notGiven"),
);
