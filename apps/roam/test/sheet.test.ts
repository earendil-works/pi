// The sheet coordinator (`src/api/v1/web/sheet.ts`) on a recorded window (`RecordedWindow`): the open sheets are
// one history entry. The first sheet pushes the stack's entry and shows once that push was made, a sheet above pushes
// nothing; an inner sheet's close closes only it and moves nothing, the last one's close hides it and goes back to the
// entry under the stack; Back off the stack's entry closes the whole stack; `close()` closes its owner's topmost sheet
// and those above it; a navigation with sheets open replaces the stack's entry at any depth (previous, A, B, no
// traversal); a stack's entry with no stack open is passed in the person's direction: Forward onto it, or a forward
// traversal loading a document on it, goes on to the entry after it (the last entry: under it), Back from a later page
// or a reload to the entry under it; the page's start
// keys the entry it settles on (under a keyed stack's entry, the base; an entry with its key gets no write); a state
// update or a redirect on the open stack's entry keeps the stack, and on a stack's entry left repairs nothing; a
// redirect while an inner sheet closes leaves the base alone; an open asked during a stack's close waits for its commit
// and shows on its own push, a state update meanwhile showing nothing; ids are their owner's; a second tap while the
// first push waits opens nothing, Back meanwhile drops it; a close while the first sheet waits leaves no entry;
// `release()` closes all of an owner's sheets and one waiting; an opener is told once when its sheet ended (closed,
// Back, a navigation, cancelled, ignored), and only once the operation ended: a navigation it asks follows the close,
// an open it asks is kept; its callback, and a waiting opening's, is held no longer than its sheet; a close tells only
// the closed sheets; callbacks closing the next sheet five deep each see the operation before; each callback on its
// own; an operation that threw leaves later callbacks coming; the person's Back during a stack's close leaves nothing
// shown and nothing moving later, a reload in it goes to the base; a navigation asked during a stack's close goes after
// it, from the base entry, and one over a first sheet still waiting ends it. In a browser, on the navigation probe
// (`test/plugins/navigation-probe/`), at the phone's and the desktop's width: `useSheet` with `SheetFrame` (a modal wide, a
// full-screen drawer narrow), two components with one id, an inner close, Back closing the stack, Forward, the close
// button, Escape, a reload on a stack's entry and a navigation from a sheet on the real history; an address replaced in
// place while a sheet is open keeps the stack's entry, so a reload still returns to its base. Inside a stack's close (a
// step asked in the same task as the close): two replaces land in the order asked, an owner unmounted with two sheets
// leaves the stack's entry, a navigation from the lower sheet takes the stack's entry, a navigation over a waiting
// open, a reload while pushes wait forgets them, both of two pushes are made, a state update while a sheet waits to
// reopen is not its push; a state update or a redirect on a live nested stack leaves both sheets open. Gone by
// construction since the stack is one entry, each still asked here where it can be: a state update taken for a sheet's
// push, a redirect during an inner close making the pick replace the base, a stale entry of the same id taking a
// waiting reopen, a deeper stack going back then pushing. Only the history owner touches navigation (target §21): no
// case here cancels or refuses a move. The person's own moves on the real history besides: a close with a navigation or
// an open waiting, then Back and Forward or a reload; an owner unmounted with both sheets; an address typed while a
// sheet is open, then Back and Forward reaching it; a forward jump from the history menu, from the same document or
// another, reaching the page after a stack's entry left behind; another site's page after it, out of Forward's reach
// (target §21's limit) but in the history menu's; a reload while Forward passes a stack's entry going to its base.

import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	PHONE,
	SHOTS,
} from "@earendil-works/pi-roam/v1/testing";
import { RecordedWindow, turn } from "../src/api/v1/testing/page/recorded-window.ts";
import { historyOf } from "../src/api/v1/web/page-history.ts";
import { startHistoryOf } from "../src/api/v1/web/route.ts";
import { SHEET_STATE, SheetCoordinator, sheetsOf } from "../src/api/v1/web/sheet.ts";
import { HOLD_TRAVERSALS, TRACK_TRAVERSALS, TRAVERSALS_SETTLED, WITHHOLD_TRAVERSALS } from "./held-traversals.ts";
import { collected, eventually } from "./until.ts";

/** A recorded window on `urls` (the last current) with its coordinator. */
function sheetsOn(urls: readonly string[]): { readonly window: RecordedWindow; readonly sheets: SheetCoordinator } {
	const window = new RecordedWindow(urls.map((url) => ({ url })));
	return { window, sheets: sheetsOf(window) };
}

/** Opens `key`: shown in the same call (the stack's push made at once, or above an open stack). */
function opened(sheets: SheetCoordinator, key: string): void {
	sheets.open(key);
	assert.equal(sheets.isOpen(key), true, key);
}

/** Lets the owner's traversals land, a few rounds over. */
async function drained(): Promise<void> {
	for (let round = 0; round < 6; round++) await turn();
}

/** Runs `fn` with `console.error` collected (the owner's reports), restored however it ends. */
async function reporting(fn: (reported: unknown[]) => Promise<void> | void): Promise<void> {
	const reported: unknown[] = [];
	const error = console.error;
	console.error = (...args: unknown[]) => reported.push(args[0]);
	try {
		await fn(reported);
	} finally {
		console.error = error;
	}
}

const traversals = (window: RecordedWindow) => window.calls.filter((call) => call.startsWith("traverseTo")).length;

/** A navigation, as `navigate` makes it. */
const go = (window: RecordedWindow, url: string) => historyOf(window).push(url, () => ({}));

describe("a stack of sheets in one history entry", () => {
	it("the first sheet pushes the stack's entry and shows once it was made; a sheet above pushes nothing", () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		opened(sheets, "p:confirm");
		assert.deepEqual([window.entries.length, window.onStack()], [2, true]);
		opened(sheets, "q:picker");
		assert.deepEqual(
			[sheets.stack, window.entries.length, window.calls],
			[["p:confirm", "q:picker"], 2, ["pushState"]],
		);
	});

	it("an inner sheet's close closes only it and moves nothing; the last one's close goes back under the stack", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		opened(sheets, "p:confirm");
		opened(sheets, "q:picker");
		sheets.close("q");
		assert.deepEqual([sheets.stack, traversals(window)], [["p:confirm"], 0], "the inner close: memory only");
		sheets.close("p");
		assert.deepEqual(
			[sheets.stack, window.calls],
			[[], ["pushState", "traverseTo e0"]],
			"hidden, and gone back, at once",
		);
		await drained();
		assert.deepEqual([window.index, window.onStack(), sheets.stack], [0, false, []]);
	});

	it("Back off the stack's entry closes the whole stack, each opener told once", () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		const ended: string[] = [];
		sheets.open("p:confirm", () => ended.push("confirm"));
		sheets.open("q:picker", () => ended.push("picker"));
		window.traverse(-1);
		assert.deepEqual([sheets.stack, ended], [[], ["confirm", "picker"]]);
	});

	it("close() closes its owner's topmost sheet and every sheet above it", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		opened(sheets, "p:add");
		opened(sheets, "q:confirm");
		opened(sheets, "p:over");
		sheets.close("p");
		assert.deepEqual(sheets.stack, ["p:add", "q:confirm"]);
		sheets.close("p");
		sheets.close("q");
		await drained();
		assert.deepEqual([sheets.stack, traversals(window)], [[], 1], "one traversal, however many closes ask it");
		sheets.close("p");
		assert.equal(traversals(window), 1, "nothing open: nothing to close");
	});

	// Mario on his phone, ERNDL-1271: Chrome counts a push after a page-made Back as made without a tap.
	it("a navigation with sheets open replaces the stack's entry, at any depth: previous, A, B, with no traversal", () => {
		for (const depth of [1, 2]) {
			const { window, sheets } = sheetsOn(["/w/previous", "/w/a"]);
			const ended: string[] = [];
			sheets.open("p:confirm", () => ended.push("confirm"));
			if (depth === 2) sheets.open("q:picker", () => ended.push("picker"));
			go(window, "/w/b");
			assert.deepEqual(
				[window.urls(), window.index, window.onStack(), sheets.stack, ended.length, traversals(window)],
				[["/w/previous", "/w/a", "/w/b"], 2, false, [], depth, 0],
				`depth ${depth}`,
			);
			window.traverse(-1);
			assert.deepEqual([window.url, window.onStack()], ["/w/a", false], "Back is the page the navigation left");
		}
	});

	// Mario, "really hard to understand the back stack": a pick in the drawer of the place shown, or a link to the screen under the sheet, made a second entry.
	it("a navigation from a sheet to the page under it closes the stack: no new entry, the opener told", async () => {
		const { window, sheets } = sheetsOn(["/w/previous", "/w/a"]);
		const ended: string[] = [];
		sheets.open("p:drawer", () => ended.push("drawer"));
		go(window, "/w/a");
		await turn();
		assert.deepEqual(
			[window.urls(), window.index, window.onStack(), sheets.stack, ended],
			[["/w/previous", "/w/a", "/w/a"], 1, false, [], ["drawer"]],
		);
	});

	it("reactivating the screen under a sheet renews the base entry after the stack closes", async () => {
		const { window, sheets } = sheetsOn(["/w/previous", "/w/a"]);
		opened(sheets, "p:drawer");
		historyOf(window).push("/w/a", () => ({ visit: "new" }), true);
		await turn();
		assert.deepEqual(
			[window.index, window.history.state, sheets.stack, window.calls],
			[1, { visit: "new" }, [], ["pushState", "traverseTo e1", "replaceState"]],
			"the base entry gets the new visit after the traversal",
		);
		window.traverse(-1);
		assert.equal(window.url, "/w/previous");
	});

	it("Forward or a reload onto a stack's entry with no stack open goes back to the entry under it", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		opened(sheets, "p:places");
		opened(sheets, "q:over");
		window.traverse(-1);
		window.traverse(1);
		await drained();
		assert.deepEqual([window.index, window.onStack(), sheets.stack], [0, false, []], "Forward");
		const marked = { view: "kept", [SHEET_STATE]: { base: "e1" } };
		const reloaded = new RecordedWindow([
			{ url: "/w/previous" },
			{ url: "/w/a", state: { view: "kept" } },
			{ url: "/w/a", state: marked },
		]);
		const fresh = sheetsOf(reloaded);
		await drained();
		assert.deepEqual([reloaded.index, reloaded.url, fresh.stack], [1, "/w/a", []], "a reload");
	});

	// Astra, ERNDL-1271 follow-up round 3: the keyed stack's entry hid an unkeyed base from the startup's keying.
	it("the page's start keys the entry it settles on: under a keyed stack's entry, the base; an entry with its key, no write", async () => {
		const window = new RecordedWindow([
			{ url: "/w/a", state: {} },
			{ url: "/w/a", state: { roamEntry: "kept", [SHEET_STATE]: { base: "e0" } } },
		]);
		startHistoryOf(window);
		await drained();
		assert.deepEqual(
			[window.index, typeof (window.history.state as { roamEntry?: unknown }).roamEntry],
			[0, "string"],
		);
		const keyed = new RecordedWindow([{ url: "/w/a", state: { roamEntry: "k0" } }]);
		startHistoryOf(keyed);
		await drained();
		assert.deepEqual(keyed.calls, [], "no write");
	});

	// Astra, ERNDL-1271 follow-up round 5: Forward onto a stack's entry left behind was sent back, so the page after it
	// could not be reached.
	it("Forward onto a stack's entry left behind goes on to the page after it; the last entry, to its base", async () => {
		const window = new RecordedWindow(
			[{ url: "/w/a" }, { url: "/w/a", state: { [SHEET_STATE]: { base: "e0" } } }, { url: "/w/b" }],
			0,
		);
		const sheets = sheetsOf(window);
		window.traverse(1);
		await drained();
		assert.deepEqual([window.index, window.url, sheets.stack], [2, "/w/b", []], "Forward reaches /w/b, passed once");
		window.traverse(-1);
		await drained();
		assert.deepEqual([window.index, window.url], [0, "/w/a"], "Back onto it: to its base");
	});

	// Astra, ERNDL-1271 follow-up round 6: a forward history-menu jump from another document loads the stack's entry
	// afresh, and its start went back to the base.
	it("a document loaded on a stack's entry by a forward traversal goes on to the page after it; any other load, to its base", async () => {
		const entries = [
			{ url: "/w/x" },
			{ url: "/w/a" },
			{ url: "/w/a", state: { [SHEET_STATE]: { base: "e1" } } },
			{ url: "/w/b" },
		];
		const loads = [
			{ activation: { from: { index: 0 } }, url: "/w/b", case: "a forward jump" },
			{ activation: { from: { index: 3 } }, url: "/w/a", case: "Back" },
			{ activation: { from: null }, url: "/w/a", case: "from another site" },
			{ activation: { from: { index: 2 } }, url: "/w/a", case: "a reload" },
			{ activation: null, url: "/w/a", case: "no activation" },
		];
		for (const load of loads) {
			const window = new RecordedWindow(entries, 2, load.activation);
			const sheets = sheetsOf(window);
			await drained();
			assert.deepEqual([window.url, window.onStack(), sheets.stack], [load.url, false, []], load.case);
		}
		const last = new RecordedWindow(entries.slice(0, 3), 2, { from: { index: 0 } });
		sheetsOf(last);
		await drained();
		assert.deepEqual([last.index, last.url], [1, "/w/a"], "a forward jump onto the last entry: to its base");
	});

	it("Back from a later page onto a stack's entry left behind goes on to the entry under it", async () => {
		const window = new RecordedWindow([
			{ url: "/w/a" },
			{ url: "/w/a", state: { [SHEET_STATE]: { base: "e0" } } },
			{ url: "/w/b" },
		]);
		const sheets = sheetsOf(window);
		window.traverse(-1);
		await drained();
		assert.deepEqual([window.index, window.onStack(), sheets.stack], [0, false, []]);
	});

	// Astra, ERNDL-1271 follow-up round 2: `navigation.updateCurrentEntry` was taken for a sheet's push.
	it("a state update or a redirect on the open stack's entry keeps the stack; on a stack's entry left, they repair nothing", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		opened(sheets, "p:places");
		window.updateNavigationState();
		historyOf(window).replace((_here, state) => ({ url: "/w/a?canonical", state: { ...(state as object) } }));
		assert.deepEqual([sheets.stack, window.url, window.onStack()], [["p:places"], "/w/a?canonical", true]);
		sheets.close("p");
		window.updateNavigationState();
		await drained();
		assert.deepEqual([traversals(window), window.index, sheets.stack], [1, 0, []]);
	});

	// Astra, ERNDL-1271 follow-up round 1: a redirect during the upper close made the lower sheet's pick replace the
	// base.
	it("a redirect while an inner sheet closes leaves the base alone: the pick takes the stack's entry", async () => {
		const { window, sheets } = sheetsOn(["/w/previous", "/w/a"]);
		opened(sheets, "p:lower");
		opened(sheets, "q:upper");
		sheets.close("q");
		historyOf(window).replace((_here, state) => ({ url: "/w/a?canonical", state: { ...(state as object) } }));
		go(window, "/w/b");
		await drained();
		assert.deepEqual(
			[window.urls(), window.index, sheets.stack, traversals(window)],
			[["/w/previous", "/w/a", "/w/b"], 2, [], 0],
		);
	});

	// Astra, ERNDL-1271 follow-up rounds 1 and 2: a landing on an older entry, or a state update, took a waiting reopen.
	it("an open asked during a stack's close waits for its commit and shows on its own push; a state update meanwhile shows nothing", async () => {
		const { window, sheets } = sheetsOn(["/w/previous", "/w/a"]);
		opened(sheets, "a:lower");
		opened(sheets, "b:upper");
		sheets.close("b");
		sheets.close("a");
		let ended = 0;
		sheets.open("a:lower", () => {
			ended += 1;
		});
		window.updateNavigationState();
		const pushes = () => window.calls.filter((call) => call === "pushState").length;
		assert.equal(pushes(), 1, "not on a state update: its push still waits");
		await drained();
		assert.deepEqual([sheets.stack, window.index, window.onStack(), ended, pushes()], [["a:lower"], 2, true, 0, 2]);
	});

	it("keys sheets by owner: two owners with one id open apart; an open id opened again pushes nothing", () => {
		const window = new RecordedWindow([{ url: "/w/a", state: { view: "kept" } }]);
		const sheets = sheetsOf(window);
		opened(sheets, "r1:new-session");
		sheets.open("r1:new-session");
		assert.equal(window.entries.length, 2);
		assert.equal(sheets.isOpen("r2:new-session"), false);
		assert.deepEqual(window.history.state, { view: "kept", [SHEET_STATE]: { base: "e0" } });
	});

	// Astra, ERNDL-1271 polish round 1: a second tap queued a second open, which Back then replayed.
	it("a second tap while the first sheet's push waits opens nothing; Back meanwhile drops it, its opener told", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		opened(sheets, "o:first");
		sheets.close("o");
		const ended: string[] = [];
		sheets.open("p:places", () => ended.push("places"));
		sheets.open("p:places");
		sheets.open("q:other", () => ended.push("other"));
		window.traverse(-1);
		await drained();
		assert.deepEqual([sheets.stack, window.index, ended], [[], 0, ["other", "places"]]);
	});

	// Opus, ERNDL-1271 polish round 1: a close in the open's wait (an unmount's) left the entry.
	it("a close while the first sheet waits to open leaves no sheet and no entry", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		opened(sheets, "p:first");
		sheets.close("p");
		sheets.open("q:add");
		sheets.close("q");
		await drained();
		assert.deepEqual([sheets.stack, window.index, window.entries.length], [[], 0, 2]);
	});

	// Astra, ERNDL-1271 polish round 2: an owner unmounted with two sheets left a dead entry.
	it("release() closes all of an owner's sheets from its lowest, and one waiting; close() one", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		opened(sheets, "p:same");
		opened(sheets, "p:over");
		sheets.close("p");
		assert.deepEqual(sheets.stack, ["p:same"], "close(): the topmost only");
		opened(sheets, "q:mid");
		opened(sheets, "p:over");
		sheets.release("p");
		await drained();
		assert.deepEqual([sheets.stack, window.index], [[], 0]);
		opened(sheets, "r:x");
		sheets.close("r");
		sheets.open("p:waiting");
		sheets.release("p");
		await drained();
		assert.deepEqual([sheets.stack, window.index, window.entries.length], [[], 0, 2]);
	});

	// Astra, ERNDL-1271 polish rounds 2 and 3: a dialog cancelled or ignored before it showed kept its trigger dead.
	it("tells an opener once when its sheet ended: closed, Back, a navigation, cancelled, ignored", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		const ended: string[] = [];
		const open = (key: string) => sheets.open(key, () => ended.push(key));
		open("p:closed");
		sheets.close("p");
		await drained();
		open("q:back");
		window.traverse(-1);
		open("r:navigated");
		go(window, "/w/b");
		opened(sheets, "s:x");
		sheets.close("s");
		open("t:cancelled");
		open("u:ignored");
		open("t:cancelled");
		sheets.close("t");
		await drained();
		assert.deepEqual(ended, ["p:closed", "q:back", "r:navigated", "u:ignored", "t:cancelled"]);
	});

	// Astra, ERNDL-1271 polish round 4: a callback ran while its operation was mid-update.
	it("calls an opener back once the operation ended: a navigation it asks follows the close", async () => {
		const { window, sheets } = sheetsOn(["/prev", "/base"]);
		let ended = 0;
		sheets.open("p:1", () => {
			ended += 1;
			go(window, "/selected");
		});
		sheets.close("p");
		await drained();
		assert.deepEqual(
			[ended, window.url, window.urls(), sheets.stack],
			[1, "/selected", ["/prev", "/base", "/selected"], []],
		);
	});

	// Astra, ERNDL-1271 polish round 4: an open asked by a dropped opener was erased.
	it("keeps an open asked by the opener of an open the person's Back dropped; a later tap opens", async () => {
		const { window, sheets } = sheetsOn(["/prev", "/base"]);
		let first = 0;
		opened(sheets, "o:x");
		sheets.close("o");
		sheets.open("p:first", () => {
			first += 1;
			sheets.open("p:next");
		});
		window.traverse(-1);
		await drained();
		assert.deepEqual([first, sheets.isOpen("p:next")], [1, true]);
		sheets.release("p");
		await drained();
		sheets.open("q:usable");
		assert.equal(sheets.isOpen("q:usable"), true);
	});

	it("holds an opener's callback no longer than its sheet: released, it can be collected", async () => {
		const { sheets } = sheetsOn(["/prev", "/base"]);
		const start = () => {
			const owner = { ended: 0 };
			sheets.open("p:1", () => {
				owner.ended += 1;
			});
			sheets.release("p");
			return new WeakRef(owner);
		};
		const ref = start();
		await drained();
		assert.ok(await collected([ref]), "the released opener's callback outlives its sheet");
	});

	// Astra, ERNDL-1271 follow-up round 3 (a control): a released waiting opening's callback, with the page alive.
	it("holds a waiting first sheet's callback no longer than its opening, the coordinator alive", async () => {
		const { sheets } = sheetsOn(["/p"]);
		opened(sheets, "old:one");
		sheets.close("old");
		let ended = 0;
		const capture = () => {
			const owner = { n: 0 };
			sheets.open("wait:two", () => {
				owner.n += 1;
				ended += 1;
			});
			sheets.release("wait");
			return new WeakRef(owner);
		};
		const ref = capture();
		await turn();
		assert.ok(await collected([ref]), "the released opening's callback outlives it");
		await drained();
		assert.equal(ended, 1);
		opened(sheets, "third:yes");
	});

	it("tells only the closed sheets: one close at depth 32 compares nothing of the stack kept", async () => {
		const { sheets } = sheetsOn(["/prev", "/base"]);
		let ended = 0;
		for (let i = 0; i < 32; i++)
			sheets.open(`p${i}:s`, () => {
				ended += 1;
			});
		const includes = Array.prototype.includes;
		const filter = Array.prototype.filter;
		let scans = 0;
		Array.prototype.includes = function (...args) {
			scans += this.length;
			return includes.apply(this, args);
		};
		Array.prototype.filter = function (this: unknown[], ...args: Parameters<typeof filter>) {
			scans += this.length;
			return filter.apply(this, args);
		} as typeof filter;
		try {
			sheets.close("p31");
		} finally {
			Array.prototype.includes = includes;
			Array.prototype.filter = filter;
		}
		await drained();
		assert.deepEqual([sheets.stack.length, ended, scans], [31, 1, 0]);
	});

	// Astra, ERNDL-1271 polish round 5: a navigation over a sheet still waiting went back to the page before.
	it("a navigation over a first sheet still waiting ends it and goes back nowhere more", async () => {
		const { window, sheets } = sheetsOn(["/prev", "/a"]);
		opened(sheets, "p:old");
		sheets.close("p");
		let ended = 0;
		sheets.open("p:unshown", () => {
			ended += 1;
		});
		go(window, "/c");
		await drained();
		assert.deepEqual(
			[ended, window.url, window.urls(), sheets.stack, traversals(window)],
			[1, "/c", ["/prev", "/a", "/c"], [], 1],
		);
	});

	it("callbacks closing the next sheet, five deep, each see the operation before applied", async () => {
		const { window, sheets } = sheetsOn(["/prev", "/a"]);
		const seen: number[] = [];
		for (let i = 0; i < 5; i++)
			sheets.open(`p${i}:s`, () => {
				seen.push(sheets.stack.length);
				if (i > 0) sheets.close(`p${i - 1}`);
				else go(window, "/done");
			});
		sheets.close("p4");
		await drained();
		assert.deepEqual([seen, window.urls(), sheets.stack], [[4, 3, 2, 1, 0], ["/prev", "/a", "/done"], []]);
	});

	// Astra and Opus, ERNDL-1271 polish round 5: a throwing callback lost the ones after it.
	it("calls each callback on its own: a throwing opener or subscriber is reported, the others are still called", async () => {
		await reporting(async (reported) => {
			const { window, sheets } = sheetsOn(["/prev", "/a"]);
			const called: string[] = [];
			sheets.open("a:s", () => {
				called.push("a");
				throw new Error("an opener failed");
			});
			sheets.open("b:s", () => called.push("b"));
			sheets.subscribe(() => {
				called.push("subscriber 1");
				throw new Error("a subscriber failed");
			});
			sheets.subscribe(() => called.push("subscriber 2"));
			go(window, "/done");
			await drained();
			assert.deepEqual(
				[called, sheets.stack, window.url, reported.length],
				[["subscriber 1", "subscriber 2", "a", "b"], [], "/done", 2],
			);
		});
	});

	// Astra and Opus, ERNDL-1271 polish round 5: an operation that threw left the depth raised.
	it("goes on after an operation threw: its error is the caller's, later callbacks still come", async () => {
		const { window, sheets } = sheetsOn(["/prev", "/a"]);
		const failed = new Error("an entry's state could not be made");
		assert.throws(
			() =>
				historyOf(window).replace(() => {
					throw failed;
				}),
			(error) => error === failed,
		);
		let changes = 0;
		let ended = 0;
		sheets.subscribe(() => {
			changes += 1;
		});
		sheets.open("p:s", () => {
			ended += 1;
		});
		const shown = sheets.isOpen("p:s");
		sheets.close("p");
		await drained();
		assert.deepEqual([shown, changes, ended, window.onStack()], [true, 2, 1, false]);
	});

	it("Back during a stack's close leaves nothing shown and no traversal after it; a reload in it goes to the base", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		opened(sheets, "p:places");
		sheets.close("p");
		window.traverse(-1);
		await drained();
		assert.deepEqual([sheets.stack, window.index, traversals(window)], [[], 0, 1]);
		window.traverse(1);
		await drained();
		assert.deepEqual([sheets.stack, window.index], [[], 0], "Forward onto that entry: back to its base");
		opened(sheets, "p:places");
		sheets.close("p");
		const reloaded = new SheetCoordinator(window);
		await drained();
		assert.deepEqual([reloaded.stack, window.onStack()], [[], false]);
	});

	// Astra, ERNDL-1271 polish round 1: a click during a close was popped by the close's delayed go.
	it("a navigation asked during a stack's close goes after it, from the base entry: no entry left behind", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		opened(sheets, "p:places");
		sheets.close("p");
		go(window, "/w/a/child");
		await drained();
		assert.deepEqual([window.urls(), window.index, sheets.stack], [["/w/a", "/w/a/child"], 1, []]);
	});
});

describe("each window's coordinator", () => {
	// Opus's round-1 nit: a GC test per cache.
	it("is one per window, and goes with its window", async () => {
		let window: RecordedWindow | undefined = new RecordedWindow([{ url: "/a" }]);
		assert.equal(sheetsOf(window), sheetsOf(window));
		const refs = [new WeakRef(window), new WeakRef(sheetsOf(window))];
		window = undefined;
		assert.ok(await collected(refs), "the coordinator outlives its window");
	});
});

describe("sheets on the page", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "drawer" : "modal";
		it(`open and close through the history (${form})`, async () => {
			const page = await openPage(
				{
					plugins: ["test/plugins/navigation-probe"],
					leaveOut: ["chrome"],
					as: { kind: "person", person: ids.person("anna"), name: "Anna" },
					viewport,
				},
				context,
			);
			const { browser } = page;
			const shown = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;
			const gone = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) === null`;
			try {
				await page.open("/w/pi?probe=sheets");
				const base = (await browser.history()).index;
				// Two components with one id: only the one asked opens.
				await browser.click(`[data-owner="a"] [data-open]`);
				await browser.wait(shown(`[data-sheet="a"]`));
				assert.equal(await browser.evaluate(gone(`[data-sheet="b"]`)), true);
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-sheet-frame]").dataset.sheetFrame`),
					form,
				);
				await browser.settled(`[data-sheet-frame]`);
				await browser.screenshot(join(SHOTS, `sheet-${form}.png`));
				// Nested: one entry for both; the inner close closes only it; Back closes the whole stack; Forward reopens
				// nothing.
				await browser.click(`[data-sheet="a"] [data-open-over]`);
				await browser.wait(shown(`[data-sheet-over="a"]`));
				assert.equal((await browser.history()).index, base + 1, "the stack is one entry");
				await browser.settled(`[data-sheet-frame]:has([data-sheet-over])`);
				await browser.click(`[data-sheet-frame]:has([data-sheet-over]) [data-sheet-close]`);
				await browser.wait(gone(`[data-sheet-over="a"]`));
				assert.deepEqual(
					[await browser.evaluate(shown(`[data-sheet="a"]`)), (await browser.history()).index],
					[true, base + 1],
				);
				await browser.click(`[data-sheet="a"] [data-open-over]`);
				await browser.wait(shown(`[data-sheet-over="a"]`));
				await browser.back();
				await browser.wait(`${gone(`[data-sheet-over="a"]`)} && ${gone(`[data-sheet="a"]`)}`);
				await browser.forward();
				await eventually(
					async () => (await browser.history()).index,
					(index) => index === base,
				);
				assert.equal(await browser.evaluate(gone(`[data-sheet="a"]`)), true);
				// The close button and Escape go back over the sheet's entry.
				await browser.click(`[data-owner="a"] [data-open]`);
				await browser.wait(shown(`[data-sheet="a"]`));
				await browser.settled(`[data-sheet-frame]`);
				await browser.click(`[data-sheet-close]`);
				await browser.wait(gone(`[data-sheet="a"]`));
				await eventually(
					async () => (await browser.history()).index,
					(index) => index === base,
				);
				await browser.click(`[data-owner="b"] [data-open]`);
				await browser.wait(shown(`[data-sheet="b"]`));
				await browser.settled(`[data-sheet-frame]`);
				await browser.escape();
				await browser.wait(gone(`[data-sheet="b"]`));
				await eventually(
					async () => (await browser.history()).index,
					(index) => index === base,
				);
				// A reload on a sheet entry shows no stale sheet and goes back to its base entry.
				await browser.click(`[data-owner="a"] [data-open]`);
				await browser.wait(shown(`[data-sheet="a"]`));
				await browser.reload();
				await browser.wait(shown(`[data-owner="a"]`));
				assert.equal(await browser.evaluate(gone(`[data-sheet="a"]`)), true);
				await eventually(
					async () => (await browser.history()).index,
					(index) => index === base,
				);
				// A navigation from the sheet: the new page takes the sheet's entry; no sheet entry is left behind.
				await browser.click(`[data-owner="a"] [data-open]`);
				await browser.wait(shown(`[data-sheet="a"]`));
				await browser.click(`[data-sheet="a"] [data-finish]`);
				await browser.wait(`location.pathname === "/w/done"`);
				const after = await browser.history();
				assert.equal(after.index, base + 1);
				assert.deepEqual(after.urls.slice(base, base + 2), [
					`${page.origin}/w/pi?probe=sheets`,
					`${page.origin}/w/done`,
				]);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}

	// Astra's round-2 probe.
	it("an address replaced in place while a sheet is open keeps the sheet's entry: a reload returns to its base", async () => {
		const page = await openPage(
			{
				plugins: ["test/plugins/navigation-probe"],
				leaveOut: ["chrome"],
				as: { kind: "person", person: ids.person("anna"), name: "Anna" },
				viewport: DESKTOP,
			},
			context,
		);
		const { browser } = page;
		try {
			await page.open("/w/pi?probe=sheets");
			await browser.wait(`document.querySelector("[data-open]") !== null`);
			const key = await browser.evaluate<string>("history.state.roamEntry");
			const base = (await browser.history()).index;
			await browser.click(`[data-owner="a"] [data-open]`);
			await browser.click(`[data-sheet="a"] [data-normalize]`);
			await browser.wait(`location.search.endsWith("v=canonical")`);
			assert.deepEqual(
				await browser.evaluate(`[history.state.roamEntry, history.state.${SHEET_STATE} !== undefined]`),
				[key, true],
			);
			await browser.reload();
			await browser.wait(`document.querySelector("[data-open]") !== null`);
			await eventually(
				async () => (await browser.history()).index,
				(index) => index === base,
			);
			assert.equal(await browser.evaluate(`document.querySelector("[data-sheet]") === null`), true);
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});

/** Clicks each of `selectors` in one task: every step after the first lands inside a close's traversal. */
const inOneTask = (...selectors: readonly string[]) =>
	selectors.map((selector) => `document.querySelector(${JSON.stringify(selector)}).click();`).join(" ");

// Astra, ERNDL-1271 polish rounds 2 to 5: steps landing inside the history's waits, at the owner's boundaries.
// Page audit round 2 and Astra's base59 M1 review, on the real history, with the traversal's entry change told and
// withheld (WebKit tells a cross-origin frame's Back by `popstate` alone): Back closes a stack and a menu; a close and a
// navigation in one task renew the entry to the address shown and push another; a late open from the continuation of
// its owner's unmount, right after that commit, pushes nothing and tells its opener.
describe("sheets on the page, Back told either way", { skip: BROWSER_SKIP }, () => {
	for (const told of ["both", "popstate"] as const) {
		it(`closes, renews and refuses a late open (Back told ${told === "both" ? "both ways" : "by popstate alone"})`, async () => {
			const page = await openPage(
				{
					plugins: ["test/plugins/navigation-probe"],
					leaveOut: ["chrome"],
					as: { kind: "person", person: ids.person("anna"), name: "Anna" },
					viewport: PHONE,
				},
				context,
			);
			const { browser } = page;
			try {
				if (told === "popstate")
					await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: WITHHOLD_TRAVERSALS });
				await page.open("/w/pi?probe=sheets");
				await browser.evaluate(TRACK_TRAVERSALS);
				const base = (await browser.history()).index;
				// The menu first: the sheet, once open, covers the page under it.
				await browser.click(`[data-owner="a"] [data-open-popup]`);
				await browser.click(`[data-owner="a"] [data-open]`);
				await browser.wait(
					`document.querySelector('[data-sheet="a"]') !== null && document.querySelector('[data-popup-open="a"]') !== null`,
				);
				await browser.evaluate("history.back()");
				await browser.wait(
					`document.querySelector('[data-sheet="a"]') === null && document.querySelector('[data-popup-open="a"]') === null`,
				);
				assert.equal((await browser.history()).index, base, "Back closed the stack");
				if (told === "popstate")
					assert.equal(await browser.evaluate("document.documentElement.dataset.withheld"), "traverse");
				const screen = await browser.evaluate<string>("history.state.roamEntry");
				await browser.click(`[data-owner="a"] [data-close-and-stay]`);
				await browser.evaluate(TRAVERSALS_SETTLED);
				assert.equal((await browser.history()).index, base, "renewed in place");
				assert.notEqual(await browser.evaluate("history.state.roamEntry"), screen, "a new screen");
				await browser.click(`[data-owner="a"] [data-close-and-go]`);
				await browser.evaluate(TRAVERSALS_SETTLED);
				assert.equal((await browser.history()).index, base + 1, "another address pushed");
				await browser.click("[data-open-late]");
				await browser.wait(`document.querySelector("[data-late]") !== null`);
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-late]").textContent`),
					"nothing pushed, ended 1",
				);
				assert.equal((await browser.history()).index, base + 1);
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});

describe("sheets on the page, inside a close's traversal", { skip: BROWSER_SKIP }, () => {
	/** The navigation probe's sheets page at the phone's width, settled. */
	const probe = async (fn: (page: OpenedPage) => Promise<void>) => {
		const page = await openPage(
			{
				plugins: ["test/plugins/navigation-probe"],
				leaveOut: ["chrome"],
				as: { kind: "person", person: ids.person("anna"), name: "Anna" },
				viewport: PHONE,
			},
			context,
		);
		try {
			await page.open("/w/pi?probe=sheets");
			await page.browser.wait(`document.querySelector("[data-open]") !== null`);
			await page.browser.evaluate(TRACK_TRAVERSALS);
			await fn(page);
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	};

	it("two replaces during a stack's close land on the base entry in the order asked", async () => {
		await probe(async ({ browser }) => {
			await browser.click(`[data-owner="a"] [data-open]`);
			await browser.settled("[data-sheet-frame]");
			await browser.evaluate(inOneTask("[data-sheet-close]", "[data-replace-twice]"));
			await browser.wait("history.state?.roamSheet === undefined");
			await browser.evaluate(TRAVERSALS_SETTLED);
			assert.equal(await browser.evaluate("location.search"), "?probe=sheets&v=2");
		});
	});

	it("an owner unmounted with two sheets open leaves the stack's entry", async () => {
		await probe(async ({ browser }) => {
			const base = (await browser.history()).index;
			await browser.click(`[data-owner="a"] [data-open]`);
			await browser.click("[data-open-over]");
			await browser.wait(
				`history.state?.roamSheet !== undefined && document.querySelector("[data-sheet-over]") !== null`,
			);
			await browser.evaluate(inOneTask("[data-unmount]"));
			await browser.wait(`document.querySelector("[data-unmounted]") !== null`);
			await browser.wait("history.state?.roamSheet === undefined");
			await browser.evaluate(TRAVERSALS_SETTLED);
			assert.deepEqual(
				[(await browser.history()).index, await browser.evaluate("history.state?.roamSheet ?? null")],
				[base, null],
			);
		});
	});

	// Astra, ERNDL-1271 polish round 3: the upper sheet's close, landing on the lower's entry after Finish closed it,
	// was repaired behind Finish's push and took the page back. Now the upper's close moves nothing.
	it("a navigation from the lower sheet right after the upper's close takes the stack's entry, Back the page it left", async () => {
		await probe(async ({ browser }) => {
			const base = (await browser.history()).index;
			await browser.click(`[data-owner="a"] [data-open]`);
			await browser.click("[data-open-over]");
			await browser.wait(`document.querySelector("[data-sheet-over]") !== null`);
			await browser.evaluate(
				inOneTask("[data-sheet-frame]:has([data-sheet-over]) [data-sheet-close]", "[data-finish]"),
			);
			await browser.wait(`location.pathname === "/w/done"`);
			await browser.evaluate(TRAVERSALS_SETTLED);
			assert.deepEqual(
				[await browser.evaluate("location.pathname"), (await browser.history()).index],
				["/w/done", base + 1],
			);
			await browser.back();
			await browser.wait(`location.search === "?probe=sheets"`);
			await browser.evaluate(TRAVERSALS_SETTLED);
			assert.deepEqual(
				[(await browser.history()).index, await browser.evaluate("history.state?.roamSheet ?? null")],
				[base, null],
			);
		});
	});

	// Astra, ERNDL-1271 polish round 5: a navigation over a waiting open went back to the page before.
	it("a navigation over a sheet still waiting to open: Back is the page the navigation left", async () => {
		await probe(async ({ browser }) => {
			await browser.click(`[data-owner="a"] [data-open]`);
			await browser.settled("[data-sheet-frame]");
			await browser.evaluate(inOneTask("[data-sheet-close]", `[data-owner="b"] [data-open]`, "[data-push-twice]"));
			await browser.wait(`location.search.endsWith("newest=1")`);
			await browser.evaluate(TRAVERSALS_SETTLED);
			assert.equal(await browser.evaluate(`document.querySelector("[data-sheet-frame]") === null`), true);
			await browser.back();
			await browser.wait(`location.pathname === "/first"`);
			await browser.back();
			await browser.wait(`location.search === "?probe=sheets"`);
			assert.equal(await browser.evaluate("history.state?.roamSheet ?? null"), null);
		});
	});

	// Astra, ERNDL-1271 polish round 2: a reload while moves waited behind a close.
	it("a reload while two pushes wait behind a close forgets them: the page is back on its base entry", async () => {
		await probe(async ({ browser }) => {
			const base = (await browser.history()).index;
			await browser.click(`[data-owner="a"] [data-open]`);
			await browser.settled("[data-sheet-frame]");
			await browser.evaluate(HOLD_TRAVERSALS);
			await browser.evaluate(inOneTask("[data-sheet-close]", "[data-push-twice]"));
			await browser.reload();
			await browser.wait(`document.querySelector("[data-open]") !== null && history.state?.roamSheet === undefined`);
			assert.deepEqual(
				[await browser.evaluate("location.search"), (await browser.history()).index],
				["?probe=sheets", base],
			);
		});
	});

	// Astra, ERNDL-1271 follow-up round 2: a state update was taken for the waiting sheet's push.
	it("a state update while a sheet waits to reopen is not its push: it opens on its own", async () => {
		await probe(async ({ browser }) => {
			const base = (await browser.history()).index;
			await browser.click(`[data-owner="a"] [data-open]`);
			await browser.settled("[data-sheet-frame]");
			await browser.evaluate(
				`${inOneTask("[data-sheet-close]", `[data-owner="a"] [data-open]`)} navigation.updateCurrentEntry({ state: { scroll: 200 } });`,
			);
			await browser.evaluate(TRAVERSALS_SETTLED);
			await browser.wait(`document.querySelector('[data-sheet="a"]') !== null`);
			assert.deepEqual(
				[(await browser.history()).index, await browser.evaluate("history.state?.roamSheet !== undefined")],
				[base + 1, true],
			);
		});
	});

	// Astra, ERNDL-1271 follow-up round 1: a canonicalization during the upper close made Finish replace the base.
	it("an address replaced in place after the upper sheet's close: the lower sheet's pick still keeps the base", async () => {
		await probe(async ({ browser, origin }) => {
			const base = (await browser.history()).index;
			await browser.click(`[data-owner="a"] [data-open]`);
			await browser.click("[data-open-over]");
			await browser.settled("[data-sheet-frame]:has([data-sheet-over])");
			await browser.evaluate(
				inOneTask(
					"[data-sheet-frame]:has([data-sheet-over]) [data-sheet-close]",
					"[data-normalize]",
					"[data-finish]",
				),
			);
			await browser.evaluate(TRAVERSALS_SETTLED);
			await browser.wait(`location.pathname === "/w/done"`);
			const after = await browser.history();
			// The base entry is the page left; the correction was asked of the stack's entry, which the pick took.
			assert.deepEqual(
				[after.index, after.urls[base], after.urls[base + 1]],
				[base + 1, `${origin}/w/pi?probe=sheets`, `${origin}/w/done`],
			);
		});
	});

	// Astra, ERNDL-1271 follow-up round 1: reopening the lower sheet during both closes was taken by a landing.
	it("the lower sheet reopened during the stack's close opens on its own push", async () => {
		await probe(async ({ browser }) => {
			const base = (await browser.history()).index;
			await browser.click(`[data-owner="a"] [data-open]`);
			await browser.click("[data-open-over]");
			await browser.settled("[data-sheet-frame]:has([data-sheet-over])");
			await browser.evaluate(
				inOneTask(
					"[data-sheet-frame]:has([data-sheet-over]) [data-sheet-close]",
					"[data-sheet-frame]:has([data-finish]) [data-sheet-close]",
					`[data-owner="a"] [data-open]`,
				),
			);
			await browser.evaluate(TRAVERSALS_SETTLED);
			assert.deepEqual(
				[
					(await browser.history()).index,
					await browser.evaluate("history.state?.roamSheet !== undefined"),
					await browser.evaluate(`document.querySelector('[data-sheet="a"]') !== null`),
				],
				[base + 1, true, true],
			);
		});
	});

	// Astra, ERNDL-1271 follow-up round 3 (a control): the Navigation API's state and the legacy state are apart.
	it("a state update or a redirect on a live nested stack leaves both sheets open", async () => {
		await probe(async ({ browser }) => {
			await browser.click(`[data-owner="a"] [data-open]`);
			await browser.click("[data-open-over]");
			await browser.settled("[data-sheet-frame]:has([data-sheet-over])");
			assert.deepEqual(
				await browser.evaluate(`(() => {
					navigation.updateCurrentEntry({ state: { scroll: 200 } });
					return [history.state?.scroll ?? null, history.state?.roamSheet !== undefined, navigation.currentEntry.getState().scroll, document.querySelector("[data-sheet-over]") !== null];
				})()`),
				[null, true, 200, true],
			);
			await browser.evaluate(`document.querySelector("[data-normalize]").click()`);
			assert.equal(
				await browser.evaluate(
					`history.state?.roamSheet !== undefined && document.querySelector("[data-sheet-over]") !== null`,
				),
				true,
			);
		});
	});

	it("both of two pushes during a stack's close are made, from the base entry", async () => {
		await probe(async ({ browser }) => {
			const base = (await browser.history()).index;
			await browser.click(`[data-owner="a"] [data-open]`);
			await browser.settled("[data-sheet-frame]");
			await browser.evaluate(inOneTask("[data-sheet-close]", "[data-push-twice]"));
			await browser.wait(`location.search.endsWith("newest=1")`);
			const after = await browser.history();
			assert.deepEqual([after.index, after.urls.length], [base + 2, base + 3]);
			await browser.back();
			await browser.wait(`location.pathname === "/first"`);
			await browser.back();
			await browser.wait(`location.search === "?probe=sheets"`);
		});
	});
});

/** The navigation probe's sheets page, and a later visit to it with its own address. */
const SHEETS_PAGE = "/w/pi?probe=sheets";
const VISITED = `${SHEETS_PAGE}&visited=B`;

/** The probe's page is drawn. */
const PROBE_READY = `document.querySelector("[data-open]") !== null`;

// Astra, ERNDL-1271 follow-up round 5: the person's own moves around an open sheet, on the real history, no veto.
describe("sheets on the page, the person's own moves", { skip: BROWSER_SKIP }, () => {
	/** The navigation probe's sheets page (`SHEETS_PAGE`) at the phone's width, its history yet to come. */
	const onProbe = async (fn: (page: OpenedPage) => Promise<void>) => {
		const page = await openPage(
			{
				plugins: ["test/plugins/navigation-probe"],
				leaveOut: ["chrome"],
				as: { kind: "person", person: ids.person("anna"), name: "Anna" },
				viewport: PHONE,
			},
			context,
		);
		try {
			await page.open(SHEETS_PAGE);
			await page.browser.wait(PROBE_READY);
			await fn(page);
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	};

	/** Opens sheet `a` on the page's entry; answers that entry's key, the stack's base. */
	const openSheet = async ({ browser }: OpenedPage): Promise<string> => {
		const base = await browser.evaluate<string>("navigation.currentEntry.key");
		await browser.click(`[data-owner="a"] [data-open]`);
		await browser.settled("[data-sheet-frame]");
		return base;
	};

	/** The probe's page with sheet `a` open: `fn` gets the base entry's key. */
	const withSheet = (fn: (page: OpenedPage, base: string) => Promise<void>) =>
		onProbe(async (page) => {
			const base = await openSheet(page);
			await page.browser.evaluate(TRACK_TRAVERSALS);
			await fn(page, base);
		});

	/** Back from a later document onto the stack's entry left behind, and on to its base. */
	const backToBase = async ({ browser }: OpenedPage, base: string) => {
		await browser.back();
		await browser.wait(PROBE_READY);
		// The browser may restore the document from its back-forward cache, sheet still open: its close goes back. A
		// fresh document goes back to the base itself.
		if (await browser.evaluate(`document.querySelector('[data-sheet="a"]') !== null`))
			await browser.click("[data-sheet-close]");
		await browser.wait(`navigation.currentEntry.key === ${JSON.stringify(base)}`);
	};

	/** The DevTools id of the entry the page is on, for a jump from the browser's history menu. */
	const entryId = async ({ browser }: OpenedPage): Promise<number> => {
		const { currentIndex, entries } = (await browser.call("Page.getNavigationHistory")) as {
			readonly currentIndex: number;
			readonly entries: readonly { readonly id: number }[];
		};
		return entries[currentIndex]!.id;
	};

	it("a close with a navigation waiting: Back, Back, then Forward reaches the navigation's page", async () => {
		await withSheet(async ({ browser }, base) => {
			await browser.evaluate(inOneTask("[data-sheet-close]", "[data-push-twice]"));
			await browser.evaluate(TRAVERSALS_SETTLED);
			await browser.wait(`location.search.endsWith("newest=1")`);
			await browser.back();
			await browser.wait(`location.pathname === "/first"`);
			await browser.back();
			await browser.wait(`navigation.currentEntry.key === ${JSON.stringify(base)}`);
			await browser.forward();
			await browser.wait(`location.pathname === "/first"`);
		});
	});

	it("a close with an open waiting: one entry for the new stack; a reload, then Forward, back to the keyed base", async () => {
		await withSheet(async ({ browser }, base) => {
			const key = await browser.evaluate<string>("history.state.roamEntry");
			await browser.evaluate(inOneTask("[data-sheet-close]", `[data-owner="b"] [data-open]`));
			await browser.evaluate(TRAVERSALS_SETTLED);
			await browser.wait(`document.querySelector('[data-sheet="b"]') !== null`);
			assert.equal(await browser.evaluate("history.state.roamSheet.base"), base);
			await browser.reload();
			await browser.wait(
				`document.querySelector("[data-open]") !== null && navigation.currentEntry.key === ${JSON.stringify(base)}`,
			);
			await browser.evaluate(
				`window.landings = []; navigation.addEventListener("currententrychange", (event) => landings.push(event.navigationType))`,
			);
			await browser.forward();
			await browser.wait(`landings.length === 2 && navigation.currentEntry.key === ${JSON.stringify(base)}`);
			assert.equal(await browser.evaluate("history.state.roamEntry"), key);
		});
	});

	it("an owner unmounted with both sheets: the page is back on its base entry with no marker", async () => {
		await withSheet(async ({ browser }, base) => {
			await browser.click("[data-open-over]");
			await browser.settled("[data-sheet-frame]:has([data-sheet-over])");
			await browser.evaluate(inOneTask("[data-unmount]"));
			await browser.wait(`document.querySelector("[data-unmounted]") !== null`);
			await browser.evaluate(TRAVERSALS_SETTLED);
			assert.deepEqual(
				[
					await browser.evaluate("navigation.currentEntry.key"),
					await browser.evaluate("history.state?.roamSheet ?? null"),
				],
				[base, null],
			);
		});
	});

	it("an address typed while a sheet is open: after Back to the base, Forward reaches the typed page", async () => {
		await withSheet(async (page, base) => {
			const { browser } = page;
			await browser.open(page.origin + VISITED);
			await browser.wait(`${PROBE_READY} && location.search.endsWith("visited=B")`);
			await backToBase(page, base);
			await browser.forward();
			await browser.wait(`location.search.endsWith("visited=B")`);
		});
	});

	// Astra, ERNDL-1271 follow-up round 6: a forward jump from the history menu loaded the stack's entry as a new
	// document, and its start went back to the base.
	for (const earlier of ["the same document", "another document"] as const)
		it(`a forward jump from ${earlier} onto a stack's entry left behind reaches the page after it`, async () => {
			await onProbe(async (page) => {
				const { browser } = page;
				const first = await entryId(page);
				if (earlier === "the same document") {
					await browser.click("[data-push-twice]");
					await browser.wait(`location.search.endsWith("newest=1")`);
				} else {
					await browser.open(`${page.origin}${SHEETS_PAGE}&second=1`);
					await browser.wait(PROBE_READY);
				}
				const base = await openSheet(page);
				const marked = await entryId(page);
				await browser.open(page.origin + VISITED);
				await browser.wait(PROBE_READY);
				await backToBase(page, base);
				await browser.call("Page.navigateToHistoryEntry", { entryId: first });
				await browser.wait(
					`location.pathname + location.search === ${JSON.stringify(SHEETS_PAGE)} && ${PROBE_READY}`,
				);
				await browser.call("Page.navigateToHistoryEntry", { entryId: marked });
				await browser.wait(`location.search.endsWith("visited=B")`);
			});
		});

	// Astra, ERNDL-1271 follow-up round 6: the page sees no entry of another site, so Forward past a stack's entry left
	// behind stops at its base (target §21 states it); the history menu still reaches the other site's page.
	it("another site's page after a stack's entry left behind: Forward goes to the base; the history menu reaches it", async () => {
		const site = createServer((_request, response) => {
			response.setHeader("content-type", "text/html");
			response.end('<p id="another-site">Another site</p>');
		});
		site.listen(0, "127.0.0.1");
		await once(site, "listening");
		const other = `http://127.0.0.1:${(site.address() as AddressInfo).port}/page`;
		try {
			await withSheet(async (page, base) => {
				const { browser } = page;
				await browser.open(other);
				await browser.wait(`document.querySelector("#another-site") !== null`);
				const away = await entryId(page);
				await backToBase(page, base);
				await browser.evaluate(
					`window.landings = 0; navigation.addEventListener("currententrychange", () => { window.landings += 1; })`,
				);
				await browser.forward();
				// Two landings: Forward's on the stack's entry, then the page's on its base.
				await browser.wait(`window.landings === 2 && navigation.currentEntry.key === ${JSON.stringify(base)}`);
				assert.equal((await browser.history()).urls.at(-1), other, "still in the history");
				await browser.call("Page.navigateToHistoryEntry", { entryId: away });
				await browser.wait(`document.querySelector("#another-site") !== null`);
			});
		} finally {
			site.closeAllConnections();
			await new Promise<void>((closed) => site.close(() => closed()));
		}
	});

	// Astra, ERNDL-1271 follow-up round 6: a control.
	it("a reload on a stack's entry left behind while Forward passes it goes to the base; Forward and Back then work", async () => {
		await withSheet(async (page, base) => {
			const { browser } = page;
			await browser.open(page.origin + VISITED);
			await browser.wait(PROBE_READY);
			await backToBase(page, base);
			await browser.evaluate(HOLD_TRAVERSALS);
			await browser.forward();
			await browser.wait("history.state?.roamSheet !== undefined");
			await browser.reload();
			await browser.wait(`${PROBE_READY} && navigation.currentEntry.key === ${JSON.stringify(base)}`);
			await browser.forward();
			await browser.wait(`location.search.endsWith("visited=B")`);
			await backToBase(page, base);
			assert.equal(await browser.evaluate("history.state?.roamSheet ?? null"), null);
		});
	});
});
