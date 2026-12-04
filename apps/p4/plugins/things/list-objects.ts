// The things layer's computed lists on the server (target §14): each list object of `lists.ts`, admitted for a caller
// present in its workspace (the pickers: holding Manage people or Manage ticks there; the archived fold: present or
// inert there). A whole list (things, the management listing, people, the people and groups picker, the linkable list)
// is one object per question and caller: its rows a Chord list read whole (`self.list` without a page size) over the
// ordered member of a source object per list, workspace, caller and filter, which follows the World through the handle
// the store contributes (`AccessHandles`, as `Gives` does): the World computes the rows and tells their splices in the
// commit that changed them (`world-rows.ts`, `list-rows.ts`), so a list comes whole and then as row diffs. The paged
// ones keep a window: the agents' pages read now by `agents` (`picker.ts`), the archived fold read from the store
// (`archived-lists.ts`), a page at a time. And `Locate`, a keyed answer followed the same way (one source object per
// target and caller), whose admission is its answer: denied wherever no list would show the target.

import {
	type Admission,
	type AdmitSelf,
	AgentsPicker,
	ArchivedList,
	type ArchivedRow,
	ArchivedRowOrder,
	allow,
	arr,
	bool,
	Column,
	constant,
	type DescendantRow,
	DescendantRowOrder,
	DescendantsList,
	deny,
	type FacetHost,
	type FollowAttachment,
	type JsonValue,
	LineOrder,
	LinkableList,
	Locate,
	LocateAnswer,
	lit,
	local,
	ManagedRowOrder,
	ManagedThingsList,
	type OrderedRows,
	type OrderedValueObserver,
	obj,
	oneOf,
	type P4Principal,
	type ParamsOf,
	PartyRowOrder,
	PeopleList,
	PickerList,
	PickerRowOrder,
	type Self,
	type Static,
	str,
	ThingRowOrder,
	ThingsList,
	union,
	type Watchable,
	WhoMay,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { DENIED } from "./admission.ts";
import type { WorkspaceLine } from "./caches.ts";
import { askerOfKey, callerOfKey, callerOfPrincipal } from "./callers.ts";
import { AccessHandles, attachToWorld, Gives, OnPath } from "./contract.server.ts";
import type { ComputedSource } from "./list-rows.ts";
import { messages } from "./messages.ts";
import type { Ref } from "./world-view.ts";

/** How many rows a paged list's first page and each `more` take (target §14: a page of 50). */
const PAGE = 50;

/** Where things come from, as a list's param says it (`""`: both). */
const From = oneOf("", "here", "above");

/** The things a caller sees in a workspace (`ThingsList`), nearest last, one source per caller and filter. */
const ThingRows = local("things.thing-rows", {
	version: 1,
	params: { workspace: str(), caller: str(), of: str(), from: From },
	members: { rows: ThingRowOrder },
});

/** The things a caller may link into a workspace, of `of` (`LinkableList`). */
const LinkableRows = local("things.linkable-rows", {
	version: 1,
	params: { workspace: str(), caller: str(), of: str() },
	members: { rows: ThingRowOrder },
});

/** The persons and groups a picker offers one caller in a workspace (`PickerList`), "people" or "inviteGroup". */
const PickerRows = local("things.picker-rows", {
	version: 1,
	params: { workspace: str(), caller: str(), purpose: oneOf("people", "inviteGroup") },
	members: { rows: PickerRowOrder },
});

/** The management listing of a workspace for one caller and filter (`ManagedThingsList`). */
const ManagedRows = local("things.managed-rows", {
	version: 1,
	params: { workspace: str(), caller: str(), of: str(), from: From },
	members: { rows: ManagedRowOrder },
});

/** The parties present in a workspace as one caller sees them (`PeopleList`). */
const PartyRows = local("things.party-rows", {
	// Version 2: rows carry `owner`; 3: and `guests`.
	version: 3,
	params: { workspace: str(), caller: str() },
	members: { rows: PartyRowOrder },
});

/** The archived fold of a workspace for one person (`ArchivedList`), read from the store. */
const ArchivedRows = local("things.archived-rows", {
	version: 1,
	params: { workspace: str(), caller: str() },
	members: { rows: ArchivedRowOrder },
});

/** The live workspaces below one, at any depth, one person is present in, of some kinds (`DescendantsList`). */
const DescendantRows = local("things.descendant-rows", {
	version: 1,
	params: { workspace: str(), caller: str(), kinds: str() },
	members: { rows: DescendantRowOrder },
});

/** Serves the computed lists' sources and list objects, `Locate` and `WhoMay`, on `host`. */
export function serveLists(host: FacetHost<P4Principal>): void {
	serveLocate(host);
	serveWhoMay(host);
	serveArchived(host);
	serveDescendants(host);
	host.serve(ThingRows, ({ workspace, caller, of, from }, self) => ({
		rows: rowsOf(self, { list: "things", workspace, asker: askerOfKey(caller), of, from }),
	}));
	host.serve(LinkableRows, ({ workspace, caller, of }, self) => ({
		rows: rowsOf(self, { list: "linkable", workspace, asker: askerOfKey(caller), of }),
	}));
	host.serve(PickerRows, ({ workspace, caller, purpose }, self) => ({
		rows: rowsOf(self, { list: "picker", workspace, asker: askerOfKey(caller), purpose }),
	}));
	host.serve(ManagedRows, ({ workspace, caller, of, from }, self) => ({
		rows: rowsOf(self, { list: "managed", workspace, asker: askerOfKey(caller), of, from }),
	}));
	host.serve(PartyRows, ({ workspace, caller }, self) => ({
		rows: rowsOf(self, { list: "people", workspace, asker: askerOfKey(caller) }),
	}));
	host.serve(
		ThingsList,
		({ workspace, of, from }, principal, _admitted, self) => ({
			list: self.list("rows", self.get(ThingRows, { workspace, caller: callerKey(principal), of, from }).rows).value,
		}),
		{ admit: admitPresent },
	);
	host.serve(
		LinkableList,
		({ workspace, of }, principal, _admitted, self) => ({
			list: self.list("rows", self.get(LinkableRows, { workspace, caller: callerKey(principal), of }).rows).value,
		}),
		{ admit: admitPresent },
	);
	host.serve(
		ManagedThingsList,
		({ workspace, of, from }, principal, _admitted, self) => ({
			list: self.list("rows", self.get(ManagedRows, { workspace, caller: callerKey(principal), of, from }).rows)
				.value,
		}),
		{ admit: admitPresent },
	);
	host.serve(
		PeopleList,
		({ workspace }, principal, _admitted, self) => ({
			list: self.list("rows", self.get(PartyRows, { workspace, caller: callerKey(principal) }).rows).value,
		}),
		{ admit: admitPresent },
	);
	host.serve(
		PickerList,
		({ workspace, purpose }, principal, _admitted, self) => ({
			list: self.list("rows", self.get(PickerRows, { workspace, caller: callerKey(principal), purpose }).rows).value,
		}),
		{ admit: admitManager },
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
		{ admit: admitManager },
	);
}

/**
 * Serves `ArchivedList` over its source object: the archived fold read from the store through the World
 * (`World.attachArchived`), for a person present or inert in its workspace.
 */
function serveArchived(host: FacetHost<P4Principal>): void {
	host.serve(ArchivedRows, ({ workspace, caller }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		const of = callerOfKey(caller);
		// The admission lets in persons only.
		const source = { workspace, person: of.kind === "person" ? of.person : "" };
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
			const source = self.get(ArchivedRows, { workspace, caller: callerKey(principal) });
			const list = self.list("rows", source.rows, { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{
			admit: (params, principal, self) =>
				principal.kind === "person" ? admitStanding(params, principal, self) : constant(NOT_A_PERSON),
		},
	);
}

/**
 * Serves `DescendantsList` over its source object: the World view of the workspaces of its kinds below its workspace
 * (`World.attachDescendants`), read whole, for a person present in its workspace.
 */
function serveDescendants(host: FacetHost<P4Principal>): void {
	host.serve(DescendantRows, ({ workspace, caller, kinds }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		const of = callerOfKey(caller);
		// The admission lets in persons only.
		const person = of.kind === "person" ? of.person : "";
		const source = { workspace, person, kinds: kinds === "" ? [] : kinds.split("/") };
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
			list: self.list("rows", self.get(DescendantRows, { workspace, caller: callerKey(principal), kinds }).rows)
				.value,
		}),
		{
			admit: (params, principal, self) =>
				principal.kind === "person" ? admitPresent(params, principal, self) : constant(NO_DESCENDANTS),
		},
	);
}

const NO_DESCENDANTS: Admission<never> = deny(
	"things: the descendants list is a person's",
	messages.message("notGiven"),
);

/** A workspace's line as `DescendantsList` shows it: its id, kind and name, and its ids from Pi (`pathText`: `<id>/` each). */
function descendantRowOf(line: WorkspaceLine): DescendantRow {
	return { id: line.workspace, kind: line.kind, name: line.name, path: line.pathText.split("/").slice(0, -1) };
}

/** Where one target sits for one caller (`Locate`): the World's keyed answer, followed. */
const Located = local("things.located", {
	// Version 2: a person's row carries `owner`; 3: every row carries `guests`.
	version: 3,
	params: { workspace: str(), thing: str(), person: str(), group: str(), under: str(), caller: str() },
	members: { located: LocateAnswer },
});

/** Serves `Locate` on `host` over its source object `Located`, admitted by its answer (one `denied` for every case). */
function serveLocate(host: FacetHost<P4Principal>): void {
	host.serve(Located, ({ caller, ...target }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		const source = { of: "locate", ...target, asker: askerOfKey(caller) } as const;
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
			located: self.get(Located, { ...params, caller: callerKey(principal) }).located,
		}),
		{
			admit: (params, principal, self) =>
				self.derive([self.get(Located, { ...params, caller: callerKey(principal) }).located], ([answer]) =>
					answer.kind === "denied" ? DENIED : PRESENT,
				),
		},
	);
}

/** A Who may table's head as its source object follows it: denied, or its columns. */
const WhoMayHead = union([obj({ kind: lit("denied") }), obj({ kind: lit("ready"), ticks: arr(Column) })]);

/** A Who may table for one caller (`WhoMay`): its head (admission and columns) and its lines, both the World's. */
const WhoMayTable = local("things.who-may-table", {
	version: 1,
	params: {
		workspace: str(),
		thing: str(),
		caller: str(),
		persons: bool(),
		groups: bool(),
		agents: bool(),
	},
	members: { head: WhoMayHead, lines: LineOrder },
});

/** Serves `WhoMay` on `host` over its source object `WhoMayTable`, admitted by its head. */
function serveWhoMay(host: FacetHost<P4Principal>): void {
	host.serve(WhoMayTable, ({ caller, ...table }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachments, the next store's handle attaches again.
		self.retryOn(handles);
		const asker = askerOfKey(caller);
		return {
			head: self.follow<Static<typeof WhoMayHead>>(
				// The World answers a `whoMay` source with `whoMayHead`'s value (`attachValue` holds any keyed value).
				(observer, ctx) =>
					attachToWorld(
						handles,
						async (handle) =>
							(await handle.value({ of: "whoMay", ...table, asker }, observer, ctx)) as FollowAttachment<
								Static<typeof WhoMayHead>
							>,
						ctx,
					),
			) as Watchable<Static<typeof WhoMayHead>>,
			lines: rowsOf(self, { list: "whoMay", ...table, asker }),
		};
	});
	const tableOf = (params: ParamsOf<typeof WhoMay>, principal: P4Principal) => {
		const { view: _view, ...table } = params;
		return { ...table, caller: callerKey(principal) };
	};
	host.serve(
		WhoMay,
		(params, principal, _admitted, self) => {
			const source = self.get(WhoMayTable, tableOf(params, principal));
			const lines = self.list("lines", source.lines, { first: PAGE });
			return {
				ticks: self.derive([source.head], ([head]) => (head.kind === "ready" ? head.ticks : NO_COLUMNS)),
				lines: lines.value,
				more: (ctx) => lines.more(ctx),
			};
		},
		{
			admit: (params, principal, self) =>
				self.derive([self.get(WhoMayTable, tableOf(params, principal)).head], ([head]) =>
					head.kind === "denied" ? DENIED : PRESENT,
				),
		},
	);
}

const NO_COLUMNS: Static<typeof Column>[] = [];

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
	{ workspace }: { readonly workspace: string },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Present>> {
	const gives = self.get(Gives, { workspace, caller: callerKey(principal) }).answers;
	return self.derive([gives], ([answers]) => (answers[workspace] === undefined ? DENIED : PRESENT));
}

/**
 * The picker's admission (target §14): the caller holds Manage people or Manage ticks in its workspace (their answer
 * on its own thing, through `Gives`), live: a caller who loses both is denied.
 */
function admitManager(
	{ workspace }: { readonly workspace: string },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Present>> {
	const gives = self.get(Gives, { workspace, caller: callerKey(principal) }).answers;
	return self.derive([gives], ([answers]) => {
		const ticks = answers[workspace]?.ticks ?? [];
		return ticks.includes("managePeople") || ticks.includes("manageTicks") ? PRESENT : DENIED;
	});
}

/**
 * The archived fold's admission: the caller present in its workspace, or inert there (on a path to where they are
 * present: `OnPath`), live.
 */
function admitStanding(
	{ workspace }: { readonly workspace: string },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Present>> {
	const caller = callerKey(principal);
	const gives = self.get(Gives, { workspace, caller }).answers;
	const onPath = self.get(OnPath, { workspace, caller }).onPath;
	return self.derive([gives, onPath], ([answers, inert]) =>
		answers[workspace] !== undefined || inert ? PRESENT : DENIED,
	);
}

/** What a present caller is admitted with: nothing (a list has no ticks). */
type Present = Record<string, never>;

/** A present caller's admission: one value, so an unchanged one re-admits nobody. */
const PRESENT: Admission<Present> = allow({});

/** The archived fold is a page's: a person's. */
const NOT_A_PERSON: Admission<never> = deny("things: the archived fold is a person's", messages.message("notGiven"));
