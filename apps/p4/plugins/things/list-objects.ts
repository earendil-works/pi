// The things layer's computed lists on the server (target §14): each list object of `lists.ts` per screen, admitted
// for a caller present in its workspace (the picker: holding Manage people or Manage ticks there), its rows a Chord
// list (`self.list`) over the ordered member of a source object per list, workspace, caller and filter (shared by
// every screen with equal params), which follows the World through the handle the store contributes (`AccessHandles`,
// as `Gives` does): the World computes the rows and tells their splices in the commit that changed them
// (`world-rows.ts`, `list-rows.ts`). A list taking a typed query takes it as a call (`search`), never a param, so a
// search makes no object: the linkable list re-points its source to the new words; the picker's rows are read when it
// is held and at each search (`picker.ts`), a page more of the agents' walk at a `more` past them, never followed. And
// `Locate`, a keyed answer followed the same way (one source object per target and caller), whose admission is its
// answer: denied wherever no list would show the target.

import {
	type Admission,
	type AdmitSelf,
	allow,
	arr,
	bool,
	type ChildRow,
	ChildRowOrder,
	ChildrenList,
	Column,
	type Context,
	constant,
	deny,
	type FacetHost,
	type FollowAttachment,
	type FollowObserver,
	int,
	type JsonValue,
	LineOrder,
	LinkableList,
	Locate,
	LocateAnswer,
	lit,
	local,
	ManagedRowOrder,
	ManagedThingsList,
	method,
	type NativeWatchable,
	type OrderedRows,
	type OrderedValueObserver,
	obj,
	oneOf,
	type P4Principal,
	type ParamsOf,
	PartyRowOrder,
	PeopleList,
	PickerList,
	type PickerRow,
	PickerRowOrder,
	RootsList,
	type Self,
	type Static,
	str,
	type ThingListRow,
	ThingRowOrder,
	ThingsList,
	union,
	type Watchable,
	WhoMay,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { DENIED } from "./admission.ts";
import type { ArchivedSource } from "./archived-lists.ts";
import type { WorkspaceLine } from "./caches.ts";
import { askerOfKey, callerOfKey } from "./callers.ts";
import { type AccessHandle, AccessHandles, attachToWorld, Gives } from "./contract.server.ts";
import { wordsOf } from "./fold.ts";
import { type ComputedSource, childRowOf } from "./list-rows.ts";
import { messages } from "./messages.ts";
import type { PickCursor, PickSource } from "./picker.ts";
import type { Ref } from "./world-view.ts";

/** How many rows a list's first page and each `more` take (target §14: a page of 50). */
const PAGE = 50;

/** Where things come from, as a list's param says it (`""`: both). */
const From = oneOf("", "here", "above");

/** The things a caller sees in a workspace (`ThingsList`), one source per caller and filter. */
const ThingRows = local("things.thing-rows", {
	version: 1,
	params: { workspace: str(), caller: str(), of: str(), from: From },
	members: { rows: ThingRowOrder },
});

/**
 * What one screen's linkable list reads (`LinkableList`): the things the caller may link into a workspace, of `of`,
 * of the words last searched (`search` sets them: the ordered member's input, so the list starts again at a first
 * page of the new words).
 */
const LinkableRows = local("things.linkable-rows", {
	version: 1,
	params: { workspace: str(), caller: str(), of: str(), view: str() },
	members: { rows: ThingRowOrder, search: method(str()) },
});

/**
 * What one screen's picker reads (`PickerList`, "people" or "inviteGroup"): what is offered at the query's turn, read
 * when the list first reads it and at each `search` (the ordered member's input: a first page of the new query),
 * never followed.
 */
const PickerRows = local("things.picker-rows", {
	version: 1,
	params: { workspace: str(), caller: str(), purpose: oneOf("people", "inviteGroup"), view: str() },
	members: { rows: PickerRowOrder, search: method(str()) },
});

/** The management listing of a workspace for one caller and filter (`ManagedThingsList`). */
const ManagedRows = local("things.managed-rows", {
	version: 1,
	params: { workspace: str(), caller: str(), of: str(), from: From },
	members: { rows: ManagedRowOrder },
});

/** The parties present in a workspace as one caller sees them (`PeopleList`). */
const PartyRows = local("things.party-rows", {
	version: 1,
	params: { workspace: str(), caller: str() },
	members: { rows: PartyRowOrder },
});

/**
 * The workspaces right below one that one caller is present in, of `kinds` (`"/"`-joined names, `""`: every kind),
 * live or archived (`ChildrenList`).
 */
const ChildRows = local("things.child-rows", {
	version: 1,
	params: { workspace: str(), caller: str(), kinds: str(), archived: bool() },
	members: { rows: ChildRowOrder },
});

/** One caller's topmost workspaces, live or archived (`RootsList`). */
const RootRows = local("things.root-rows", {
	version: 1,
	params: { caller: str(), archived: bool() },
	members: { rows: ChildRowOrder },
});

/** Serves the computed lists' sources and list objects, `Locate` and `WhoMay`, on `host`. */
export function serveLists(host: FacetHost<P4Principal>): void {
	serveLocate(host);
	serveWhoMay(host);
	serveChildren(host);
	host.serve(ThingRows, ({ workspace, caller, of, from }, self) => ({
		rows: rowsOf(self, { list: "things", workspace, asker: askerOfKey(caller), of, from }),
	}));
	host.serve(LinkableRows, ({ workspace, caller, of }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		const asker = askerOfKey(caller);
		const searched = self.writable<readonly string[]>(NO_WORDS);
		return {
			rows: self.ordered(searched, (words, observer, ctx) =>
				attachToWorld(
					handles,
					// The World's rows of a linkable source are linkable rows (`rowsSpecOf`).
					async (handle) =>
						(await handle.rows({ list: "linkable", workspace, asker, of, words }, observer, ctx)) as
							| FollowAttachment<ThingListRow[]>
							| undefined,
					ctx,
				),
			),
			search: async (query) => {
				searched.set(wordsOf(query));
				return null;
			},
		};
	});
	host.serve(PickerRows, ({ workspace, caller, purpose }, self) => {
		const handles = self.registry(AccessHandles);
		self.retryOn(handles);
		const asked = { workspace, caller: callerOfKey(caller), purpose };
		// A search is an input of its own, the same words too: its rows are read fresh at its turn.
		const typed = self.writable<{ readonly query: string }>({ query: "" });
		return {
			// What is offered at the query's turn: read now, nothing told after (a stale pick is refused by its put-in).
			rows: self.ordered(typed, async ({ query }, _observer, ctx) => {
				const picked = await attachToWorld(
					handles,
					(handle) => handle.pick({ ...asked, query }, undefined, 0, ctx),
					ctx,
				);
				return { value: sortedPicks(picked.rows), detach: () => {} };
			}),
			search: async (query) => {
				typed.set({ query });
				return null;
			},
		};
	});
	host.serve(ManagedRows, ({ workspace, caller, of, from }, self) => ({
		rows: rowsOf(self, { list: "managed", workspace, asker: askerOfKey(caller), of, from }),
	}));
	host.serve(PartyRows, ({ workspace, caller }, self) => ({
		rows: rowsOf(self, { list: "people", workspace, asker: askerOfKey(caller) }),
	}));
	host.serve(
		ThingsList,
		({ workspace, of, from }, principal, _admitted, self) => {
			const source = self.get(ThingRows, { workspace, caller: callerKey(principal), of, from });
			const list = self.list("rows", source.rows, { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{ admit: admitPresent },
	);
	host.serve(
		LinkableList,
		({ workspace, of, view }, principal, _admitted, self) => {
			const source = self.get(LinkableRows, { workspace, caller: callerKey(principal), of, view });
			const list = self.list("rows", source.rows, { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx), search: (query, ctx) => source.search(query, ctx) };
		},
		{ admit: admitPresent },
	);
	host.serve(
		ManagedThingsList,
		({ workspace, of, from }, principal, _admitted, self) => {
			const source = self.get(ManagedRows, { workspace, caller: callerKey(principal), of, from });
			const list = self.list("rows", source.rows, { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{ admit: admitPresent },
	);
	host.serve(
		PeopleList,
		({ workspace }, principal, _admitted, self) => {
			const source = self.get(PartyRows, { workspace, caller: callerKey(principal) });
			const list = self.list("rows", source.rows, { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{ admit: admitPresent },
	);
	host.serve(
		PickerList,
		({ workspace, purpose, view }, principal, _admitted, self) => {
			const caller = callerKey(principal);
			const picker = self.get(PickerRows, { workspace, caller, purpose, view });
			const list = self.list("rows", picker.rows, { first: PAGE });
			const handles = self.registry(AccessHandles);
			const agents = { workspace, caller: callerOfKey(caller), purpose: "agents" } as const;
			return {
				list: list.value,
				more: (ctx) => list.more(ctx),
				search: (query, ctx) => picker.search(query, ctx),
				// One page of the agents read now (never the whole offer, never held): from `after`, by the walk's order.
				agents: async ({ query, after }, ctx) => {
					const page = await attachToWorld(
						handles,
						(handle) => handle.pick({ ...agents, query }, after, PAGE, ctx),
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
 * Serves `ChildrenList` and `RootsList` over their source objects: the live ones the World's (a World view of the
 * children; a person's roots, computed), the archived ones read from the store (`archived-lists.ts`). Persons only:
 * the lists are a person's tree.
 */
function serveChildren(host: FacetHost<P4Principal>): void {
	host.serve(ChildRows, ({ workspace, caller, kinds, archived }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		const source = { workspace, person: personOfKey(caller), kinds: kinds === "" ? [] : kinds.split("/") };
		if (archived) return { rows: archivedOf(self, handles, { of: "children", ...source }) };
		return {
			rows: self.ordered(
				(observer: OrderedValueObserver<Ref>, ctx) =>
					attachToWorld(handles, (handle) => handle.children(source, observer, ctx), ctx),
				// A children view selects workspace kinds only (`World.attachChildren`): its rows are lines.
				{ project: (ref: Ref) => childRowOf(ref as WorkspaceLine) },
			),
		};
	});
	host.serve(RootRows, ({ caller, archived }, self) => {
		const handles = self.registry(AccessHandles);
		self.retryOn(handles);
		const person = personOfKey(caller);
		if (archived) return { rows: archivedOf(self, handles, { of: "roots", person }) };
		return {
			rows: self.ordered<ChildRow>((observer, ctx) =>
				attachToWorld(
					handles,
					// Told arrays are never changed (the World makes a new one per change).
					async (handle) =>
						(await handle.roots(person, observer, ctx)) as FollowAttachment<ChildRow[]> | undefined,
					ctx,
				),
			),
		};
	});
	host.serve(
		ChildrenList,
		({ workspace, kinds, archived }, principal, _admitted, self) => {
			const source = self.get(ChildRows, { workspace, caller: callerKey(principal), kinds, archived });
			const list = self.list("rows", source.rows, { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{
			admit: (params, principal, self) =>
				principal.kind === "person" ? admitPresent(params, principal, self) : constant(NOT_A_PERSON),
		},
	);
	host.serve(
		RootsList,
		({ archived }, principal, _admitted, self) => {
			const source = self.get(RootRows, { caller: callerKey(principal), archived });
			const list = self.list("rows", source.rows, { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{ admit: (_params, principal) => constant(principal.kind === "person" ? PRESENT : NOT_A_PERSON) },
	);
}

/** An archived list's rows (`source`), read from the store through the World (`World.attachArchived`). */
function archivedOf(
	self: Self,
	handles: NativeWatchable<AccessHandle | undefined>,
	source: ArchivedSource,
): OrderedRows<ChildRow> {
	return self.ordered<ChildRow>((observer, ctx) =>
		attachToWorld(
			handles,
			// Told arrays are never changed (each read makes a new one).
			async (handle) => (await handle.archived(source, observer, ctx)) as FollowAttachment<ChildRow[]> | undefined,
			ctx,
		),
	);
}

/** The person of a list source's caller key: the lists of children and roots admit persons only. */
function personOfKey(caller: string): string {
	const of = callerOfKey(caller);
	return of.kind === "person" ? of.person : "";
}

/** Where one target sits for one caller (`Locate`): the World's keyed answer, followed. */
const Located = local("things.located", {
	version: 1,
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

/** No words searched yet: a linkable list's first input. */
const NO_WORDS: readonly string[] = [];

/** `rows` in the picker's order. */
function sortedPicks(rows: readonly PickerRow[]): PickerRow[] {
	return [...rows].sort((a, b) => PickerRowOrder.compare(a, b));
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

/** What a present caller is admitted with: nothing (a list has no ticks). */
type Present = Record<string, never>;

/** A present caller's admission: one value, so an unchanged one re-admits nobody. */
const NOT_A_PERSON: Admission<never> = deny("things: the tree's lists are a person's", messages.message("notGiven"));

const PRESENT: Admission<Present> = allow({});
