// The things fixtures' contracts (a test plugin for `testServer` and `openPage`): `Fixtures`, what a test writes the
// lists the things layer's World doesn't serve yet (the children and roots lists, ERNDL-1379's 4b) with, per list
// object, params (`view` left out: every screen gets them) and caller, and how many list objects it made; and the
// local objects the fixtures' list objects read (`FixtureRows`, `FixtureValues`). Product code never sees them.

import { arr, bool, ChildRowOrder, int, local, map, method, obj, str, union, unknown } from "@earendil-works/p4/v1";

/** A list object's params as a test names them (`view` left out). */
const Params = map(union([str(), bool()]));

/** What a test sets, for list object `list` (its contract's name) with `params`, as `caller` (`callerKey`) sees it. */
const For = { list: str(), params: Params, caller: str() };

/** What a test writes (server code only: `server.host.root`). */
export const Fixtures = local("things-fixtures.fixtures", {
	version: 1,
	params: {},
	members: {
		/** Whether `caller` is admitted (unset: denied). */
		admit: method(obj({ ...For, admitted: bool() })),
		/** The rows `caller` sees, in any order: the fixtures sort them, and splice. */
		rows: method(obj({ ...For, rows: arr(unknown()) })),
		/** How many objects of list object `list` the server made for `caller` so far (every screen's, every view's). */
		made: method(obj({ list: str(), caller: str() }), int()),
	},
});

/** The rows of one list object, params and caller (`key`), sorted as the World sorts them. */
export const FixtureRows = local("things-fixtures.rows", {
	version: 1,
	params: { key: str() },
	members: { children: ChildRowOrder },
});

/** The admission of one list object, params and caller (`key`). */
export const FixtureValues = local("things-fixtures.values", {
	version: 1,
	params: { key: str() },
	members: { admitted: bool() },
});

/** The key of what a test set for `list` with `params` as `caller`: `view` left out, the params by name. */
export function fixtureKey(list: string, params: Readonly<Record<string, unknown>>, caller: string): string {
	const named = Object.entries(params)
		.filter(([name]) => name !== "view")
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
	return JSON.stringify([list, named, caller]);
}
