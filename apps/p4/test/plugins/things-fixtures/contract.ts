// The things fixtures' contracts (a test plugin for `testServer` and `openPage`): `Fixtures`, what a test writes the
// things layer's lists and keyed reads with, per list object, params (`view` left out: every screen gets them) and
// caller, and how many list objects it made; and the local objects the fixtures' list objects read (`FixtureRows`, `FixtureValues`). Product code never
// sees them: the things layer's World serves these lists in a Pi (ERNDL-1379).

import {
	arr,
	bool,
	ChildRowOrder,
	Column,
	int,
	LineOrder,
	LocateAnswer,
	local,
	ManagedRowOrder,
	map,
	method,
	obj,
	PartyRowOrder,
	PickerRowOrder,
	str,
	ThingRowOrder,
	union,
	unknown,
} from "@earendil-works/p4/v1";

/** A list object's params as a test names them (`view` left out). */
const Params = map(union([str(), bool()]));

/** What a test sets, for list object `list` (its contract's name) with `params`, as `caller` (`callerKey`) sees it. */
const For = { list: str(), params: Params, caller: str() };

/** What a test writes (server code only: `server.host.root`). */
export const Fixtures = local("things-fixtures.fixtures", {
	version: 1,
	params: {},
	members: {
		/** Whether `caller` is admitted (unset: denied); `Locate`'s admission is its answer's instead. */
		admit: method(obj({ ...For, admitted: bool() })),
		/** The rows `caller` sees (a list's, or `WhoMay`'s lines), in any order: the fixtures sort them, and splice. */
		rows: method(obj({ ...For, rows: arr(unknown()) })),
		/** What `Locate` answers `caller` (unset: denied). */
		locate: method(obj({ ...For, answer: LocateAnswer })),
		/** `WhoMay`'s columns for `caller`. */
		ticks: method(obj({ ...For, ticks: arr(Column) })),
		/** How many objects of list object `list` the server made for `caller` so far (every screen's, every view's). */
		made: method(obj({ list: str(), caller: str() }), int()),
	},
});

/** The rows of one list object, params and caller (`key`), one member per row shape, sorted as the World sorts them. */
export const FixtureRows = local("things-fixtures.rows", {
	version: 1,
	params: { key: str() },
	members: {
		things: ThingRowOrder,
		managed: ManagedRowOrder,
		children: ChildRowOrder,
		parties: PartyRowOrder,
		picker: PickerRowOrder,
		lines: LineOrder,
	},
});

/** The admission and keyed values of one list object, params and caller (`key`). */
export const FixtureValues = local("things-fixtures.values", {
	version: 1,
	params: { key: str() },
	members: { admitted: bool(), located: LocateAnswer, ticks: arr(Column) },
});

/** The key of what a test set for `list` with `params` as `caller`: `view` left out, the params by name. */
export function fixtureKey(list: string, params: Readonly<Record<string, unknown>>, caller: string): string {
	const named = Object.entries(params)
		.filter(([name]) => name !== "view")
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
	return JSON.stringify([list, named, caller]);
}
