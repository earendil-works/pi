// The back stack of the coding app's flows in a browser (Mario: "really wonky interactions with pick and back button.
// It's really hard to understand the back stack"). The rule each case holds: every visible step is one history entry,
// Back undoes exactly the last one, a sheet closes on Back, a replace adds none, and no two entries in a row show the
// same screen. The cases, one run each (the flows are the same at both widths; the phone's has its drawer's steps):
// + New → a place of a kind opening with another app → Make opens it there in one step, Back returns to the coding app
// with the sheet closed, its row opens it there again and its ⋯ "Open in Coding" shows it in the coding app (phone);
// deleting the place one is on goes up to its parent in place, Back returning to where one was before (also when that
// was the parent: no second entry of it; phone); a place archived or removed by someone else while shown goes up the
// same way, past every place archived with it, on the real store (desktop). The rest is the component cases'
// (`back-stack.component.test.tsx`, ERNDL-1768). Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, Place, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";

/** The page's address now: its path and query. */
const HERE = "location.pathname + location.search";

/** Whether the page shows `selector`. */
const shows = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

/** Whether the page shows none of `selector`. */
const none = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) === null`;

/** The test app's app, which its kind `roam-test-app.app` opens with. */
const TEST_APP = "roam-test-app.app";

/** A world with the test app's kinds and apps. */
function world(viewport: Viewport): Promise<CodingWorld> {
	return codingWorld(viewport, "light", "owner", ["test/plugins/test-app"]);
}

/** The history's index now. */
async function index(w: CodingWorld): Promise<number> {
	return (await w.page.browser.history()).index;
}

/** Waits until the history's index is `at` (a traversal of the page's own lands a task later). */
async function landed(w: CodingWorld, at: number): Promise<void> {
	await eventually(
		() => index(w),
		(now) => now === at,
	);
}

/** Waits for the address `path`. */
function at(w: CodingWorld, path: string): Promise<void> {
	return w.page.browser.wait(`${HERE} === ${JSON.stringify(path)}`);
}

/** Opens the rail's drawer on a phone (a desktop's rail shows already). */
async function rail(w: CodingWorld, viewport: Viewport): Promise<void> {
	if (!viewport.phone) return;
	await w.page.browser.wait(shows("[data-coding-rail-open]"));
	await w.page.browser.click("[data-coding-rail-open]");
	// The drawer slides in: a tap aimed while it moves lands elsewhere.
	await w.page.browser.settled("[data-coding-drawer]");
	await w.page.browser.wait(shows("[data-coding-drawer] [data-coding-rail]"));
	// Its slide in ended: a tap aimed while it moves lands elsewhere.
	await w.page.browser.settled("[data-coding-drawer]");
}

/** Closes a phone's drawer with Back, where it is open (a desktop has none). */
async function closeDrawer(w: CodingWorld, viewport: Viewport): Promise<void> {
	if (!viewport.phone) return;
	await w.page.browser.wait(shows("[data-coding-drawer]"));
	await w.page.browser.back();
	await w.page.browser.wait(none("[data-coding-drawer]"));
}

/** Runs item `item` of the row `row`'s menu (its ⋯; a sheet on a phone). */
async function menu(w: CodingWorld, viewport: Viewport, row: string, item: string): Promise<void> {
	await rail(w, viewport);
	await w.page.browser.click(`[data-coding-item='${row}'] [data-coding-more]`);
	await w.page.browser.click(`[data-coding-action='${item}']`);
}

/** A place `name` made in `parent` by the world's maker. */
function place(w: CodingWorld, parent: WorkspaceId, name: string): Promise<WorkspaceId> {
	return w.store((store, ctx) =>
		store.makeWorkspace({ kind: Place.name, workspace: parent, name, input: {}, by: BY }, ctx),
	);
}

/** Checks the page and the server reported nothing. */
function clean(w: CodingWorld): void {
	assert.deepEqual(w.page.browser.errors, []);
	assert.deepEqual(w.page.server.errors, []);
}

describe("the coding app's back stack", { skip: BROWSER_SKIP }, () => {
	it("a place whose ancestor is archived while shown goes up past every place gone with it (desktop)", async () => {
		const w = await world(DESKTOP);
		try {
			const archived = await place(w, w.p3, "Archived away");
			const child = await place(w, archived, "Child");
			const grandchild = await place(w, child, "Grandchild");
			await w.page.open(w.at([w.pi]));
			const before = await index(w);
			await w.page.open(w.at([w.pi, w.p3, archived, child, grandchild]));
			await w.page.browser.wait(shows("[data-coding-app]"));
			// Its parent and grandparent gone with the archive: p3, not Pi, in place.
			await w.store((store, ctx) => store.setArchived({ parent: w.p3, workspace: archived, archived: true }, ctx));
			await at(w, w.at([w.pi, w.p3]));
			assert.equal(await index(w), before + 1);
			clean(w);
		} finally {
			await w.close();
		}
	});

	it("a place archived or removed by someone else while shown goes up to the nearest place left (desktop)", async () => {
		const w = await world(DESKTOP);
		try {
			const { browser } = w.page;
			const archived = await place(w, w.p3, "Archived away");
			const removed = await place(w, archived, "Removed inside");
			await w.page.open(w.at([w.pi]));
			const before = await index(w);
			await w.page.open(w.at([w.pi, w.p3, archived, removed]));
			await browser.wait(shows("[data-coding-app]"));
			await w.store((store, ctx) => store.removeWorkspace({ workspace: removed }, ctx));
			await at(w, w.at([w.pi, w.p3, archived]));
			assert.equal(await index(w), before + 1);
			await w.store((store, ctx) => store.setArchived({ parent: w.p3, workspace: archived, archived: true }, ctx));
			await at(w, w.at([w.pi, w.p3]));
			assert.equal(await index(w), before + 1);
			clean(w);
		} finally {
			await w.close();
		}
	});

	it("deleting the place one is on goes up to its parent in place; Back goes where one was before (phone)", async () => {
		const w = await world(PHONE);
		try {
			const { browser } = w.page;
			const gone = await place(w, w.p3, "Short-lived");
			const start = w.at([w.pi]);
			await w.page.open(start);
			const before = await index(w);
			await w.page.open(w.at([w.pi, w.p3, gone]));
			await browser.wait(shows("[data-coding-app]"));
			await menu(w, PHONE, gone, "pi.coding.remove");
			await browser.click("[data-things-confirm-go]");
			await at(w, w.at([w.pi, w.p3]));
			await browser.wait(none("[data-things-confirm-go]"));
			// A phone's drawer stays open over the parent, as after any row's delete; Back closes it.
			await closeDrawer(w, PHONE);
			// The gone place's entry became its parent's.
			await landed(w, before + 1);
			await browser.back();
			await at(w, start);
			// From its parent: the parent's entry is not repeated.
			const second = await place(w, w.p3, "Short-lived too");
			await w.page.open(w.at([w.pi, w.p3]));
			const parent = await index(w);
			// The parent's level opens as the address reaches it.
			await rail(w, PHONE);
			await browser.click(`[data-coding-row='${second}']`);
			await at(w, w.at([w.pi, w.p3, second]));
			await menu(w, PHONE, second, "pi.coding.remove");
			await browser.click("[data-things-confirm-go]");
			await at(w, w.at([w.pi, w.p3]));
			await closeDrawer(w, PHONE);
			await landed(w, parent);
			await browser.back();
			await at(w, start);
			clean(w);
		} finally {
			await w.close();
		}
	});

	// Mario's flow: coding app at Pi → + New → Game lab → Make → the lab's row → Back.
	it("+ New → a place opening with another app → Make: one step into it; Back to Coding, the sheet closed (phone)", async () => {
		const w = await world(PHONE);
		try {
			const { browser } = w.page;
			const start = w.at([w.pi]);
			await w.page.open(start);
			const before = await index(w);
			await rail(w, PHONE);
			await browser.click("[data-coding-new-more]");
			await browser.click("[data-coding-new-entry='any']");
			// A kind with no make step and no input is made at once, and opens.
			await browser.click(`[data-things-make='${TEST_APP}']`);
			await browser.wait(`location.search === "?app=${TEST_APP}" && ${shows(`[data-app='${TEST_APP}']`)}`);
			const made = (await browser.evaluate<string>("location.pathname")).split("/").at(-1) as WorkspaceId;
			assert.equal(await index(w), before + 1, "the make took the sheet's entry");
			await browser.back();
			await at(w, start);
			await browser.wait(shows("[data-coding-app]"));
			assert.equal(await index(w), before);
			await browser.evaluate("new Promise((done) => setTimeout(done, 300))");
			assert.equal(await browser.evaluate(none("[data-things-add-thing]")), true, "the sheet stays closed");
			// Its row opens it in its own app again, one step; Back returns.
			await rail(w, PHONE);
			await browser.click(`[data-coding-row='${made}']`);
			await at(w, pathTo([w.pi, made], `?app=${TEST_APP}`));
			assert.equal(await index(w), before + 1);
			await browser.back();
			await at(w, start);
			// Its ⋯ "Open in Coding" shows it in the coding app (a push); Back returns.
			await menu(w, PHONE, made, "pi.coding.open-in");
			await at(w, w.at([w.pi, made]));
			await browser.wait(shows("[data-coding-app]"));
			assert.equal(await index(w), before + 1);
			await browser.back();
			await at(w, start);
			clean(w);
		} finally {
			await w.close();
		}
	});
});
