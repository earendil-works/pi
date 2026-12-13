// The back stack of the coding app's flows, in a browser at a phone's and a desktop's width (Mario: "really wonky
// interactions with pick and back button. It's really hard to understand the back stack"). The rule each case holds:
// every visible step is one history entry, Back undoes exactly the last one, a sheet closes on Back, a replace adds
// none, and no two entries in a row show the same screen. The cases: + New → a place of a kind opening with another app
// → Make opens it there in one step, Back returns to the coding app with the sheet closed, its row opens it there again
// and its ⋯ "Open in Coding" shows it in the coding app; a row of the screen shown makes no entry; a place's
// `/settings` address is the generic Settings face, while a link to a place's or a thing's Settings from the coding app
// shows them in the app, its arrival address replaced in place; a thing from above's "Edit where it lives" opens its
// Settings in the coding app at its place in one step; deleting the place one is on goes up to its parent in place,
// Back returning to where one was before (also when that was the parent: no second entry of it); a place archived or
// removed by someone else while shown goes up the same way, past every place archived with it; a session's side view
// toggled on and off, or a view's × on a phone, leaves no entry to Back through. Skipped without `P4_BROWSER_TESTS=1`
// and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, PHONE, Place, type Viewport } from "@earendil-works/p4/v1/testing";
import { CodingToolsKind } from "@earendil-works/p4/v1/tools";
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

/** The test app's app, which its kind `p4-test-app.app` opens with. */
const TEST_APP = "p4-test-app.app";

const LOOKS: readonly Viewport[] = [DESKTOP, PHONE];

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
	await w.page.browser.click(`[data-coding-row='${row}'] ~ [data-coding-more]`);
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
	it("a phone's × on the shown view shows Chat, not the view beside it, in place", async () => {
		const w = await world(PHONE);
		try {
			const { browser } = w.page;
			const notebook = await w.page.server.host.root(
				async (ctx) =>
					(
						await makeThing(
							await ctx.get(Things, {}),
							NotesKind,
							{ workspace: w.deployFix, name: "Plan", input: {}, by: BY },
							ctx,
						)
					).thing,
				context,
			);
			const session = w.at([w.pi, w.p3, w.deployFix]);
			await w.page.open(pathTo([w.pi, w.p3, w.deployFix], `/-/~thing/${notebook}?app=pi.coding.app`));
			await browser.wait(shows("[data-coding-side-toggle]"));
			const before = await index(w);
			// From one view to another on a phone: a replace.
			await browser.click("[data-coding-side-toggle]");
			await browser.wait(`location.pathname.includes("/-/~side/")`);
			assert.equal(await index(w), before);
			await browser.click("[data-coding-chip-close^='side:']");
			await at(w, session);
			assert.equal(await index(w), before);
			clean(w);
		} finally {
			await w.close();
		}
	});

	for (const viewport of LOOKS) {
		const form = viewport.phone ? "phone" : "desktop";

		// Mario's flow: coding app at Pi → + New → Game lab → Make → the lab's row → Back.
		it(`+ New → a place opening with another app → Make: one step into it; Back to Coding, the sheet closed (${form})`, async () => {
			const w = await world(viewport);
			try {
				const { browser } = w.page;
				const start = w.at([w.pi]);
				await w.page.open(start);
				const before = await index(w);
				await rail(w, viewport);
				await browser.click("[data-coding-new]");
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
				await rail(w, viewport);
				await browser.click(`[data-coding-row='${made}']`);
				await at(w, pathTo([w.pi, made], `?app=${TEST_APP}`));
				assert.equal(await index(w), before + 1);
				await browser.back();
				await at(w, start);
				// Its ⋯ "Open in Coding" shows it in the coding app (a push); Back returns.
				await menu(w, viewport, made, "pi.coding.open-in");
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

		it(`a row of the screen shown makes no entry; its drawer closes (${form})`, async () => {
			const w = await world(viewport);
			try {
				const { browser } = w.page;
				const start = w.at([w.pi]);
				await w.page.open(start);
				const before = await index(w);
				await rail(w, viewport);
				await browser.click(`[data-coding-row='${w.loose}']`);
				await at(w, w.at([w.pi, w.loose]));
				await browser.wait(shows(`[data-coding-session='${w.loose}']`));
				assert.equal(await index(w), before + 1);
				await rail(w, viewport);
				await browser.click(`[data-coding-row='${w.loose}']`);
				await browser.wait(none("[data-coding-drawer]"));
				await browser.evaluate("new Promise((done) => setTimeout(done, 300))");
				assert.equal(await index(w), before + 1, "no second entry of the same screen");
				await browser.back();
				await at(w, start);
				clean(w);
			} finally {
				await w.close();
			}
		});

		it(`a /settings address is the generic face; a link to Settings from the app shows them in the app, in place (${form})`, async () => {
			const w = await world(viewport);
			try {
				const { browser } = w.page;
				const tools = await w.store(async (store, ctx) => {
					const rows = await store.placesIn(w.pi, ctx);
					return rows.find((row) => row.kind === CodingToolsKind.name)!.thing;
				});
				// A typed `/settings` address: the generic face, no app drawing it.
				await w.page.open(pathTo([w.pi, w.p3], "/settings"));
				await browser.wait(shows("[data-things-settings]"));
				assert.equal(await browser.evaluate(none("[data-coding-app]")), true);
				// A link to its Settings from the coding app (its arrival address): the app's own Settings piece, in place.
				await w.page.open(`/at/w/${w.p3}/settings?from=pi.coding.app`);
				const loaded = await index(w);
				await at(w, pathTo([w.pi, w.p3], "/-/~settings?app=pi.coding.app"));
				await browser.wait(shows("[data-coding-app] [data-things-settings]"));
				assert.equal(await index(w), loaded, "replaced in place");
				await w.page.open(`/at/w/${w.pi}/t/${tools}/settings?from=pi.coding.app`);
				await at(w, pathTo([w.pi], `/t/${tools}/-/~settings?app=pi.coding.app`));
				await browser.wait(shows("[data-coding-app] [data-coding-hosted-settings]"));
				clean(w);
			} finally {
				await w.close();
			}
		});

		it(`a thing from above's "Edit where it lives" opens its Settings in the coding app where it lives, Back returning (${form})`, async () => {
			const w = await world(viewport);
			try {
				const { browser } = w.page;
				const tools = await w.store(async (store, ctx) => {
					const rows = await store.placesIn(w.pi, ctx);
					return rows.find((row) => row.kind === CodingToolsKind.name)!.thing;
				});
				const above = pathTo([w.pi, w.p3], `/t/${tools}/-/~settings?app=pi.coding.app`);
				await w.page.open(above);
				await browser.wait(shows("[data-coding-app] [data-things-thing-settings='above']:not([data-drawing])"));
				const before = await index(w);
				await browser.settled("[data-things-where-it-lives]");
				await browser.click("[data-things-where-it-lives]");
				await at(w, pathTo([w.pi], `/t/${tools}/-/~settings?app=pi.coding.app`));
				await browser.wait(shows("[data-coding-app] [data-things-thing-settings='here']"));
				assert.equal(await index(w), before + 1, "one step");
				await browser.back();
				await at(w, above);
				await landed(w, before);
				await browser.wait(shows("[data-coding-app] [data-things-thing-settings='above']"));
				clean(w);
			} finally {
				await w.close();
			}
		});

		it(`a notebook opened from Settings stays in Settings in the coding app, below a place opening with another app (${form})`, async () => {
			const w = await world(viewport);
			try {
				const { browser } = w.page;
				const notebook = await w.page.server.host.root(
					async (ctx) =>
						(
							await makeThing(
								await ctx.get(Things, {}),
								NotesKind,
								{ workspace: w.p3, name: "Plan", input: {}, by: BY },
								ctx,
							)
						).thing,
					context,
				);
				await w.store((store, ctx) =>
					store.setOpensWith({ workspace: w.p3, opensWith: { kind: "app", app: TEST_APP as never } }, ctx),
				);
				const settings = pathTo([w.pi, w.p3], "/-/~settings?app=pi.coding.app");
				await w.page.open(settings);
				await browser.wait(shows("[data-coding-app] [data-things-settings]"));
				const before = await index(w);
				await browser.click(`[data-things-row='${notebook}']`);
				await browser.click("[data-things-row-open]");
				await at(w, pathTo([w.pi, w.p3], `/t/${notebook}/-/~settings?app=pi.coding.app`));
				await browser.wait(shows("[data-coding-app] [data-things-thing-settings]"));
				assert.equal(await index(w), before + 1, "the row's sheet's entry became the thing's");
				await browser.back();
				await at(w, settings);
				clean(w);
			} finally {
				await w.close();
			}
		});

		it(`deleting the place one is on goes up to its parent in place; Back goes where one was before (${form})`, async () => {
			const w = await world(viewport);
			try {
				const { browser } = w.page;
				const gone = await place(w, w.p3, "Short-lived");
				const start = w.at([w.pi]);
				await w.page.open(start);
				const before = await index(w);
				await w.page.open(w.at([w.pi, w.p3, gone]));
				await browser.wait(shows("[data-coding-app]"));
				await menu(w, viewport, gone, "pi.coding.remove");
				await browser.click("[data-things-confirm-go]");
				await at(w, w.at([w.pi, w.p3]));
				await browser.wait(none("[data-things-confirm-go]"));
				// A phone's drawer stays open over the parent, as after any row's delete; Back closes it.
				await closeDrawer(w, viewport);
				// The gone place's entry became its parent's.
				await landed(w, before + 1);
				await browser.back();
				await at(w, start);
				// From its parent: the parent's entry is not repeated.
				const second = await place(w, w.p3, "Short-lived too");
				await w.page.open(w.at([w.pi, w.p3]));
				const parent = await index(w);
				// The parent's level opens as the address reaches it.
				await rail(w, viewport);
				await browser.click(`[data-coding-row='${second}']`);
				await at(w, w.at([w.pi, w.p3, second]));
				await menu(w, viewport, second, "pi.coding.remove");
				await browser.click("[data-things-confirm-go]");
				await at(w, w.at([w.pi, w.p3]));
				await closeDrawer(w, viewport);
				await landed(w, parent);
				await browser.back();
				await at(w, start);
				clean(w);
			} finally {
				await w.close();
			}
		});

		it(`a place archived or removed by someone else while shown goes up to the nearest place left (${form})`, async () => {
			const w = await world(viewport);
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
				await w.store((store, ctx) =>
					store.setArchived({ parent: w.p3, workspace: archived, archived: true }, ctx),
				);
				await at(w, w.at([w.pi, w.p3]));
				assert.equal(await index(w), before + 1);
				clean(w);
			} finally {
				await w.close();
			}
		});

		it(`a place whose ancestor is archived while shown goes up past every place gone with it (${form})`, async () => {
			const w = await world(viewport);
			try {
				const archived = await place(w, w.p3, "Archived away");
				const child = await place(w, archived, "Child");
				const grandchild = await place(w, child, "Grandchild");
				await w.page.open(w.at([w.pi]));
				const before = await index(w);
				await w.page.open(w.at([w.pi, w.p3, archived, child, grandchild]));
				await w.page.browser.wait(shows("[data-coding-app]"));
				// Its parent and grandparent gone with the archive: p3, not Pi, in place.
				await w.store((store, ctx) =>
					store.setArchived({ parent: w.p3, workspace: archived, archived: true }, ctx),
				);
				await at(w, w.at([w.pi, w.p3]));
				assert.equal(await index(w), before + 1);
				clean(w);
			} finally {
				await w.close();
			}
		});

		it(`a session's side view opened and closed leaves no entry to Back through (${form})`, async () => {
			const w = await world(viewport);
			try {
				const { browser } = w.page;
				const start = w.at([w.pi]);
				const session = w.at([w.pi, w.p3, w.deployFix]);
				await w.page.open(start);
				await w.page.open(session);
				const before = await index(w);
				await browser.wait(shows("[data-coding-side-toggle]"));
				await browser.click("[data-coding-side-toggle]");
				await browser.wait(`location.pathname.includes("/-/~side/")`);
				assert.equal(await index(w), before + 1);
				// A desktop closes it with its toggle; a phone with the shown chip's ×, which shows Chat.
				await browser.click(viewport.phone ? "[data-coding-chip-close^='side:']" : "[data-coding-side-toggle]");
				await at(w, session);
				await landed(w, before);
				await browser.back();
				await at(w, start);
				clean(w);
			} finally {
				await w.close();
			}
		});
	}
});
