// The things fixtures on the server (a test plugin for `testServer` and `openPage`): every list object of the things
// layer (`lists.ts`), `Locate` and `WhoMay`, served from what a test wrote through `Fixtures`, per params and caller,
// as the World will serve them: live (a write splices the rows a window shows), paged with `self.list`, admitted by
// the test's answer for that caller (denied while unset; `Locate`: while its answer is unset or denied); each list
// object made is counted, so a test sees whether a screen held anew.

import {
	type AdmitSelf,
	allow,
	type ChildRow,
	ChildRowOrder,
	ChildrenList,
	defineFacet,
	deny,
	type FacetHost,
	type FollowAttachment,
	type JsonValue,
	type Line,
	LineOrder,
	LinkableList,
	Locate,
	type ManagedRow,
	ManagedRowOrder,
	ManagedThingsList,
	type OrderedMember,
	type P4Principal,
	type PartyRow,
	PartyRowOrder,
	PeopleList,
	PickerList,
	type PickerRow,
	PickerRowOrder,
	type Reference,
	RootsList,
	type ThingListRow,
	ThingRowOrder,
	ThingsList,
	WhoMay,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { FixtureRows, Fixtures, FixtureValues, fixtureKey } from "./contract.ts";
import { FixtureStore } from "./store.ts";

/** How many rows a list's first page and each `more` take. */
const PAGE = 50;

/** Each list object's rows member in `FixtureRows`, and their order. */
const ROWS = {
	[ThingsList.name]: { member: "things", order: ThingRowOrder },
	[LinkableList.name]: { member: "things", order: ThingRowOrder },
	[ManagedThingsList.name]: { member: "managed", order: ManagedRowOrder },
	[ChildrenList.name]: { member: "children", order: ChildRowOrder },
	[RootsList.name]: { member: "children", order: ChildRowOrder },
	[PeopleList.name]: { member: "parties", order: PartyRowOrder },
	[PickerList.name]: { member: "picker", order: PickerRowOrder },
	[WhoMay.name]: { member: "lines", order: LineOrder },
} as const satisfies Record<string, { member: RowsMember; order: OrderedMember }>;

/** A member of `FixtureRows`. */
type RowsMember = "things" | "managed" | "children" | "parties" | "picker" | "lines";

/** The list objects' rows entry by contract name (a test names one of them). */
const rowsOf = (list: string) => (ROWS as Record<string, (typeof ROWS)[keyof typeof ROWS]>)[list]!;

/** The denial of a caller the test admitted nowhere. */
const DENIED = deny("things fixtures: not admitted", { namespace: "things", key: "notGiven", params: [] });

export default defineFacet((host) => {
	const store = new FixtureStore();
	host.serve(Fixtures, () => ({
		admit: async ({ list, params, caller, admitted }) => {
			store.admitted(fixtureKey(list, params, caller)).set(admitted);
			return null;
		},
		rows: async ({ list, params, caller, rows }) => {
			const { order } = rowsOf(list);
			store.setRows(fixtureKey(list, params, caller), rows as JsonValue[], order);
			return null;
		},
		locate: async ({ params, caller, answer }) => {
			store.located(fixtureKey(Locate.name, params, caller)).set(answer);
			return null;
		},
		ticks: async ({ params, caller, ticks }) => {
			store.ticks(fixtureKey(WhoMay.name, params, caller)).set(ticks);
			return null;
		},
		made: async ({ list, caller }) => store.madeOf(list, caller),
	}));
	host.serve(FixtureRows, ({ key }, self) => {
		// Each member reads the rows the test wrote for `key`, of its own shape (a test writes one list's rows per key).
		const rows = <T extends JsonValue>() =>
			self.ordered<T>(async (follower) => store.rows(key).attach(follower) as FollowAttachment<T[]>);
		return {
			things: rows<ThingListRow>(),
			managed: rows<ManagedRow>(),
			children: rows<ChildRow>(),
			parties: rows<PartyRow>(),
			picker: rows<PickerRow>(),
			lines: rows<Line>(),
		};
	});
	host.serve(FixtureValues, ({ key }, self) => ({
		admitted: self.follow(async (follower) => store.admitted(key).attach(follower)),
		located: self.follow(async (follower) => store.located(key).attach(follower) as never),
		ticks: self.follow(async (follower) => store.ticks(key).attach(follower) as never),
	}));
	// The lists the things layer's World doesn't serve yet (ERNDL-1379's 4a serves the things, managed, linkable and
	// people lists; the children and roots lists come with 4b).
	for (const Type of [ChildrenList, RootsList, PickerList]) serveList(host, Type, store);
	host.serve(
		Locate,
		(params, principal, _admitted, self) => ({
			located: self.get(FixtureValues, { key: fixtureKey(Locate.name, params, callerKey(principal)) }).located,
		}),
		{
			admit: (params, principal, self) =>
				self.derive(
					[self.get(FixtureValues, { key: fixtureKey(Locate.name, params, callerKey(principal)) }).located],
					([answer]) => (answer.kind === "denied" ? DENIED : allow({})),
				),
		},
	);
	host.serve(
		WhoMay,
		(params, principal, _admitted, self) => {
			const key = fixtureKey(WhoMay.name, params, callerKey(principal));
			const lines = self.list("lines", self.get(FixtureRows, { key }).lines, { first: PAGE });
			return {
				ticks: self.get(FixtureValues, { key }).ticks,
				lines: lines.value,
				more: (ctx) => lines.more(ctx),
			};
		},
		{ admit: (params, principal, self) => admitted(self, fixtureKey(WhoMay.name, params, callerKey(principal))) },
	);
});

/** The list objects served from `FixtureRows`. */
type ListObject = typeof ChildrenList | typeof RootsList | typeof PickerList;

/** Serves list object `Type`: the rows a test wrote for its params and caller, paged. */
function serveList(host: FacetHost<P4Principal>, Type: ListObject, store: FixtureStore): void {
	const { member } = rowsOf(Type.name);
	// Every list object has the one shape `list` and `more` (`lists.ts`); served as `ChildrenList`'s, its rows those
	// of its own member (`ROWS`).
	host.serve(
		Type as typeof ChildrenList,
		(params, principal, _admitted, self) => {
			const caller = callerKey(principal);
			store.made(Type.name, caller);
			const key = fixtureKey(Type.name, params, caller);
			const rows = self.get(FixtureRows, { key })[member] as Reference<typeof FixtureRows>["children"];
			const list = self.list("rows", rows, { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{ admit: (params, principal, self) => admitted(self, fixtureKey(Type.name, params, callerKey(principal))) },
	);
}

/** The admission the test set for `key`. */
function admitted(self: AdmitSelf, key: string) {
	return self.derive([self.get(FixtureValues, { key }).admitted], ([yes]) => (yes ? allow({}) : DENIED));
}
