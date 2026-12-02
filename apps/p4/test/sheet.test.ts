// The sheet coordinator (`src/api/v1/sheet.ts`) on a recorded history: nested sheets and Back; a `close()` closes its
// owner's topmost sheet and those above, a second one while the first is pending does nothing; `finish` pops every
// sheet entry before its navigation runs (a picker over a confirm choosing B leaves `previous, A, B`); Forward onto a
// closed sheet's entry goes back to the deepest live entry; a page loaded on a sheet entry (a reload on A+2) goes back
// to A; ids are their owner's: two owners with one id open apart; an open id opened again pushes nothing; an open while
// a go is pending runs after it; a window's coordinator goes with its window (garbage). In a browser, on the base probe (`test/plugins/base-probe/`), at the phone's and the
// desktop's width: `useSheet` with `SheetFrame` (a modal wide, a full-screen drawer narrow), two components with one
// id, Back, Forward, the close button, Escape, a reload on a sheet entry and `finish` on the real history; an address
// replaced in place while a sheet is open keeps the sheet's entry, so a reload still returns to its base.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, openPage, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { SHEET_STATE, SheetCoordinator, type SheetWindow, sheetsOf } from "../src/api/v1/sheet.ts";
import { collected, eventually } from "./until.ts";

/** A browser's history as the coordinator sees it: entries with a URL and a state, popstate after each traversal. */
class RecordedWindow implements SheetWindow {
	readonly entries: { url: string; state: unknown }[];
	index: number;
	gos = 0;
	readonly #listeners: (() => void)[] = [];
	readonly history = {
		state: undefined as unknown,
		pushState: (state: unknown, _unused: string, url?: string) => {
			this.entries.splice(this.index + 1);
			this.entries.push({ url: url ?? this.url, state });
			this.index += 1;
			this.#sync();
		},
		go: (delta?: number) => {
			this.gos += 1;
			// A traversal is asynchronous in a browser: its popstate comes in a later task.
			setTimeout(() => this.traverse(delta ?? 0), 0);
		},
	};

	constructor(entries: readonly { url: string; state?: unknown }[], index = entries.length - 1) {
		this.entries = entries.map(({ url, state }) => ({ url, state: state ?? null }));
		this.index = index;
		this.#sync();
	}

	get url(): string {
		return this.entries[this.index]!.url;
	}

	addEventListener(_type: "popstate", listener: () => void): void {
		this.#listeners.push(listener);
	}

	/** The frames asked for and not yet run: `paint` runs them, one frame at a time. */
	#frames: (() => void)[] = [];

	requestAnimationFrame(callback: () => void): number {
		this.#frames.push(callback);
		return this.#frames.length;
	}

	/** Paints `count` frames: each runs the callbacks asked for before it (one asked during a frame runs in the next). */
	paint(count = 2): void {
		for (let frame = 0; frame < count; frame++) for (const callback of this.#frames.splice(0)) callback();
	}

	/** The person's Back, Forward, or a `go`: the entry `delta` away, then popstate. */
	traverse(delta: number): void {
		this.index = Math.max(0, Math.min(this.entries.length - 1, this.index + delta));
		this.#sync();
		for (const listener of this.#listeners) listener();
	}

	/** A navigation (the base's `navigate`): a new entry with no state. */
	navigate(url: string): void {
		this.history.pushState(null, "", url);
	}

	/** The depth of the entry shown (0: the base entry). */
	depth(): number {
		const state = this.history.state as { [SHEET_STATE]?: { depth: number } } | null;
		return state?.[SHEET_STATE]?.depth ?? 0;
	}

	#sync(): void {
		this.history.state = this.entries[this.index]!.state;
	}
}

/** Waits until the coordinator has no go pending: the recorded window shows `depth`. */
const settled = (window: RecordedWindow, depth: number) =>
	eventually(
		() => window.depth(),
		(at) => at === depth,
		2000,
	);

describe("sheets in the history", () => {
	it("nests: each open is an entry with the same address; Back closes the topmost first", async () => {
		const window = new RecordedWindow([{ url: "/w/a" }]);
		const sheets = new SheetCoordinator(window);
		sheets.open("p:add");
		sheets.open("q:confirm");
		window.paint(4);
		assert.deepEqual(sheets.stack, ["p:add", "q:confirm"]);
		assert.deepEqual(
			window.entries.map(({ url }) => url),
			["/w/a", "/w/a", "/w/a"],
		);
		window.traverse(-1);
		assert.deepEqual(sheets.stack, ["p:add"]);
		window.traverse(-1);
		assert.deepEqual(sheets.stack, []);
	});

	it("close() closes its owner's topmost sheet and those above it; a second close while one is pending does nothing", async () => {
		const window = new RecordedWindow([{ url: "/w/a" }]);
		const sheets = new SheetCoordinator(window);
		sheets.open("p:add");
		sheets.open("q:confirm");
		window.paint(4);
		sheets.close("p");
		sheets.close("q");
		assert.equal(window.gos, 0, "hidden first, the go after that was painted");
		window.paint();
		assert.equal(window.gos, 1);
		await settled(window, 0);
		assert.deepEqual(sheets.stack, []);
		sheets.close("p");
		assert.equal(window.gos, 1, "nothing open: nothing to close");
	});

	// Mario on his phone, ERNDL-1271 (D593): a back transition shows an entry as it was last painted.
	it("moves the history only from a painted state without the sheet: an open pushes, then shows; a close hides, then goes", async () => {
		const window = new RecordedWindow([{ url: "/w/a" }]);
		const sheets = new SheetCoordinator(window);
		sheets.open("p:add");
		assert.equal(window.entries.length, 2, "the entry is pushed at once");
		assert.deepEqual(sheets.stack, [], "the sheet is not shown before the page left was painted without it");
		window.paint(1);
		assert.deepEqual(sheets.stack, []);
		window.paint(1);
		assert.deepEqual(sheets.stack, ["p:add"]);
		sheets.close("p");
		assert.deepEqual(sheets.stack, [], "hidden at once");
		window.paint(1);
		assert.equal(window.gos, 0, "not before the hidden state was painted");
		window.paint(1);
		assert.equal(window.gos, 1);
		await settled(window, 0);
		// A quick Back before an open's sheet shows: it never shows.
		sheets.open("p:add");
		window.traverse(-1);
		window.paint();
		assert.deepEqual(sheets.stack, []);
	});

	it("finish pops every sheet entry before its navigation: a picker over a confirm choosing B leaves previous, A, B", async () => {
		const window = new RecordedWindow([{ url: "/w/previous" }, { url: "/w/a" }]);
		const sheets = new SheetCoordinator(window);
		sheets.open("p:confirm");
		sheets.open("q:picker");
		window.paint(4);
		let ran = 0;
		sheets.finish(() => {
			ran += 1;
			window.navigate("/w/b");
		});
		sheets.finish(() => assert.fail("a second finish while one is pending is ignored"));
		assert.deepEqual(sheets.stack, [], "hidden at once");
		window.paint();
		assert.equal(ran, 0, "not before the popstate");
		await eventually(
			() => ran,
			(count) => count === 1,
			2000,
		);
		assert.deepEqual(
			window.entries.map(({ url }) => url),
			["/w/previous", "/w/a", "/w/b"],
		);
		assert.deepEqual(sheets.stack, []);
		sheets.finish(() => {
			ran += 1;
		});
		assert.equal(ran, 2, "with no sheet open it runs at once");
	});

	it("Forward onto a closed sheet's entry goes back to the deepest live entry; the sheet below stays open", async () => {
		const window = new RecordedWindow([{ url: "/w/a" }]);
		const sheets = new SheetCoordinator(window);
		sheets.open("p:add");
		sheets.open("q:confirm");
		window.paint(4);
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
		const window = new RecordedWindow([
			{ url: "/w/previous" },
			{ url: "/w/a", state: { view: "kept" } },
			{ url: "/w/a", state: { view: "kept", [SHEET_STATE]: { key: "r1:add", depth: 1 } } },
			{ url: "/w/a", state: { view: "kept", [SHEET_STATE]: { key: "r2:confirm", depth: 2 } } },
		]);
		const sheets = new SheetCoordinator(window);
		await settled(window, 0);
		assert.equal(window.index, 1);
		assert.equal(window.url, "/w/a");
		assert.deepEqual(sheets.stack, []);
	});

	it("keys sheets by owner: two owners with one id open apart; an open id opened again pushes nothing", () => {
		const window = new RecordedWindow([{ url: "/w/a", state: { view: "kept" } }]);
		const sheets = new SheetCoordinator(window);
		sheets.open("r1:new-session");
		sheets.open("r1:new-session");
		window.paint(4);
		assert.equal(window.entries.length, 2);
		assert.equal(sheets.isOpen("r1:new-session"), true);
		assert.equal(sheets.isOpen("r2:new-session"), false);
		assert.deepEqual(window.history.state, { view: "kept", [SHEET_STATE]: { key: "r1:new-session", depth: 1 } });
	});

	it("an open while a go is pending runs once the go landed", async () => {
		const window = new RecordedWindow([{ url: "/w/a" }]);
		const sheets = new SheetCoordinator(window);
		sheets.open("p:add");
		window.paint();
		sheets.close("p");
		sheets.open("q:invite");
		assert.deepEqual(sheets.stack, []);
		window.paint();
		// The go lands (a later task), then the queued open pushes its entry.
		await eventually(
			() => (window.history.state as { [SHEET_STATE]?: { key: string } } | null)?.[SHEET_STATE]?.key,
			(key) => key === "q:invite",
			2000,
		);
		window.paint();
		assert.deepEqual(sheets.stack, ["q:invite"]);
		assert.equal(window.entries.length, 2, "the closed sheet's entry was replaced");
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
