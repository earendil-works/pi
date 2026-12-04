// The rail's arrangement rules (`tab-state.ts`): new sessions are open tabs first, a closed session stays closed until
// reopened, a gone session is no tab, a workspace is a tab only once opened, a move lands before or after its target,
// and what storage holds is read back as an arrangement or not at all.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	type Arrangement,
	closedTab,
	EMPTY,
	movedTab,
	openedTab,
	parseArrangement,
	shownOf,
	type Tab,
	tabKey,
} from "../tab-state.ts";

const s = (id: string): Tab => ({ kind: "session", id });
const w = (id: string): Tab => ({ kind: "workspace", id });
const keys = (tabs: readonly Tab[]) => tabs.map(tabKey);

describe("what the rail shows", () => {
	it("shows sessions not in the stored order first, then the order, a gone session not at all", () => {
		const stored: Arrangement = { order: ["s:b", "w:x", "s:gone"], closed: [], grouped: false };
		assert.deepEqual(keys(shownOf(stored, ["c", "b"]).open), ["s:c", "s:b", "w:x"]);
	});

	it("keeps a closed session out of the tabs and lists it among the closed, the latest first", () => {
		const shown = shownOf(EMPTY, ["a", "b"]);
		const once = closedTab(EMPTY, shown, s("a"));
		const twice = closedTab(once, shownOf(once, ["a", "b"]), s("b"));
		const now = shownOf(twice, ["a", "b"]);
		assert.deepEqual(keys(now.open), []);
		assert.deepEqual(now.closed, ["b", "a"]);
	});
});

describe("opening, closing and moving", () => {
	it("reopens a closed session at the top and leaves an open tab where it is", () => {
		const closed = closedTab(EMPTY, shownOf(EMPTY, ["a", "b"]), s("b"));
		const reopened = openedTab(closed, shownOf(closed, ["a", "b"]), s("b"));
		assert.deepEqual(keys(shownOf(reopened, ["a", "b"]).open), ["s:b", "s:a"]);
		assert.equal(openedTab(reopened, shownOf(reopened, ["a", "b"]), s("a")), reopened);
	});

	it("makes a workspace a tab only once opened, and closing it leaves no closed session", () => {
		const opened = openedTab(EMPTY, shownOf(EMPTY, ["a"]), w("x"));
		assert.deepEqual(keys(shownOf(opened, ["a"]).open), ["w:x", "s:a"]);
		const closed = closedTab(opened, shownOf(opened, ["a"]), w("x"));
		assert.deepEqual(keys(shownOf(closed, ["a"]).open), ["s:a"]);
		assert.deepEqual(closed.closed, []);
	});

	it("moves a tab before or after another, and not at all onto one outside the order", () => {
		const sessions = ["a", "b", "c"];
		const after = movedTab(EMPTY, shownOf(EMPTY, sessions), s("a"), s("c"), true);
		assert.deepEqual(keys(shownOf(after, sessions).open), ["s:b", "s:c", "s:a"]);
		const before = movedTab(after, shownOf(after, sessions), s("a"), s("b"), false);
		assert.deepEqual(keys(shownOf(before, sessions).open), ["s:a", "s:b", "s:c"]);
		assert.equal(movedTab(before, shownOf(before, sessions), s("a"), s("nowhere"), false), before);
	});
});

describe("what storage holds", () => {
	it("reads back an arrangement, dropping what is no text, and refuses anything else", () => {
		assert.deepEqual(parseArrangement({ order: ["s:a", 3], closed: [], grouped: true }), {
			order: ["s:a"],
			closed: [],
			grouped: true,
		});
		assert.deepEqual(parseArrangement({ order: [], closed: [] }), EMPTY);
		assert.equal(parseArrangement({ order: "s:a", closed: [] }), undefined);
		assert.equal(parseArrangement(null), undefined);
	});
});
