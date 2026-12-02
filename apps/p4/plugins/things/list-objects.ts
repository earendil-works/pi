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
 * of the words last searched (`search`, re-pointing its source).
 */
const LinkableRows = local("things.linkable-rows", {
	version: 1,
	params: { workspace: str(), caller: str(), of: str(), view: str() },
	members: { rows: ThingRowOrder, search: method(str()) },
});

/**
 * What one screen's picker reads (`PickerList`): its rows as read when first followed and at each `search`, and the
 * agents' walk read on to a number of rows (`reach`).
 */
const PickerRows = local("things.picker-rows", {
	version: 1,
	params: { workspace: str(), caller: str(), purpose: oneOf("people", "agents", "inviteGroup"), view: str() },
	members: { rows: PickerRowOrder, search: method(str()), reach: method(int()) },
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
		const asker = askerOfKey(caller);
		return searchedRows<ThingListRow>(self, (words) => ({ list: "linkable", workspace, asker, of, words }));
	});
	host.serve(PickerRows, ({ workspace, caller, purpose }, self) =>
		pickerRows(self, { workspace, caller: callerOfKey(caller), purpose }),
	);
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
			const picker = self.get(PickerRows, { workspace, caller: callerKey(principal), purpose, view });
			const list = self.list("rows", picker.rows, { first: PAGE });
			// The pages asked for so far: the agents' walk is read on, before a `more`, to the page it takes and one row
			// past it (`moreAfter`).
			let pages = 1;
			return {
				list: list.value,
				more: async (ctx) => {
					pages++;
					await picker.reach(pages * PAGE + 1, ctx);
					return list.more(ctx);
				},
				search: async (query, ctx) => {
					pages = 1;
					return picker.search(query, ctx);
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

/**
 * A list's rows over the World's computed source of the words last searched (`LinkableList`): `search` attaches to the
 * new words' source and lets go of the old, its observer told the new rows whole; a change the new source tells before
 * the switch is kept as its value, told with it, and the old source's calls after it are dropped.
 */
function searchedRows<T extends JsonValue>(
	self: Self,
	sourceOf: (words: readonly string[]) => ComputedSource,
): { readonly rows: OrderedRows<T>; search(query: string, ctx: Context): Promise<null> } {
	const handles = self.registry(AccessHandles);
	self.retryOn(handles);
	let words: readonly string[] = [];
	/** The one attachment of the rows' source (Chord attaches one per object), its World source the words' now. */
	let held: { readonly observer: FollowObserver<unknown>; current: Forwarded } | undefined;
	/** Attaches the World's source of `words` to `observer`, through a forwarder told whether it is the current one. */
	const attach = async (observer: FollowObserver<unknown>, ctx: Context): Promise<Forwarded> => {
		const forwarded: Forwarded = { value: [], detach: () => {}, live: false, words };
		const forward: FollowObserver<unknown> = {
			advance: (call, c) => {
				if (call.kind === "value") forwarded.value = call.value as JsonValue[];
				if (forwarded.live) observer.advance(call, c);
			},
			end: (end) => {
				if (forwarded.live) observer.end(end);
			},
		};
		const attachment = await attachToWorld(handles, (handle) => handle.rows(sourceOf(words), forward, ctx), ctx);
		forwarded.value = attachment.value as JsonValue[];
		forwarded.detach = () => attachment.detach();
		return forwarded;
	};
	const rows = self.ordered<T>(async (observer, ctx) => {
		const current = await attach(observer, ctx);
		current.live = true;
		const entry = { observer, current };
		held = entry;
		return {
			value: current.value as T[],
			detach: () => {
				entry.current.detach();
				if (held === entry) held = undefined;
			},
		};
	});
	return {
		rows,
		search: async (query, ctx) => {
			words = wordsOf(query);
			const entry = held;
			if (entry === undefined) return null;
			const next = await attach(entry.observer, ctx);
			// Let go of meanwhile, or searched again since: the newer call's source is the one.
			if (held !== entry || words !== next.words) {
				next.detach();
				return null;
			}
			entry.current.live = false;
			entry.current.detach();
			entry.current = next;
			next.live = true;
			entry.observer.advance({ kind: "value", value: next.value, ops: [["r", next.value]], retired: false }, ctx);
			return null;
		},
	};
}

/**
 * One World source a searched list attached (see `searchedRows`): its rows told last, how to let it go, whether it is
 * the list's current one (only that one's calls reach the list), and the words it was attached for.
 */
type Forwarded = {
	value: JsonValue[];
	detach(): void;
	live: boolean;
	readonly words: readonly string[];
};

/**
 * The picker's rows (`PickerList`; see the file's head): read when its rows are first followed and at each `search`,
 * the agents' walk read on to `count` rows by `reach`; told whole each time, never followed.
 */
function pickerRows(
	self: Self,
	of: Omit<PickSource, "query">,
): {
	readonly rows: OrderedRows<PickerRow>;
	search(query: string, ctx: Context): Promise<null>;
	reach(count: number, ctx: Context): Promise<null>;
} {
	const handles = self.registry(AccessHandles);
	let query = "";
	let values: readonly PickerRow[] = [];
	let next: PickCursor | undefined;
	let observer: OrderedValueObserver<PickerRow> | undefined;
	const read = (after: PickCursor | undefined, count: number, ctx: Context) =>
		attachToWorld(handles, (handle) => handle.pick({ ...of, query }, after, count, ctx), ctx);
	/** The rows now `rows`, told whole (a search's, or the walk read on). */
	const tell = (rows: readonly PickerRow[], ctx: Context) => {
		values = rows;
		observer?.advance({ kind: "value", value: rows, ops: [["r", rows]], retired: false }, ctx);
	};
	const rows = self.ordered(
		async (o: OrderedValueObserver<PickerRow>, ctx: Context) => {
			const picked = await read(undefined, PAGE + 1, ctx);
			values = sortedPicks(picked.rows);
			next = picked.next;
			observer = o;
			return {
				value: values,
				detach: () => {
					if (observer === o) observer = undefined;
				},
			};
		},
		{ project: (row: PickerRow) => row },
	);
	return {
		rows,
		search: async (typed, ctx) => {
			query = typed;
			const picked = await read(undefined, PAGE + 1, ctx);
			// Searched again meanwhile: the newer search's rows are the ones.
			if (query !== typed) return null;
			next = picked.next;
			tell(sortedPicks(picked.rows), ctx);
			return null;
		},
		reach: async (count, ctx) => {
			while (next !== undefined && values.length < count) {
				const [from, typed] = [next, query];
				const picked = await read(from, count - values.length, ctx);
				// Searched again, or read on by another `more`, meanwhile: theirs stand.
				if (query !== typed || next !== from) return null;
				next = picked.next;
				tell(sortedPicks([...values, ...picked.rows]), ctx);
			}
			return null;
		},
	};
}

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
