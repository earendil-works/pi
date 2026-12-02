// The things fixtures on the server (a test plugin for `testServer` and `openPage`): the lists the things layer's
// World doesn't serve yet (the children and roots lists, ERNDL-1379's 4b), served from what a test wrote through
// `Fixtures`, per params and caller, as the World will serve them: live (a write splices the rows a window shows),
// paged with `self.list`, admitted by the test's answer for that caller (denied while unset); each list object made is
// counted, so a test sees whether a screen held anew.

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
	type P4Principal,
	RootsList,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { FixtureRows, Fixtures, FixtureValues, fixtureKey } from "./contract.ts";
import { FixtureStore } from "./store.ts";

/** How many rows a list's first page and each `more` take. */
const PAGE = 50;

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
			store.setRows(fixtureKey(list, params, caller), rows as JsonValue[], ChildRowOrder);
			return null;
		},
		made: async ({ list, caller }) => store.madeOf(list, caller),
	}));
	host.serve(FixtureRows, ({ key }, self) => ({
		children: self.ordered<ChildRow>(
			async (follower) => store.rows(key).attach(follower) as FollowAttachment<ChildRow[]>,
		),
	}));
	host.serve(FixtureValues, ({ key }, self) => ({
		admitted: self.follow(async (follower) => store.admitted(key).attach(follower)),
	}));
	for (const Type of [ChildrenList, RootsList]) serveList(host, Type, store);
});

/** The list objects served from `FixtureRows`. */
type ListObject = typeof ChildrenList | typeof RootsList;

/** Serves list object `Type`: the rows a test wrote for its params and caller, paged. */
function serveList(host: FacetHost<P4Principal>, Type: ListObject, store: FixtureStore): void {
	// Both have the one shape `list` and `more` over child rows (`lists.ts`): served as `ChildrenList`'s.
	host.serve(
		Type as typeof ChildrenList,
		(params, principal, _admitted, self) => {
			const caller = callerKey(principal);
			store.made(Type.name, caller);
			const rows = self.get(FixtureRows, { key: fixtureKey(Type.name, params, caller) }).children;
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
