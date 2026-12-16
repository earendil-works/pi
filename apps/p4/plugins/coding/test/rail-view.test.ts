// The rail's views (`rail-view.tsx`, `rail-row-view.tsx`, `rail-menu.tsx`, `rail-dialogs.tsx`) in a browser on the
// real server: every rail fixture drawn on a phone (rows, folds, things here then "from above" (grouped by kind, a
// group of two behind its own fold, its name pressing as a link does) and "hidden" behind their folds, greyed with no
// lock or "from", a rail without the coding plugin's sections); levels' places by name and sessions by newest
// activity, a level made appearing live; a click steps to the row's full path with the app kept (its arrival address
// pushed, then replaced) and Back steps back; on a phone ☰ opens the drawer as one entry, Back closes it, a pick
// navigates leaving no drawer entry; a guest of one session sees the levels above it as text and no + New; the row menu
// on right click and ⋯ (desktop) and from its ⋯ as the row's sheet (phone; Back closes it first), its Rename in place
// (no Save, the name's bound) and Archive; a place opening with Home: its name whole or cut but always shown, Home's
// small mark after it in its link, a tap on the mark opening Home there, its ⋯ "Open in Coding" showing it in the coding
// app once; the root's Archive listing a session archived inside a project "in" it (on a phone its ⋯ alone, a touch
// target; a long place name cut first), Restore from its ⋯ bringing it back, Delete removing it after its one question
// (from its ⋯ on a phone, from the line's own Delete on a desktop), its list kept across navigation.
// The rest is page stand-ins' (`rail-view.stand-ins.test.tsx`, `rail-states.test.tsx`, ERNDL-1768).

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, epochNow, epochPlus } from "@earendil-works/p4/v1";
import { setRowFacts, Things } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, Place, SHOTS } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { homeFolder } from "../../../test/home-folder.ts";
import { pathTo, recordFrames, sentHolds } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { Project } from "../contract.ts";
import { PROVIDER_INTERFACE, RAIL, railFixtures } from "../fixtures/rail.ts";
import { CodingApp } from "../plugin.ts";
import { fixturePage } from "./fixture-world.ts";

/** The page's address now: its path and query. */
const HERE = "location.pathname + location.search";

/** Records the type of each navigation from now on in `window.navs`. */
const RECORD_NAVS = `void (window.navs = [], navigation.addEventListener("navigate", (e) => window.navs.push(e.navigationType)))`;

describe("the rail", { skip: BROWSER_SKIP }, () => {
	it("lists levels and sessions live, and a click pushes the row's address in the app (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const alphaFolder = await homeFolder(w.page.server, "a");
			await w.page.open(w.at([w.pi]));
			await browser.wait(`document.querySelector("[data-coding-sidebar] [data-coding-row='${w.loose}']") !== null`);
			// A project made meanwhile shows live, by name before p3.
			const alpha = await w.store((store, ctx) =>
				store.makeWorkspace(
					{ kind: Project.name, workspace: w.pi, name: "alpha", input: { folder: alphaFolder }, by: BY },
					ctx,
				),
			);
			await browser.wait(`document.querySelector("[data-coding-item='${alpha}']") !== null`);
			const levels = await browser.evaluate<string[]>(
				`[...document.querySelectorAll("[data-coding-level='${w.pi}'] [data-coding-item-of='place']")].filter((e) => e.parentElement.closest("[data-coding-level]").dataset.codingLevel === "${w.pi}").map((e) => e.dataset.codingItem)`,
			);
			assert.deepEqual(levels, [alpha, w.p3]);
			// Sessions newest first: Loose ends touched later than a new one goes above it.
			const later = await w.store((store, ctx) =>
				store.makeWorkspace(
					{ kind: SessionWorkspace.name, workspace: w.pi, name: "Later", input: {}, by: BY },
					ctx,
				),
			);
			await browser.wait(`document.querySelector("[data-coding-row='${later}']") !== null`);
			await w.page.server.host.root(async (ctx) => {
				const facts = {
					touchedAt: epochPlus(epochNow(), 60_000),
					attention: "none",
					summary: { run: "idle", busy: 0, answeredAt: 0 },
				} as const;
				await setRowFacts(await ctx.get(Things, {}), SessionWorkspace, { row: w.loose, ...facts }, ctx);
			}, context);
			await browser.wait(
				`[...document.querySelectorAll("[data-coding-level='${w.pi}'] [data-coding-item-of='session']")].filter((e) => e.parentElement.closest("[data-coding-level]").dataset.codingLevel === "${w.pi}").map((e) => e.dataset.codingItem).join() === "${w.loose},${later}"`,
			);
			// The sessions first, then the places.
			assert.deepEqual(await browser.evaluate(itemsAt(w.pi)), [w.loose, later, alpha, w.p3]);
			await browser.click(`[data-coding-fold='${w.p3}']`);
			await browser.wait(`document.querySelector("[data-coding-row='${w.deployFix}']") !== null`);
			// One step: the row's arrival address pushed, replaced in place by the app's full address once it is located.
			await browser.evaluate(RECORD_NAVS);
			await browser.click(`[data-coding-row='${w.deployFix}']`);
			await browser.wait(`${HERE} === ${JSON.stringify(w.at([w.pi, w.p3, w.deployFix]))}`);
			await browser.wait(`document.querySelector("[data-coding-session='${w.deployFix}']") !== null`);
			assert.deepEqual(await browser.evaluate("window.navs"), ["push", "replace"]);
			await browser.back();
			await browser.wait(`${HERE} === ${JSON.stringify(w.at([w.pi]))}`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("opens the drawer with ☰ as one entry; a pick leaves no drawer entry (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			const start = w.at([w.pi, w.p3]);
			await w.page.open(start);
			await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
			const before = (await browser.history()).index;
			await browser.click("[data-coding-rail-open]");
			// The drawer slides in: a tap aimed while it moves lands elsewhere.
			await browser.settled("[data-coding-drawer]");
			await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
			await browser.back();
			await browser.wait(`document.querySelector("[data-coding-drawer]") === null`);
			assert.equal(await browser.evaluate(HERE), start);
			await browser.click("[data-coding-rail-open]");
			// The drawer slides in: a tap aimed while it moves lands elsewhere.
			await browser.settled("[data-coding-drawer]");
			await browser.wait(
				`document.querySelector("[data-coding-drawer] [data-coding-row='${w.deployFix}']") !== null`,
			);
			await browser.click(`[data-coding-drawer] [data-coding-row='${w.deployFix}']`);
			await browser.wait(`document.querySelector("[data-coding-session='${w.deployFix}']") !== null`);
			await browser.wait(`document.querySelector("[data-coding-drawer]") === null`);
			assert.equal((await browser.history()).index, before + 1);
			await browser.back();
			await browser.wait(`${HERE} === ${JSON.stringify(start)}`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("shows a guest of one session the levels above it as text (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "guest");
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("[data-coding-inert='${w.p3}']") !== null`);
			await browser.wait(`document.querySelector("[data-coding-row='${w.deployFix}']") !== null`);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-coding-row='${w.loose}']") === null`),
				true,
			);
			assert.equal(await browser.evaluate(`document.querySelector("[data-coding-new]") === null`), true);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});

/** The ids of level `level`'s own items in the rail, in order (not those of a level below one of them). */
const itemsAt = (level: string) =>
	`[...document.querySelectorAll("[data-coding-level='${level}'] [data-coding-item]")].filter((e) => e.parentElement.closest("[data-coding-level]").dataset.codingLevel === "${level}").map((e) => e.dataset.codingItem)`;

/** Whether the page shows `selector`. */
const shows = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

/** Whether the page shows none of `selector`. */
const none = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) === null`;

describe("the rail over its fixtures", { skip: BROWSER_SKIP }, () => {
	it("draws every state (phone)", async () => {
		const page = await fixturePage(PHONE);
		try {
			const { browser } = page;
			for (const name of Object.keys(railFixtures)) {
				await page.open(`/?view=rail&fixture=${name}`);
				await browser.wait(shows(`[data-fixture-page="rail:${name}"]`));
				await browser.wait(shows("[data-coding-rail]"));
			}
			// The tree's rows, folds and switches.
			await page.open("/?view=rail&fixture=tree");
			await browser.wait(
				shows("[data-coding-row='ws-experiments'] ~ [data-coding-opens-in], [data-coding-opens-in]"),
			);
			await browser.wait(shows("[data-coding-fold='ws-pi'][aria-expanded='true']"));
			await browser.wait(shows("[data-coding-row='ws-fix-deploy']"));
			// Things: after the level's sessions and places, here, then those from above behind one fold (greyed, no
			// lock and no "from"), grouped there (the two providers behind their group's fold), the hidden ones behind
			// another.
			await page.open("/?view=rail&fixture=things");
			await browser.wait(shows("[data-coding-thing='th-defaults']"));
			assert.deepEqual(await browser.evaluate(itemsAt(RAIL.project)), [
				RAIL.fixDeploy,
				RAIL.rateLimit,
				RAIL.defaults,
				RAIL.plan,
			]);
			const fold = (which: string) => `[data-coding-level='${RAIL.project}'] [data-coding-things-fold='${which}']`;
			await browser.click(fold("above"));
			await browser.wait(shows(`[data-coding-folded='above'][data-coding-item='${RAIL.tools}']`));
			assert.equal(await browser.evaluate(none(`[data-coding-item='${RAIL.anthropic}']`)), true);
			const group = `[data-coding-level='${RAIL.project}'] [data-coding-group-item='${PROVIDER_INTERFACE}']`;
			assert.equal(await browser.text(`${group} [data-coding-group-name]`), "app", "its title alone, no count");
			// Its name presses as a place's link does (the pointer), folding it; its fold after the name, as a place's.
			assert.equal(
				await browser.evaluate(
					`getComputedStyle(document.querySelector("${group} [data-coding-group-name]")).cursor`,
				),
				"pointer",
			);
			await browser.click(`${group} [data-coding-group-name]`);
			await browser.wait(shows(`${group} [data-coding-things-group][aria-expanded='true']`));
			await browser.click(`${group} [data-coding-things-group]`);
			await browser.wait(shows(`${group} [data-coding-things-group][aria-expanded='false']`));
			await browser.click(`${group} [data-coding-things-group]`);
			await browser.wait(shows(`[data-coding-folded='above'][data-coding-item='${RAIL.anthropic}']`));
			await browser.wait(shows(`[data-coding-folded='above'][data-coding-item='${RAIL.openai}']`));
			await browser.screenshot(join(SHOTS, "rail-things-groups-phone.png"));
			assert.equal(await browser.evaluate(none("[data-coding-level] [data-things-from]")), true);
			assert.equal(await browser.evaluate(none("[data-coding-folded='hidden']")), true);
			await browser.click(fold("hidden"));
			await browser.wait(shows("[data-coding-folded='hidden'][data-coding-item='th-hidden']"));
			// The coding plugin's entries left out: nothing below the top.
			await page.open("/?view=rail&fixture=noSections");
			await browser.wait(shows("[data-fixture-page='rail:noSections'] [data-coding-new]"));
			assert.equal(await browser.evaluate(none("[data-coding-section]")), true);
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});

describe("the rail's Archive", { skip: BROWSER_SKIP }, () => {
	it("lists a session archived inside a project, in it; Restore brings it back, Delete removes it (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			const archive = () =>
				w.store((store, ctx) => store.setArchived({ parent: w.p3, workspace: w.deployFix, archived: true }, ctx));
			await archive();
			await w.page.open(w.at([w.pi]));
			await browser.wait(shows("[data-coding-rail-open]"));
			await browser.click("[data-coding-rail-open]");
			// The drawer slides in: a tap aimed while it moves lands elsewhere.
			await browser.settled("[data-coding-drawer]");
			await browser.wait(shows("[data-coding-archive-fold]"));
			await browser.click("[data-coding-archive-fold]");
			const row = `[data-coding-archived-row='${w.deployFix}']`;
			await browser.wait(shows(`${row} [data-coding-archived-in='${w.p3}']`));
			assert.equal(await browser.text(`${row} [data-coding-archived-in]`), "in p3");
			await browser.screenshot(join(SHOTS, "rail-archive-phone.png"));
			// On a phone the row ends in its time and its ⋯ alone, a full touch target.
			await browser.wait(shows(`${row} [data-coding-archived-at]`));
			const heights = await browser.evaluate<number[]>(
				`[...document.querySelectorAll(${JSON.stringify(`${row} button`)})].map((b) => b.getBoundingClientRect().height)`,
			);
			assert.equal(heights.length, 1);
			for (const height of heights) assert.ok(height >= 40, `a button is ${height}px high`);
			// A long place name gives way first: it ends in an ellipsis, the name stays whole.
			await w.store((store, ctx) => store.renameWorkspace({ workspace: w.p3, name: "p3 ".repeat(40) }, ctx));
			await browser.wait(
				`document.querySelector(${JSON.stringify(`${row} [data-coding-archived-in]`)})?.textContent.length > 100`,
			);
			const [name, place] = await browser.evaluate<[boolean, boolean]>(`(() => {
				const cut = (node) => node.scrollWidth > node.clientWidth;
				const row = document.querySelector(${JSON.stringify(row)});
				return [cut(row.querySelector("[data-coding-archived-name]")), cut(row.querySelector("[data-coding-archived-in]"))];
			})()`);
			assert.deepEqual({ name, place }, { name: false, place: true });
			// Restore from the row's sheet.
			const action = (id: string) => `[data-coding-menu-sheet] [data-coding-action='${id}']`;
			await browser.click(`${row} [data-coding-more]`);
			await browser.wait(shows(action("pi.coding.restore")));
			await browser.click(action("pi.coding.restore"));
			await browser.wait(none(row));
			await browser.wait(none("[data-coding-menu-sheet]"));
			await w.page.server.host.root(async (ctx) => {
				const [line] = await (await ctx.get(Things, {})).archivedOf({ workspaces: [w.deployFix] }, ctx);
				assert.equal(line?.archived, false);
			}, context);
			// Archived again, then deleted: the one question, then gone for good.
			await archive();
			await browser.wait(shows(row));
			await browser.click(`${row} [data-coding-more]`);
			await browser.wait(shows(action("pi.coding.remove")));
			await browser.click(action("pi.coding.remove"));
			await browser.wait(shows("[data-coding-confirm] [data-things-confirm-go]"));
			await browser.click("[data-coding-confirm] [data-things-confirm-go]");
			await browser.wait(none(row));
			await browser.wait(none("[data-coding-confirm]"));
			await w.page.server.host.root(
				async (ctx) =>
					assert.deepEqual(await (await ctx.get(Things, {})).archivedOf({ workspaces: [w.deployFix] }, ctx), []),
				context,
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("the rail's Archive on a desktop", { skip: BROWSER_SKIP }, () => {
	it("draws its rows as the live ones; ⋯ offers Restore and Delete, the line's Delete asks first (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.store((store, ctx) =>
				store.setArchived({ parent: w.p3, workspace: w.deployFix, archived: true }, ctx),
			);
			// Another session in p3, and p3 open: its rows one level in.
			await w.store((store, ctx) =>
				store.makeWorkspace({ kind: SessionWorkspace.name, workspace: w.p3, name: "Next", input: {}, by: BY }, ctx),
			);
			await w.page.open(w.at([w.pi, w.p3]));
			const nested = `[data-coding-level='${w.p3}'] [data-coding-row-name]`;
			await browser.wait(shows(nested));
			await browser.wait(shows("[data-coding-archive-fold]"));
			await browser.click("[data-coding-archive-fold]");
			const row = `[data-coding-archived-row='${w.deployFix}']`;
			await browser.wait(shows(`${row} [data-coding-archived-at]`));
			// One level in below the Archive: its name starts where a live row's one level in does.
			const [archived, live] = await browser.evaluate<[number, number]>(`[
				document.querySelector(${JSON.stringify(`${row} [data-coding-archived-name]`)}).getBoundingClientRect().left,
				document.querySelector(${JSON.stringify(nested)}).getBoundingClientRect().left,
			]`);
			assert.ok(Math.abs(archived - live) < 1, `archived at ${archived}, live at ${live}`);
			await browser.screenshot(join(SHOTS, "rail-archive-desktop.png"));
			// ⋯: Restore, then Delete apart.
			await browser.click(`${row} [data-coding-more]`);
			await browser.wait(shows("[data-coding-menu] [data-coding-action='pi.coding.remove']"));
			assert.deepEqual(
				await browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-coding-menu] [data-coding-action]")].map((e) => e.dataset.codingAction)`,
				),
				["pi.coding.restore", "pi.coding.remove"],
			);
			await browser.click("[data-coding-menu] [data-coding-action='pi.coding.restore']");
			await browser.wait(none(row));
			// Archived again: the line's own Delete asks its one question.
			await w.store((store, ctx) =>
				store.setArchived({ parent: w.p3, workspace: w.deployFix, archived: true }, ctx),
			);
			await browser.wait(shows(row));
			await browser.click(`[data-coding-delete-archived='${w.deployFix}']`);
			await browser.wait(shows("[data-coding-confirm] [data-things-confirm-go]"));
			await browser.click("[data-coding-confirm] [data-things-confirm-go]");
			await browser.wait(none(row));
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});

// Page audit round 2 (coding D13): the archive's list was the history entry's, so each navigation in the app opened a
// new list, drew loading and dropped what More had loaded.
describe("the rail's Archive across navigation", { skip: BROWSER_SKIP }, () => {
	it("keeps its list when the person moves to another session: no new list, the rows stay (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.store((store, ctx) =>
				store.setArchived({ parent: w.p3, workspace: w.deployFix, archived: true }, ctx),
			);
			await recordFrames(w.page);
			await w.page.open(w.at([w.pi]));
			await browser.wait(shows("[data-coding-archive-fold]"));
			await browser.click("[data-coding-archive-fold]");
			const row = `[data-coding-archived-row='${w.deployFix}']`;
			await browser.wait(shows(row));
			const lists = async () =>
				(await sentHolds(w.page)).filter((hold) => hold.contract.endsWith("archived-list")).length;
			const before = await lists();
			assert.equal(before, 1);
			await browser.click(`[data-coding-row='${w.loose}']`);
			await browser.wait(`location.pathname.includes(${JSON.stringify(w.loose)})`);
			await browser.wait(shows(`[data-coding-session='${w.loose}']`));
			assert.ok(await browser.evaluate<boolean>(`document.querySelector(${JSON.stringify(row)}) !== null`));
			assert.equal(await lists(), before, "the archive's list is the app's: no new one for the navigation");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("the rail's row menu", { skip: BROWSER_SKIP }, () => {
	it("opens on ⋯ and on a right click; Rename renames, Archive archives the place (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi]));
			const line = `[data-coding-row='${w.p3}']`;
			await browser.wait(shows(line));
			await browser.evaluate(
				`document.querySelector(${JSON.stringify(line)}).closest("[data-coding-item]").querySelector("[data-coding-more]").click()`,
			);
			await browser.wait(shows("[data-coding-menu] [data-coding-action='pi.coding.rename']"));
			await browser.click("[data-coding-menu] [data-coding-action='pi.coding.rename']");
			// A rename-only sheet: the name a focused field, Enter saves, no Save.
			await browser.wait(shows("[data-coding-rename] [data-things-row-rename]"));
			await browser.wait(`document.activeElement?.hasAttribute("data-things-row-rename") === true`);
			await browser.evaluate(`document.activeElement.select()`);
			// The field stops at the name's wire bound (200): a paste past it never reaches the rename.
			await browser.call("Input.insertText", { text: "n".repeat(260) });
			assert.equal(await browser.evaluate(`document.activeElement.value.length`), 200);
			await browser.evaluate(`document.activeElement.select()`);
			await browser.call("Input.insertText", { text: "p3 renamed" });
			await browser.enter();
			await browser.wait(`document.querySelector(${JSON.stringify(line)})?.textContent.includes("p3 renamed")`);
			await browser.wait(none("[data-coding-rename]"));
			// A right click opens the same menu.
			await browser.evaluate(`(() => {
				const node = document.querySelector(${JSON.stringify(line)});
				const { x, y } = node.getBoundingClientRect();
				node.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x + 4, clientY: y + 4, button: 2 }));
			})()`);
			await browser.wait(shows("[data-coding-context-menu] [data-coding-action='pi.coding.archive']"));
			await browser.click("[data-coding-context-menu] [data-coding-action='pi.coding.archive']");
			await browser.wait(none(line));
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("opens as the row's sheet from its ⋯, Back closing it first (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi]));
			// The rail is the drawer's on a phone.
			await browser.wait(shows("[data-coding-rail-open]"));
			await browser.click("[data-coding-rail-open]");
			// The drawer slides in: a tap aimed while it moves lands elsewhere.
			await browser.settled("[data-coding-drawer]");
			const line = `[data-coding-row='${w.loose}']`;
			await browser.wait(shows(line));
			const before = await browser.evaluate<string>("location.href");
			await browser.evaluate(
				`document.querySelector(${JSON.stringify(line)}).closest("[data-coding-item]").querySelector("[data-coding-more]").click()`,
			);
			await browser.wait(shows("[data-coding-menu-sheet] [data-coding-action='pi.coding.rename']"));
			assert.equal(await browser.evaluate("location.href"), before);
			await browser.back();
			await browser.wait(none("[data-coding-menu-sheet]"));
			assert.equal(await browser.evaluate("location.href"), before);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});

// Mario, 2026-12-08: a place opening with Home showed a bordered "Home" chip in place of its name (squeezed out on a
// phone), and a tap on the chip, the row's one label, did nothing.
describe("a place opening with Home in the rail", { skip: BROWSER_SKIP }, () => {
	const home = ids.view("pi.home.app");
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`shows its name with Home's mark after it, a tap on either opening Home there; ⋯ opens it in Coding (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				const place = (name: string) =>
					w.store(async (store, ctx) => {
						const made = await store.makeWorkspace(
							{ kind: Place.name, workspace: w.pi, by: BY, name, input: {} },
							ctx,
						);
						await store.setOpensWith({ workspace: made, opensWith: { kind: "app", app: home } }, ctx);
						return made;
					});
				const today = await place("Today");
				const long = await place("Experiments with a rather long name for the rail");
				const openRail = async () => {
					if (!viewport.phone) return;
					await browser.wait(shows("[data-coding-rail-open]"));
					await browser.click("[data-coding-rail-open]");
					// The drawer slides in: a tap aimed while it moves lands elsewhere.
					await browser.settled("[data-coding-drawer]");
				};
				const start = w.at([w.pi]);
				await w.page.open(start);
				const before = (await browser.history()).index;
				await openRail();
				const mark = (row: string) => `[data-coding-row='${row}'] [data-coding-opens-in]`;
				await browser.wait(shows(mark(today)));
				await browser.wait(shows(mark(long)));
				const fit = await browser.evaluate<
					Record<string, { width: number; cut: boolean; markAfter: boolean; markIn: boolean }>
				>(
					`Object.fromEntries([${JSON.stringify(today)}, ${JSON.stringify(long)}].map((row) => {
						const name = document.querySelector("[data-coding-row='" + row + "'] [data-coding-row-name]");
						const mark = document.querySelector("[data-coding-row='" + row + "'] [data-coding-opens-in]");
						const line = name.closest("[data-coding-item] > div").getBoundingClientRect();
						const n = name.getBoundingClientRect();
						const m = mark.getBoundingClientRect();
						return [row, { width: n.width, cut: name.scrollWidth > name.clientWidth, markAfter: m.left >= n.right, markIn: m.right <= line.right }];
					}))`,
				);
				// The short name whole, the long one cut with room left for it, the mark after each, small.
				assert.deepEqual(fit[today], { ...fit[today]!, cut: false, markAfter: true, markIn: true });
				assert.deepEqual(fit[long], { ...fit[long]!, cut: true, markAfter: true, markIn: true });
				assert.ok(fit[long]!.width >= 24, `the long name keeps room: ${fit[long]!.width} px`);
				assert.equal(await browser.text(`[data-coding-row='${today}'] [data-coding-row-name]`), "Today");
				assert.equal(
					await browser.evaluate(
						`document.querySelector(${JSON.stringify(mark(today))}).getAttribute("aria-label")`,
					),
					"Opens in Home",
				);
				assert.equal(
					await browser.evaluate(
						`document.querySelector("[data-coding-row='${today}']").getAttribute("aria-description")`,
					),
					"Opens in Home",
				);
				await browser.screenshot(join(SHOTS, `rail-opens-home-${form}.png`));
				// A tap on the mark is the row's link: Home draws at the place, one entry (a phone's drawer leaving none); Back
				// returns.
				await browser.click(mark(today));
				await browser.wait(`${HERE} === ${JSON.stringify(pathTo([w.pi, today], `?app=${home}`))}`);
				await browser.wait(shows("[data-home-app]"));
				assert.equal((await browser.history()).index, before + 1);
				await browser.back();
				await browser.wait(`${HERE} === ${JSON.stringify(start)}`);
				// Its ⋯ "Open in Coding" shows it in the coding app once, one entry; Back returns.
				await openRail();
				await browser.click(`[data-coding-row='${today}'] ~ [data-coding-more]`);
				await browser.click("[data-coding-action='pi.coding.open-in']");
				await browser.wait(`${HERE} === ${JSON.stringify(pathTo([w.pi, today], `?app=${CodingApp}`))}`);
				await browser.wait(shows("[data-coding-app]"));
				assert.equal(await browser.evaluate(none("[data-home-app]")), true);
				assert.equal((await browser.history()).index, before + 1);
				await browser.back();
				await browser.wait(`${HERE} === ${JSON.stringify(start)}`);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
