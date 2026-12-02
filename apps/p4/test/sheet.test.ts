// The sheet coordinator (`src/api/v1/sheet.ts`) on a recorded window (`recorded-window.ts`): nested sheets and Back; an
// open pushes its entry, then shows the sheet once that was painted; a close hides at once, then goes back to the entry
// below once that was painted; `close()` closes its owner's topmost sheet and those above; a navigation leaves every
// sheet entry first (a picker over a confirm choosing B leaves `previous, A, B`); Forward onto a closed sheet's entry
// goes back to the deepest live entry; a page loaded on a sheet entry (a reload on A+2) goes back to A; ids are their
// owner's; an open id opened again, or any open while one is opening (a second tap), pushes nothing; an open while a
// close is pending runs after it; a close while its sheet is still opening leaves no entry; `release()` (an owner
// unmounted) closes all of its sheets, a pending top too, where `close()` closes one; an opener is told once when its
// sheet ended (closed, cancelled, or its open ignored), and only once the operation ended: a navigation it asks follows
// the close, an open it asks is kept; its callback is held no longer than its sheet; a close tells only the closed
// sheets, comparing nothing of the stack kept; a navigation over a sheet still queued goes back nowhere (its stage says
// so); callbacks closing the next sheet five deep each see the operation before; each callback is called on its own (a
// throw reported, the rest still called); a history write the browser refused leaves later callbacks coming; a dead
// entry landed on is repaired after the person's traversal or a reload, never on the way of the owner's own moves; the
// person's Back during any of these waits leaves nothing shown and nothing moving later; a window's coordinator goes
// with its window. In a browser, on the base probe (`test/plugins/base-probe/`), at the phone's and the desktop's
// width: `useSheet` with `SheetFrame` (a modal wide, a full-screen drawer narrow), two components with one id, Back,
// Forward, the close button, Escape, a reload on a sheet entry and a navigation from a sheet on the real history; an
// address replaced in place while a sheet is open keeps the sheet's entry, so a reload still returns to its base. Frame
// by frame: two replaces during a close land in the order asked, an owner unmounted with two sheets leaves neither
// entry, the newest of two pushes during a close wins and a reload in that wait forgets both.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, openPage, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { historyOf } from "../src/api/v1/page-history.ts";
import { SHEET_STATE, SheetCoordinator, sheetsOf } from "../src/api/v1/sheet.ts";
import { RecordedWindow, turn } from "./recorded-window.ts";
import { collected, eventually } from "./until.ts";

/** A recorded window on `urls` (the last current) with its coordinator. */
function sheetsOn(urls: readonly string[]): { readonly window: RecordedWindow; readonly sheets: SheetCoordinator } {
	const window = new RecordedWindow(urls.map((url) => ({ url })));
	return { window, sheets: sheetsOf(window) };
}

/** Opens `key` and paints until it shows. */
function opened(window: RecordedWindow, sheets: SheetCoordinator, key: string): void {
	sheets.open(key);
	window.paint(2);
	window.paint(2);
	assert.equal(sheets.isOpen(key), true, key);
}

/** Paints and lets the owner's traversals land until the page is on depth `depth`. */
async function settled(window: RecordedWindow, depth: number): Promise<void> {
	for (let step = 0; step < 10 && window.depth() !== depth; step++) {
		window.paint();
		await turn();
	}
	assert.equal(window.depth(), depth);
}

/** Makes the window's next `pushState` throw as a browser refusing it does (WebKit past 100 calls in 10 s). */
function refusingOnce(window: RecordedWindow): void {
	const real = window.history.pushState;
	window.history.pushState = () => {
		window.history.pushState = real;
		throw new DOMException("Attempt to use history.pushState() more than 100 times per 10 seconds", "SecurityError");
	};
}

/** Paints and lets every traversal land, a few rounds over. */
async function drained(window: RecordedWindow): Promise<void> {
	for (let round = 0; round < 6; round++) {
		window.paint(4);
		await turn();
	}
}

const traversals = (window: RecordedWindow) => window.calls.filter((call) => call.startsWith("traverseTo")).length;

describe("sheets in the history", () => {
	it("nests: each open is an entry with the same address; Back closes the topmost first", () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		opened(window, sheets, "p:add");
		opened(window, sheets, "q:confirm");
		assert.deepEqual(sheets.stack, ["p:add", "q:confirm"]);
		assert.deepEqual(window.urls(), ["/w/a", "/w/a", "/w/a"]);
		window.traverse(-1);
		assert.deepEqual(sheets.stack, ["p:add"]);
		window.traverse(-1);
		assert.deepEqual(sheets.stack, []);
	});

	// Mario on his phone, ERNDL-1271: a back transition shows an entry as it was last painted.
	it("moves the history only from a painted state without the sheet: an open pushes, then shows; a close hides, then goes", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		sheets.open("p:add");
		assert.equal(window.entries.length, 2, "the entry is pushed at once");
		assert.deepEqual(sheets.stack, [], "the sheet is not shown before the page left was painted without it");
		window.paint(1);
		assert.deepEqual(sheets.stack, []);
		window.paint(1);
		assert.deepEqual(sheets.stack, ["p:add"]);
		window.paint(2);
		sheets.close("p");
		assert.deepEqual(sheets.stack, [], "hidden at once");
		window.paint(1);
		assert.equal(traversals(window), 0, "not before the hidden state was painted");
		window.paint(1);
		assert.equal(traversals(window), 1);
		await settled(window, 0);
		assert.equal(window.index, 0);
	});

	it("close() closes its owner's topmost sheet and those above it", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		opened(window, sheets, "p:add");
		opened(window, sheets, "q:confirm");
		window.paint();
		sheets.close("p");
		sheets.close("q");
		assert.deepEqual(sheets.stack, []);
		await settled(window, 0);
		assert.equal(traversals(window), 1, "one traversal to the entry below them");
		sheets.close("p");
		window.paint();
		assert.equal(traversals(window), 1, "nothing open: nothing to close");
	});

	it("a navigation leaves every sheet entry first: a picker over a confirm choosing B leaves previous, A, B", async () => {
		const { window, sheets } = sheetsOn(["/w/previous", "/w/a"]);
		opened(window, sheets, "p:confirm");
		opened(window, sheets, "q:picker");
		window.paint();
		historyOf(window).push("/w/b", () => ({}));
		assert.deepEqual(sheets.stack, [], "hidden at once");
		await eventually(
			async () => {
				window.paint();
				await turn();
				return window.url;
			},
			(url) => url === "/w/b",
			2000,
		);
		assert.deepEqual(window.urls(), ["/w/previous", "/w/a", "/w/b"]);
	});

	it("Forward onto a closed sheet's entry goes back to the deepest live entry; the sheet below stays open", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		opened(window, sheets, "p:add");
		opened(window, sheets, "q:confirm");
		window.traverse(-1);
		assert.deepEqual(sheets.stack, ["p:add"]);
		window.traverse(1);
		await settled(window, 1);
		assert.deepEqual(sheets.stack, ["p:add"], "never reopened");
		window.traverse(-1);
		window.traverse(1);
		window.traverse(1);
		await settled(window, 0);
		assert.deepEqual(sheets.stack, []);
	});

	it("a page loaded on a sheet entry (a reload on A+2) goes back to A's base entry", async () => {
		const marker = (key: string, depth: number) => ({ view: "kept", [SHEET_STATE]: { key, depth, base: "e1" } });
		const window = new RecordedWindow([
			{ url: "/w/previous" },
			{ url: "/w/a", state: { view: "kept" } },
			{ url: "/w/a", state: marker("r1:add", 1) },
			{ url: "/w/a", state: marker("r2:confirm", 2) },
		]);
		const sheets = sheetsOf(window);
		await settled(window, 0);
		assert.deepEqual([window.index, window.url, sheets.stack], [1, "/w/a", []]);
	});

	it("keys sheets by owner: two owners with one id open apart; an open id opened again pushes nothing", () => {
		const window = new RecordedWindow([{ url: "/w/a", state: { view: "kept" } }]);
		const sheets = sheetsOf(window);
		opened(window, sheets, "r1:new-session");
		sheets.open("r1:new-session");
		window.paint(4);
		assert.equal(window.entries.length, 2);
		assert.equal(sheets.isOpen("r2:new-session"), false);
		assert.deepEqual(window.history.state, {
			view: "kept",
			[SHEET_STATE]: { key: "r1:new-session", depth: 1, base: "e0" },
		});
	});

	it("an open while a close is pending runs once the close landed", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		opened(window, sheets, "p:add");
		sheets.close("p");
		sheets.open("q:invite");
		assert.deepEqual(sheets.stack, []);
		await eventually(
			async () => {
				window.paint();
				await turn();
				return sheets.stack;
			},
			(stack) => stack[0] === "q:invite",
			2000,
		);
		assert.equal(window.entries.length, 2, "the closed sheet's entry was replaced");
	});

	// Opus, ERNDL-1271 polish round 1: a close in the open's wait (an unmount's) left the entry.
	it("a close while its sheet is still opening leaves no sheet and no entry", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		sheets.open("p:add");
		sheets.close("p");
		await settled(window, 0);
		window.paint(4);
		assert.deepEqual([sheets.stack, window.index], [[], 0]);
	});

	// Astra, ERNDL-1271 polish round 2: an owner unmounted with two sheets left a dead entry.
	it("release() closes all of an owner's sheets, from its lowest, a pending top too; close() one", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		opened(window, sheets, "p:same");
		opened(window, sheets, "p:over");
		sheets.close("p");
		await settled(window, 1);
		assert.deepEqual(sheets.stack, ["p:same"], "close(): the topmost only");
		opened(window, sheets, "p:over");
		sheets.open("q:top");
		sheets.release("p");
		await settled(window, 0);
		window.paint(4);
		assert.deepEqual([sheets.stack, window.index], [[], 0]);
	});

	// Astra, ERNDL-1271 polish rounds 2 and 3: a dialog cancelled or ignored before it showed kept its trigger dead.
	it("tells an opener once when its sheet ended: closed, cancelled before it showed, or the open ignored", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		const ended: string[] = [];
		const open = (key: string) => sheets.open(key, () => ended.push(key));
		open("p:shown");
		window.paint(4);
		sheets.close("p");
		await settled(window, 0);
		open("q:cancelled");
		window.traverse(-1);
		open("r:first");
		open("s:ignored");
		open("r:first");
		window.paint(4);
		sheets.release("r");
		await settled(window, 0);
		window.paint(4);
		assert.deepEqual(
			ended,
			["p:shown", "q:cancelled", "s:ignored", "r:first"],
			"each once, the repeated open of r none",
		);
	});

	// Astra, ERNDL-1271 polish round 4: a callback ran while its operation was mid-update.
	it("calls an opener back once the operation ended: a navigation it asks follows the close", async () => {
		const { window, sheets } = sheetsOn(["/prev", "/base"]);
		const history = historyOf(window);
		let ended = 0;
		sheets.open("p:1", () => {
			ended += 1;
			history.push("/selected", () => ({}));
		});
		window.paint(4);
		sheets.close("p");
		await drained(window);
		assert.deepEqual(
			[ended, window.url, window.urls(), sheets.stack],
			[1, "/selected", ["/prev", "/base", "/selected"], []],
		);
	});

	it("keeps an open asked by the opener of an open a menu dropped; a later tap opens", async () => {
		const { window, sheets } = sheetsOn(["/prev", "/base"]);
		const history = historyOf(window);
		let first = 0;
		history.changed();
		sheets.open("p:first", () => {
			first += 1;
			sheets.open("p:next");
		});
		history.popup(() => undefined)();
		await drained(window);
		assert.deepEqual([first, sheets.isOpen("p:next")], [1, true]);
		sheets.release("p");
		await drained(window);
		sheets.open("q:usable");
		await drained(window);
		assert.equal(sheets.isOpen("q:usable"), true);
	});

	it("holds an opener's callback no longer than its sheet: released, it can be collected", async () => {
		const { window, sheets } = sheetsOn(["/prev", "/base"]);
		const start = () => {
			const owner = { ended: 0 };
			sheets.open("p:1", () => {
				owner.ended += 1;
			});
			window.paint(4);
			sheets.release("p");
			return new WeakRef(owner);
		};
		const ref = start();
		await drained(window);
		assert.ok(await collected([ref]), "the released opener's callback outlives its sheet");
	});

	it("tells only the closed sheets: one close at depth 32 compares nothing of the stack kept", async () => {
		const { window, sheets } = sheetsOn(["/prev", "/base"]);
		let ended = 0;
		for (let i = 0; i < 32; i++) {
			sheets.open(`p:${i}`, () => {
				ended += 1;
			});
			window.paint(4);
		}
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
			sheets.close("p");
		} finally {
			Array.prototype.includes = includes;
			Array.prototype.filter = filter;
		}
		await drained(window);
		assert.deepEqual([ended, scans], [1, 0]);
	});

	// Astra, ERNDL-1271 polish round 5: the closer took a queued opening dropped by the navigation for a pushed one.
	it("a navigation over a sheet still queued leaves no entry and goes back nowhere: its stage says it never pushed", async () => {
		const { window, sheets } = sheetsOn(["/prev", "/a"]);
		const history = historyOf(window);
		opened(window, sheets, "p:old");
		sheets.close("p");
		await drained(window);
		history.push("/b", () => ({}));
		window.paint(4);
		history.changed();
		let ended = 0;
		sheets.open("p:unshown", () => {
			ended += 1;
		});
		history.push("/c", () => ({}));
		await drained(window);
		assert.deepEqual([ended, window.url, window.urls(), sheets.stack], [1, "/c", ["/prev", "/a", "/b", "/c"], []]);
	});

	it("callbacks closing the next sheet, five deep, each see the operation before applied", async () => {
		const { window, sheets } = sheetsOn(["/prev", "/a"]);
		const history = historyOf(window);
		const seen: number[] = [];
		for (let i = 0; i < 5; i++) {
			sheets.open(`p${i}:s`, () => {
				seen.push(sheets.stack.length);
				if (i > 0) sheets.close(`p${i - 1}`);
				else history.push("/done", () => ({}));
			});
			window.paint(4);
		}
		sheets.close("p4");
		await drained(window);
		assert.deepEqual([seen, window.urls(), sheets.stack], [[4, 3, 2, 1, 0], ["/prev", "/a", "/done"], []]);
	});

	// Astra and Opus, ERNDL-1271 polish round 5: a throwing callback lost the ones after it.
	it("calls each callback on its own: a throwing opener or subscriber is reported, the others are still called", async () => {
		const { window, sheets } = sheetsOn(["/prev", "/a"]);
		const history = historyOf(window);
		const called: string[] = [];
		const reported: unknown[] = [];
		const error = console.error;
		console.error = (...args: unknown[]) => reported.push(args[0]);
		try {
			sheets.open("a:s", () => {
				called.push("a");
				throw new Error("an opener failed");
			});
			window.paint(4);
			sheets.open("b:s", () => called.push("b"));
			window.paint(4);
			sheets.subscribe(() => {
				called.push("subscriber 1");
				throw new Error("a subscriber failed");
			});
			sheets.subscribe(() => called.push("subscriber 2"));
			const release = history.popup(() => {
				called.push("menu");
				release();
			});
			history.push("/done", () => ({}));
			await drained(window);
			assert.deepEqual(
				[called, sheets.stack, window.url, reported.length],
				[["subscriber 1", "subscriber 2", "a", "b", "menu"], [], "/done", 2],
			);
		} finally {
			console.error = error;
		}
	});

	// Astra and Opus, ERNDL-1271 polish round 5: a history write the browser refused left the depth raised.
	it("goes on after a history write the browser refused: the error is the caller's, later callbacks still come", async () => {
		const { window, sheets } = sheetsOn(["/prev", "/a"]);
		const history = historyOf(window);
		const replace = window.history.replaceState;
		const refused = new Error("the browser refused a history write");
		window.history.replaceState = () => {
			throw refused;
		};
		assert.throws(
			() => history.replace("/bad", () => ({})),
			(error) => error === refused,
		);
		window.history.replaceState = replace;
		let changes = 0;
		let ended = 0;
		sheets.subscribe(() => {
			changes += 1;
		});
		sheets.open("p:s", () => {
			ended += 1;
		});
		await drained(window);
		const shown = sheets.isOpen("p:s");
		sheets.close("p");
		await drained(window);
		assert.deepEqual([shown, changes, ended, window.depth()], [true, 2, 1, 0]);
	});

	// Opus, ERNDL-1271 polish round 6: a sheet push the browser refused was never resolved, and no sheet opened again.
	it("a sheet push the browser refuses is dropped and reported, idle or at its turn: the next sheet opens", async () => {
		for (const at of ["idle", "turn"] as const) {
			const { window, sheets } = sheetsOn(["/a"]);
			const reported: unknown[] = [];
			const error = console.error;
			console.error = (...args: unknown[]) => reported.push(args[0]);
			try {
				if (at === "turn") {
					opened(window, sheets, "p:first");
					sheets.close("p");
				}
				let ended = 0;
				if (at === "idle") refusingOnce(window);
				sheets.open("p:add", () => {
					ended += 1;
				});
				if (at === "turn") {
					// The close's traversal commits; then p:add's turn, which the browser refuses.
					window.paint(2);
					await turn();
					refusingOnce(window);
				}
				window.paint(4);
				let invited = 0;
				sheets.open("q:invite", () => {
					invited += 1;
				});
				await drained(window);
				assert.deepEqual(
					[sheets.stack, window.depth(), ended, invited, reported.length],
					[["q:invite"], 1, 1, 0, 1],
					at,
				);
			} finally {
				console.error = error;
			}
		}
	});

	// Astra, ERNDL-1271 polish round 3: a landing on a dead entry, on the way of the owner's own moves, was repaired
	// behind a newer move and undid it.
	it("repairs a dead entry after the person's traversal or a reload only, never on the owner's own way", async () => {
		for (const next of ["push", "open"] as const) {
			const { window, sheets } = sheetsOn(["/prev", "/base"]);
			opened(window, sheets, "p:1");
			opened(window, sheets, "p:2");
			sheets.close("p");
			sheets.release("p");
			if (next === "push") historyOf(window).push("/new", () => ({}));
			else sheets.open("other:1");
			for (let step = 0; step < 6; step++) {
				window.paint(4);
				await turn();
			}
			if (next === "push")
				assert.deepEqual([window.url, window.urls(), sheets.stack], ["/new", ["/prev", "/base", "/new"], []]);
			else assert.deepEqual([window.depth(), sheets.stack], [1, ["other:1"]]);
		}
	});

	// Astra, ERNDL-1271 polish round 1: a second tap queued a second open, which Back then replayed.
	it("a second open while one is opening pushes nothing; Back before it shows leaves nothing", async () => {
		const taps = sheetsOn(["/w/a"]);
		taps.sheets.open("p:places");
		taps.sheets.open("p:places");
		taps.sheets.open("q:other");
		taps.window.paint(4);
		taps.window.paint(4);
		assert.deepEqual([taps.sheets.stack, taps.window.entries.length], [["p:places"], 2]);
		const { window, sheets } = sheetsOn(["/w/a"]);
		sheets.open("p:places");
		sheets.open("p:places");
		window.traverse(-1);
		window.paint(4);
		await turn();
		window.paint(4);
		assert.deepEqual([sheets.stack, window.index, window.calls.length], [[], 0, 1]);
	});

	it("Back during a close's wait leaves nothing shown and no traversal after it; a reload in it goes to the base", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		opened(window, sheets, "p:places");
		sheets.close("p");
		window.traverse(-1);
		window.paint(4);
		await turn();
		assert.deepEqual([sheets.stack, window.index, traversals(window)], [[], 0, 0]);
		// Forward onto that entry, closed: back to its base.
		window.traverse(1);
		await settled(window, 0);
		assert.deepEqual([sheets.stack, window.index], [[], 0]);
		// A reload in a close's wait: the new document's coordinator goes to the base.
		opened(window, sheets, "p:places");
		sheets.close("p");
		const reloaded = new SheetCoordinator(window);
		await settled(window, 0);
		assert.deepEqual(reloaded.stack, []);
	});

	// Astra, ERNDL-1271 polish round 1: a click in a close's wait was popped by the close's delayed go.
	it("a navigation asked during a close's wait goes after it, from the base entry: no dead entry behind it", async () => {
		const { window, sheets } = sheetsOn(["/w/a"]);
		opened(window, sheets, "p:places");
		sheets.close("p");
		historyOf(window).push("/w/a/child", () => ({}));
		await eventually(
			async () => {
				window.paint();
				await turn();
				return window.url;
			},
			(url) => url === "/w/a/child",
			2000,
		);
		window.paint(4);
		await turn();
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
					plugins: ["test/plugins/base-probe"],
					leaveOut: ["chrome"],
					as: { kind: "person", id: "anna", name: "Anna" },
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
				// Nested: Back closes the topmost first; Forward never reopens.
				await browser.click(`[data-sheet="a"] [data-open-over]`);
				await browser.wait(shown(`[data-sheet-over="a"]`));
				await browser.back();
				await browser.wait(gone(`[data-sheet-over="a"]`));
				assert.equal(await browser.evaluate(shown(`[data-sheet="a"]`)), true);
				await browser.back();
				await browser.wait(gone(`[data-sheet="a"]`));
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
				// finish: every sheet entry popped, then the navigation; no sheet entry is left behind.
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
				plugins: ["test/plugins/base-probe"],
				leaveOut: ["chrome"],
				as: { kind: "person", id: "anna", name: "Anna" },
				viewport: DESKTOP,
			},
			context,
		);
		const { browser } = page;
		try {
			await page.open("/w/pi?probe=sheets");
			await browser.wait(`document.querySelector("[data-open]") !== null`);
			const key = await browser.evaluate<string>("history.state.p4entry");
			const base = (await browser.history()).index;
			await browser.click(`[data-owner="a"] [data-open]`);
			await browser.click(`[data-sheet="a"] [data-normalize]`);
			await browser.wait(`location.search.endsWith("v=canonical")`);
			assert.deepEqual(await browser.evaluate(`[history.state.p4entry, history.state.${SHEET_STATE}?.depth]`), [
				key,
				1,
			]);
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

/** Holds the page's animation frames until `resumeFrames()`: a step lands inside a wait. */
const HOLD_FRAMES = `(() => {
	const native = requestAnimationFrame.bind(window);
	const held = [];
	window.requestAnimationFrame = (frame) => held.push(frame);
	window.resumeFrames = () => {
		window.requestAnimationFrame = native;
		for (const frame of held.splice(0)) native(frame);
	};
})()`;

/** Four frames from now: whatever a resumed wait asked for has run. */
const FRAMES =
	"new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))))";

// Astra, ERNDL-1271 polish round 2: steps landing inside the history's waits, at the owner's boundaries.
describe("sheets on the page, frame by frame", { skip: BROWSER_SKIP }, () => {
	/** The base probe's sheets page at the phone's width, settled. */
	const probe = async (fn: (page: OpenedPage) => Promise<void>) => {
		const page = await openPage(
			{
				plugins: ["test/plugins/base-probe"],
				leaveOut: ["chrome"],
				as: { kind: "person", id: "anna", name: "Anna" },
				viewport: PHONE,
			},
			context,
		);
		try {
			await page.open("/w/pi?probe=sheets");
			await page.browser.wait(`document.querySelector("[data-open]") !== null`);
			await page.browser.evaluate(FRAMES);
			await fn(page);
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	};

	it("two replaces during a close land on the base entry in the order asked", async () => {
		await probe(async ({ browser }) => {
			await browser.click(`[data-owner="a"] [data-open]`);
			await browser.settled("[data-sheet-frame]");
			await browser.evaluate(HOLD_FRAMES);
			await browser.click("[data-sheet-close]");
			await browser.evaluate(`document.querySelector("[data-replace-twice]").click(); window.resumeFrames()`);
			await browser.wait("history.state?.p4sheet === undefined");
			await browser.evaluate(FRAMES);
			assert.equal(await browser.evaluate("location.search"), "?probe=sheets&v=2");
		});
	});

	it("an owner unmounted with two sheets open leaves neither entry", async () => {
		await probe(async ({ browser }) => {
			const base = (await browser.history()).index;
			await browser.click(`[data-owner="a"] [data-open]`);
			await browser.click("[data-open-over]");
			await browser.wait(
				`history.state?.p4sheet?.depth === 2 && document.querySelector("[data-sheet-over]") !== null`,
			);
			await browser.evaluate(FRAMES);
			await browser.evaluate(HOLD_FRAMES);
			await browser.evaluate(`document.querySelector("[data-unmount]").click()`);
			await browser.wait(`document.querySelector("[data-unmounted]") !== null`);
			await browser.evaluate("window.resumeFrames()");
			await browser.wait("history.state?.p4sheet === undefined");
			await browser.evaluate(FRAMES);
			assert.deepEqual(
				[(await browser.history()).index, await browser.evaluate("history.state?.p4sheet?.depth ?? 0")],
				[base, 0],
			);
		});
	});

	// Astra, ERNDL-1271 polish round 3: the upper sheet's close, landing on the lower's entry after Finish closed it,
	// was repaired behind Finish's push and took the page back.
	it("a navigation from the lower sheet during the upper's close stays where it went", async () => {
		await probe(async ({ browser }) => {
			await browser.click(`[data-owner="a"] [data-open]`);
			await browser.click("[data-open-over]");
			await browser.wait(`document.querySelector("[data-sheet-over]") !== null`);
			await browser.evaluate(FRAMES);
			await browser.evaluate(HOLD_FRAMES);
			await browser.click("[data-sheet-frame]:has([data-sheet-over]) [data-sheet-close]");
			await browser.wait(
				`document.querySelector("[data-sheet-over]") === null && document.querySelector('[data-sheet="a"]') !== null`,
			);
			await browser.click("[data-finish]");
			await browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
			await browser.evaluate("window.resumeFrames()");
			await browser.wait(`location.pathname === "/w/done"`);
			await browser.evaluate(FRAMES);
			await browser.evaluate(FRAMES);
			assert.equal(await browser.evaluate("location.pathname"), "/w/done");
		});
	});

	// Astra, ERNDL-1271 polish round 5: a navigation over a queued open went back to the page before.
	it("Back after a navigation over a sheet still queued is the page the navigation left", async () => {
		await probe(async ({ browser }) => {
			await browser.click(`[data-owner="a"] [data-open]`);
			await browser.settled("[data-sheet-frame]");
			await browser.click("[data-sheet-close]");
			await browser.wait("history.state?.p4sheet === undefined");
			await browser.evaluate(FRAMES);
			await browser.click("[data-push-twice]");
			await browser.wait(`location.search.endsWith("newest=1")`);
			await browser.evaluate(FRAMES);
			const key = await browser.evaluate<string>("navigation.currentEntry.key");
			// The frames held after an in-place correction, so the open's push stays queued.
			await browser.evaluate(HOLD_FRAMES);
			await browser.click("[data-replace-twice]");
			await browser.click(`[data-owner="a"] [data-open]`);
			assert.equal(await browser.evaluate("history.state?.p4sheet?.depth ?? 0"), 0);
			await browser.click("[data-push-twice]");
			await browser.evaluate("window.resumeFrames()");
			await browser.wait(
				`location.search.endsWith("newest=1") && navigation.currentEntry.key !== ${JSON.stringify(key)}`,
			);
			await browser.evaluate(FRAMES);
			await browser.back();
			await browser.wait(`!location.search.endsWith("newest=1")`);
			assert.equal(await browser.evaluate("location.search"), "?probe=sheets&v=2");
		});
	});

	// Astra, ERNDL-1271 polish round 5: a history write the browser refused stopped every later callback.
	it("opens a sheet after the browser refused a history write", async () => {
		await probe(async ({ browser }) => {
			await browser.evaluate(`(() => {
				const original = history.replaceState;
				history.replaceState = function (state, title) {
					history.replaceState = original;
					try {
						return original.call(history, state, title, "http://[");
					} catch (error) {
						window.refused = error.name;
						throw error;
					}
				};
			})()`);
			await browser.click("[data-replace-twice]");
			await browser.wait("window.refused !== undefined");
			// The refusal is the click handler's error, as the browser reports it.
			browser.errors.splice(0);
			await browser.click(`[data-owner="a"] [data-open]`);
			await browser.wait("history.state?.p4sheet?.depth === 1");
			await browser.wait(`document.querySelector("[data-sheet-frame]") !== null`);
		});
	});

	it("the newest of two pushes during a close wins; a reload in the wait forgets both", async () => {
		await probe(async ({ browser }) => {
			for (const reload of [false, true]) {
				await browser.click(`[data-owner="a"] [data-open]`);
				await browser.settled("[data-sheet-frame]");
				await browser.evaluate(HOLD_FRAMES);
				await browser.evaluate(`document.querySelector("[data-push-twice]").click()`);
				if (reload) {
					await browser.reload();
					await browser.wait(
						`document.querySelector("[data-open]") !== null && history.state?.p4sheet === undefined`,
					);
				} else {
					await browser.evaluate("window.resumeFrames()");
					await browser.wait(`location.search.endsWith("newest=1")`);
					await browser.back();
					await browser.wait(`location.search === "?probe=sheets"`);
				}
				await browser.evaluate(FRAMES);
				assert.equal(await browser.evaluate("location.search"), "?probe=sheets", reload ? "reload" : "Back");
			}
		});
	});
});
