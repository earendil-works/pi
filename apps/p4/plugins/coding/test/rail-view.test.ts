// The rail's views (`rail-view.tsx`, `rail-row-view.tsx`, `rail-menu.tsx`, `rail-dialogs.tsx`): every rail fixture
// drawn at both widths (rows, folds, things here then "from above" (grouped by kind, a group of two behind its own
// fold) and "hidden" behind their folds, greyed with no lock or "from", a rail without the coding plugin's sections);
// one header row (+ New alone, no rail menu), no headings, each session once, sessions then places then things (on by
// the rail foot's things switch); + New opens the add sheet at once (Recommended first), Back closes
// it; levels' places by name and sessions by newest activity, a level
// made appearing live; a click steps to the row's full path with the app kept (its arrival address pushed, then
// replaced) and Back steps back; a place's Settings from its ⋯ in one step; a project's + with Session opening the start screen there, Back returning; on a phone ☰ opens
// the drawer as one entry, Back closes it, a pick navigates leaving no drawer entry; a guest of one session sees the
// levels above it as text and no + New; the row menu on right click and ⋯ (desktop) and from its ⋯ as the row's sheet
// (phone; Back closes it first), its Rename in place (no Save) and Archive; a place opening with another app: its icon
// labelled, a click on it leaves the coding app for that app in one step, Back returns, a session below it stays in the
// coding app with no "Open in" in its ⋯, its link by id at once and its mark once its own facts are in; a place
// opening with Home: its name whole or cut but always shown, Home's small mark after it in its link, a tap on the mark
// opening Home there, its ⋯ "Open in Coding" showing it in the coding app once; a plugin's section, its rows open and
// have their menus, the main area's gear opens the Settings face and Back returns; a plugin's thing rows and sessions
// below a folded place have their menus, Hide on a shown override thing with things off; a plugin's thing in a folded
// session linked as the rail knows it; a folded session renamed from its menu; a row's menu over a fixture's model runs
// its item; a redesign replacing `RailView` with `replaces`; the root's Archive listing a session archived inside a
// project "in" it (a long place name cut first), Restore bringing it back, Delete removing it after its one question.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, epochNow, epochPlus } from "@earendil-works/p4/v1";
import { setRowFacts, Things } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, Place, SHOTS } from "@earendil-works/p4/v1/testing";
import { CodingToolsKind } from "@earendil-works/p4/v1/tools";
import { codingWorld } from "../../../test/coding-world.ts";
import { gatedFrames, gateFrames, pathTo, recordFrames, releaseFrames, sentHolds } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { Project } from "../contract.ts";
import { fixtureHref, PROVIDER_INTERFACE, RAIL, railFixtures } from "../fixtures/rail.ts";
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
			await w.page.open(w.at([w.pi]));
			await browser.wait(`document.querySelector("[data-coding-sidebar] [data-coding-row='${w.loose}']") !== null`);
			// A project made meanwhile shows live, by name before p3.
			const alpha = await w.store((store, ctx) =>
				store.makeWorkspace(
					{ kind: Project.name, workspace: w.pi, name: "alpha", input: { folder: "/a" }, by: BY },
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

	it("opens a place's Settings from its ⋯ in one step (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi]));
			const more = `[data-coding-item='${w.p3}'] [data-coding-more]`;
			await browser.wait(`document.querySelector(${JSON.stringify(more)}) !== null`);
			await browser.click(more);
			await browser.wait(`document.querySelector('[data-coding-action="pi.coding.settings"]') !== null`);
			await browser.evaluate(RECORD_NAVS);
			await browser.click('[data-coding-action="pi.coding.settings"]');
			await browser.wait(`${HERE} === ${JSON.stringify(pathTo([w.pi, w.p3], "/-/~settings?app=pi.coding.app"))}`);
			// Its arrival address pushed, then replaced by the full address: one step.
			assert.deepEqual(await browser.evaluate("window.navs"), ["push", "replace"], "Settings opens in one step");
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`starts a session with a project's +: its start screen there, Back to where the person was (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				const start = w.at([w.pi, w.loose]);
				await w.page.open(start);
				await browser.wait(`document.querySelector("[data-coding-session='${w.loose}']") !== null`);
				if (viewport.phone) {
					await browser.click("[data-coding-rail-open]");
					// The drawer slides in: a tap aimed while it moves lands elsewhere.
					await browser.settled("[data-coding-drawer]");
				}
				const plus = `[data-coding-item='${w.p3}'] [data-coding-row-new]`;
				await browser.wait(`document.querySelector(${JSON.stringify(plus)}) !== null`);
				await browser.click(plus);
				// The add sheet at the project, Session first; a pick of it opens the start screen there (no make step).
				await browser.click('[data-things-recommended] [data-things-make="pi.sessions.session"]');
				await browser.wait(`document.querySelector("[data-coding-start-composer]") !== null`);
				await browser.wait(`document.querySelector("[data-things-add-thing]") === null`);
				assert.equal(await browser.text(`[data-coding-where]`), "p3");
				await browser.back();
				await browser.wait(`${HERE} === ${JSON.stringify(start)}`);
				await browser.wait(`document.querySelector("[data-things-add-thing]") === null`);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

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

// Mario, 2026-12-08: the rail was four rows of chrome, headings, Active repeating the session, a tree-hide button.
describe("the rail's one header row", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`draws + New alone on top, no headings, each session once; the foot's switch shows things (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				// A session open: on a phone the rail is the drawer's.
				await w.page.open(w.at([w.pi, w.loose]));
				await browser.wait(shows(`[data-coding-session='${w.loose}']`));
				if (viewport.phone) {
					await browser.click("[data-coding-rail-open]");
					// The drawer slides in: a tap aimed while it moves lands elsewhere.
					await browser.settled("[data-coding-drawer]");
					await browser.wait(shows("[data-coding-drawer] [data-coding-rail]"));
				}
				const rail = viewport.phone
					? "[data-coding-drawer] [data-coding-rail]"
					: "[data-coding-sidebar] [data-coding-rail]";
				await browser.wait(shows(`${rail} [data-coding-row='${w.p3}']`));
				// One row: + New alone (no rail menu); nothing else above the rows.
				const header = await browser.evaluate<string[]>(
					`[...document.querySelector(${JSON.stringify(rail)}).children].map((e) => e.tagName + (e.dataset.codingSection ?? ""))`,
				);
				assert.deepEqual(header, ["DIV", "SECTIONpi.coding.places"]);
				await browser.wait(shows(`${rail} > div [data-coding-new]`));
				assert.equal(
					await browser.evaluate(
						`document.querySelector(${JSON.stringify(rail)}).firstElementChild.children.length`,
					),
					1,
				);
				assert.equal(await browser.evaluate(none(`${rail} h3`)), true);
				// The session once (no Active repeating it), before the place.
				assert.equal(
					await browser.evaluate(
						`document.querySelectorAll(${JSON.stringify(`${rail} [data-coding-row='${w.loose}']`)}).length`,
					),
					1,
				);
				assert.deepEqual(await browser.evaluate(itemsAt(w.pi)), [w.loose, w.p3]);
				// Things on (the rail foot's switch, in the drawer on a phone): Pi's own things after its sessions and places.
				const foot = viewport.phone
					? "[data-coding-drawer] [data-coding-rail-foot]"
					: "[data-coding-sidebar] [data-coding-rail-foot]";
				await browser.click(`${foot} [data-coding-things-switch='off']`);
				await browser.wait(shows(`${foot} [data-coding-things-switch='on'][aria-pressed='true']`));
				await browser.wait(shows(`${rail} [data-coding-level='${w.pi}'] [data-coding-thing]`));
				const items = await browser.evaluate<string[]>(itemsAt(w.pi));
				assert.deepEqual(items.slice(0, 2), [w.loose, w.p3]);
				assert.ok(items.length > 2, items.join());
				assert.equal(await browser.evaluate(none(`${rail} [data-things-from]`)), true);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`opens the add sheet from + New at Recommended; Back closes it (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				const start = w.at([w.pi]);
				await w.page.open(start);
				if (viewport.phone) {
					await browser.wait(shows("[data-coding-rail-open]"));
					await browser.click("[data-coding-rail-open]");
					// The drawer slides in: a tap aimed while it moves lands elsewhere.
					await browser.settled("[data-coding-drawer]");
				}
				const plus = `[data-coding-rail='${w.pi}'] > div [data-coding-new]`;
				await browser.wait(shows(plus));
				await browser.click(plus);
				// The sheet at once: Recommended first.
				await browser.wait(shows(`[data-things-add-thing='${w.pi}'] [data-things-recommended]`));
				await browser.back();
				await browser.wait(none("[data-things-add-thing]"));
				assert.equal(await browser.evaluate(HERE), start);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

describe("the rail over its fixtures", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`draws every state (${form})`, async () => {
			const page = await fixturePage(viewport);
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
				const fold = (which: string) =>
					`[data-coding-level='${RAIL.project}'] [data-coding-things-fold='${which}']`;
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
				await browser.screenshot(join(SHOTS, `rail-things-groups-${form}.png`));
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

		// Opus and Astra, 4b round 1: the menu read the app frame's model, so a view over a fixture threw on its ⋯.
		it(`opens a row's menu over the model it is given and runs an item (${form})`, async () => {
			const page = await fixturePage(viewport);
			try {
				const { browser } = page;
				await page.open("/?view=rail&fixture=tree");
				const more = `[data-coding-item='${RAIL.project}'] [data-coding-more]`;
				await browser.wait(shows(more));
				await browser.click(more);
				// Settings is a link to the place's Settings face (copied, opened elsewhere as any link).
				const settings = "[data-coding-action='pi.coding.settings']";
				await browser.wait(shows(settings));
				assert.equal(
					await browser.evaluate<string | null>(
						`document.querySelector(${JSON.stringify(settings)}).getAttribute("href")`,
					),
					fixtureHref({ kind: "workspace", workspace: RAIL.project }, { kind: "settings" }),
				);
				const copy = "[data-coding-action='pi.coding.copy-link']";
				await browser.click(copy);
				await browser.wait("window.calls.some((call) => call.act === 'copyLink')");
				const calls = await browser.evaluate<{ act: string; arg: unknown }[]>("window.calls");
				// The menu read the levels of the model it was given (the fixture's source), the call through its act.
				assert.deepEqual(calls, [
					{ act: "copyLink", arg: fixtureHref({ kind: "workspace", workspace: RAIL.project }) },
				]);
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});

describe("the rail's Archive", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`lists a session archived inside a project, in it; Restore brings it back, Delete removes it (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				const archive = () =>
					w.store((store, ctx) =>
						store.setArchived({ parent: w.p3, workspace: w.deployFix, archived: true }, ctx),
					);
				await archive();
				await w.page.open(w.at([w.pi]));
				if (viewport.phone) {
					await browser.wait(shows("[data-coding-rail-open]"));
					await browser.click("[data-coding-rail-open]");
					// The drawer slides in: a tap aimed while it moves lands elsewhere.
					await browser.settled("[data-coding-drawer]");
				}
				await browser.wait(shows("[data-coding-archive-fold]"));
				await browser.click("[data-coding-archive-fold]");
				const row = `[data-coding-archived-row='${w.deployFix}']`;
				await browser.wait(shows(`${row} [data-coding-archived-in='${w.p3}']`));
				assert.equal(await browser.text(`${row} [data-coding-archived-in]`), "in p3");
				await browser.screenshot(join(SHOTS, `rail-archive-${form}.png`));
				// Restore and Delete stay full touch targets on a phone.
				const heights = await browser.evaluate<number[]>(
					`[...document.querySelectorAll(${JSON.stringify(`${row} button`)})].map((b) => b.getBoundingClientRect().height)`,
				);
				assert.equal(heights.length, 2);
				if (viewport.phone) for (const height of heights) assert.ok(height >= 40, `a button is ${height}px high`);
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
				await browser.click(`[data-coding-restore='${w.deployFix}']`);
				await browser.wait(none(row));
				await w.page.server.host.root(async (ctx) => {
					const [line] = await (await ctx.get(Things, {})).archivedOf({ workspaces: [w.deployFix] }, ctx);
					assert.equal(line?.archived, false);
				}, context);
				// Archived again, then deleted: the one question, then gone for good.
				await archive();
				await browser.wait(shows(row));
				await browser.click(`[data-coding-delete-archived='${w.deployFix}']`);
				await browser.wait(shows("[data-coding-confirm] [data-things-confirm-go]"));
				await browser.click("[data-coding-confirm] [data-things-confirm-go]");
				await browser.wait(none(row));
				await browser.wait(none("[data-coding-confirm]"));
				await w.page.server.host.root(
					async (ctx) =>
						assert.deepEqual(
							await (await ctx.get(Things, {})).archivedOf({ workspaces: [w.deployFix] }, ctx),
							[],
						),
					context,
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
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

describe("a place opening with another app in the rail", { skip: BROWSER_SKIP }, () => {
	it("draws its icon, its row leaves the coding app in one step, a session below it stays; Back returns (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", ["test/plugins/test-app"]);
		try {
			const { browser } = w.page;
			const board = "p4-test-app.global";
			const below = await w.store((store, ctx) =>
				store.makeWorkspace(
					{ kind: SessionWorkspace.name, workspace: w.p3, name: "On the board", input: {}, by: BY },
					ctx,
				),
			);
			await w.store((store, ctx) =>
				store.setOpensWith({ workspace: w.p3, opensWith: { kind: "app", app: board as never } }, ctx),
			);
			const start = w.at([w.pi]);
			await w.page.open(start);
			await browser.wait(shows(`[data-coding-item='${w.p3}'] [data-coding-opens-in]`));
			assert.equal(
				await browser.evaluate(
					`document.querySelector("[data-coding-item='${w.p3}'] [data-coding-opens-in]").getAttribute("aria-label")`,
				),
				"Opens in Global",
			);
			await browser.evaluate(RECORD_NAVS);
			await browser.click(`[data-coding-row='${w.p3}']`);
			await browser.wait(`${HERE} === ${JSON.stringify(pathTo([w.pi, w.p3], `?app=${board}`))}`);
			await browser.wait(shows(`[data-app="${board}"]`));
			assert.deepEqual(await browser.evaluate("window.navs"), ["push", "replace"]);
			await browser.back();
			await browser.wait(`${HERE} === ${JSON.stringify(start)}`);
			// A session below it stays in the coding app (only the place's own Opens with leaves), without the icon, and its
			// ⋯ offers no "Open in": the place's app is reached through the place.
			await browser.click(`[data-coding-fold='${w.p3}']`);
			await browser.wait(shows(`[data-coding-row='${below}']`));
			assert.equal(
				await browser.evaluate(
					`document.querySelector("[data-coding-row='${below}'] [data-coding-opens-in]") === null`,
				),
				true,
			);
			await browser.click(`[data-coding-row='${below}']`);
			await browser.wait(`${HERE} === ${JSON.stringify(w.at([w.pi, w.p3, below]))}`);
			await browser.back();
			await browser.wait(`${HERE} === ${JSON.stringify(start)}`);
			await browser.click(`[data-coding-row='${below}'] ~ [data-coding-more]`);
			await browser.wait(shows("[data-coding-action='pi.coding.rename']"));
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-coding-action='pi.coding.open-in']") === null`),
				true,
			);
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

describe("a plugin's section in the rail", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`draws its rows: they open and have menus; the gear opens Settings, Back returns (${form})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", ["test/plugins/coding-pins"]);
			try {
				const { browser } = w.page;
				const start = w.at([w.pi, w.p3]);
				await w.page.open(start);
				const rail = viewport.phone ? "[data-coding-drawer]" : "[data-coding-sidebar]";
				// The rail stays mounted (the phone's drawer keeps it while closed): the section holds with the drawer
				// never opened.
				await browser.wait("window.pinnedHeld !== undefined");
				if (viewport.phone) {
					await browser.wait(shows("[data-coding-rail-open]"));
					await browser.click("[data-coding-rail-open]");
					// The drawer slides in: a tap aimed while it moves lands elsewhere.
					await browser.settled("[data-coding-drawer]");
				}
				await browser.wait(shows(`${rail} [data-test-pinned] [data-coding-row='${w.loose}']`));
				await browser.click(`${rail} [data-test-pinned] [data-coding-row='${w.loose}']`);
				await browser.wait(shows(`[data-coding-session='${w.loose}']`));
				// The plugin's row has the row menu.
				if (viewport.phone) {
					await browser.wait(shows("[data-coding-rail-open]"));
					await browser.click("[data-coding-rail-open]");
					// The drawer slides in: a tap aimed while it moves lands elsewhere.
					await browser.settled("[data-coding-drawer]");
				}
				await browser.wait(shows(`${rail} [data-test-pinned] [data-coding-more]`));
				await browser.click(`${rail} [data-test-pinned] [data-coding-more]`);
				await browser.wait(shows("[data-coding-action='pi.coding.rename']"));
				// Closed again: Escape on a desktop's menu; on a phone Back closes its sheet and the drawer (one entry for
				// the stack of sheets).
				if (viewport.phone) await browser.back();
				else await browser.escape();
				await browser.wait(none("[data-coding-action]"));
				if (viewport.phone) await browser.wait(none("[data-coding-drawer]"));
				await browser.wait(shows(`[data-coding-session='${w.loose}']`));
				// The main area's gear opens the session's Settings face in one push; Back returns.
				await browser.wait(shows("[data-coding-settings-gear]"));
				const at = await browser.evaluate<string>(HERE);
				await browser.click("[data-coding-settings-gear]");
				await browser.wait(shows(`[data-things-settings="workspace"]`));
				await browser.back();
				await browser.wait(none("[data-things-settings]"));
				assert.equal(await browser.evaluate(HERE), at);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

// Opus and Astra, 4b round 1: a row the tree doesn't hold (a plugin's section's thing or session, its place folded)
// kept a loading menu; a folded session's Rename was refused once its menu had closed for the dialog. Hide on a shown
// override thing from above: one hides its kind from above here (things-decisions 235).
describe("the rail's menus on rows the tree doesn't hold", { skip: BROWSER_SKIP }, () => {
	const DEEP = ["test/plugins/coding-deep-pins"];
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`a plugin's thing row and a session below a folded place have their menus (${form})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", DEEP);
			try {
				const { browser } = w.page;
				await w.page.open(w.at([w.pi]));
				// The rail is the drawer's on a phone.
				if (viewport.phone) {
					await browser.wait(shows("[data-coding-rail-open]"));
					await browser.click("[data-coding-rail-open]");
					// The drawer slides in: a tap aimed while it moves lands elsewhere.
					await browser.settled("[data-coding-drawer]");
				}
				await browser.wait(shows(`[data-coding-fold='${w.p3}'][aria-expanded='false']`));
				const thing = "[data-test-deep-things='place'] [data-test-pin-from='here'] [data-coding-more]";
				await browser.wait(shows(thing));
				await browser.click(thing);
				await browser.wait(shows("[data-coding-action='pi.coding.rename']"));
				await browser.escape();
				await browser.wait(none("[data-coding-action]"));
				const session = `[data-test-deep-sessions] [data-coding-more]`;
				await browser.wait(shows(session));
				await browser.click(session);
				await browser.wait(shows("[data-coding-action='pi.coding.rename']"));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`renames a folded session from its menu: the dialog keeps what its call needs (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(w.at([w.pi]));
				// The rail is the drawer's on a phone.
				if (viewport.phone) {
					await browser.wait(shows("[data-coding-rail-open]"));
					await browser.click("[data-coding-rail-open]");
					// The drawer slides in: a tap aimed while it moves lands elsewhere.
					await browser.settled("[data-coding-drawer]");
				}
				const more = `[data-coding-item='${w.loose}'] [data-coding-more]`;
				await browser.wait(shows(more));
				await browser.click(more);
				await browser.click("[data-coding-action='pi.coding.rename']");
				// The name a field in place (a rename-only sheet on a desktop, the sheet's head on a phone): Enter saves.
				await browser.wait(shows("[data-things-row-rename]"));
				await browser.evaluate(
					`(() => { const e = document.querySelector("[data-things-row-rename]"); e.focus(); e.select(); })()`,
				);
				await browser.call("Input.insertText", { text: "Renamed loose" });
				await browser.enter();
				await browser.wait(
					`document.querySelector("[data-coding-row='${w.loose}']")?.textContent === "Renamed loose"`,
				);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
		// Astra, 4b round 1 recheck: a folded session's thing waited for a hold of the session the tree never makes.
		it(`links a plugin's thing in a folded session as the rail knows it (${form})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", DEEP);
			try {
				const { browser } = w.page;
				await w.page.open(w.at([w.pi]));
				// The rail is the drawer's on a phone.
				if (viewport.phone) {
					await browser.wait(shows("[data-coding-rail-open]"));
					await browser.click("[data-coding-rail-open]");
					// The drawer slides in: a tap aimed while it moves lands elsewhere.
					await browser.settled("[data-coding-drawer]");
				}
				const thing = "[data-test-deep-things='session'] [data-test-pin-from='here'] [data-coding-thing]";
				const href = `document.querySelector(${JSON.stringify(thing)})?.getAttribute("href")`;
				await browser.wait(shows(thing));
				await browser.wait(shows(`[data-coding-row='${w.loose}'][href]`));
				await browser.wait(`${href} != null`);
				const shown = await browser.evaluate<string>(href);
				// Its target by id from the coding app: the page resolves it on arrival.
				assert.ok(shown.endsWith(`/at/w/${w.loose}/t/${shown.split("/t/")[1]}`), shown);
				assert.ok(shown.includes("/at/w/") && shown.endsWith("?from=pi.coding.app"), shown);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("offers Hide on a shown override thing from above, things off (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", DEEP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi]));
			const tools = `[data-test-deep-things='place'] [data-test-pin-kind='${CodingToolsKind.name}'][data-test-pin-from='above']`;
			await browser.wait(shows(`${tools} [data-coding-more]`));
			await browser.click(`${tools} [data-coding-more]`);
			await browser.wait(shows("[data-coding-menu] [data-coding-action='pi.coding.hide']"));
		} finally {
			await w.close();
		}
	});
});

// A place opening with another app links by its id at once (the page resolves the app on arrival); its mark waits for
// its own facts.
describe("a rail link before the place's own facts are in", { skip: BROWSER_SKIP }, () => {
	it("links the place by id at once, draws its app's mark once its facts are in, and its tap opens that app (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", ["test/plugins/test-app"]);
		try {
			const { browser } = w.page;
			const app = ids.view("p4-test-app.global");
			const blog = await w.store(async (store, ctx) => {
				const made = await store.makeWorkspace(
					{ kind: Place.name, workspace: w.p3, by: BY, name: "Blog", input: {} },
					ctx,
				);
				await store.setOpensWith({ workspace: made, opensWith: { kind: "app", app } }, ctx);
				return made;
			});
			await recordFrames(w.page);
			await w.page.open(w.at([w.pi]));
			// Folded at Pi: open p3 with Blog's own hold held back.
			await browser.wait(shows(`[data-coding-fold='${w.p3}'][aria-expanded='false']`));
			await gateFrames(w.page, blog);
			await browser.click(`[data-coding-fold='${w.p3}']`);
			await gatedFrames(w.page);
			await browser.wait(shows(`[data-coding-row='${blog}']`));
			const early = await browser.evaluate<string | null>(
				`document.querySelector("[data-coding-row='${blog}']").getAttribute("href")`,
			);
			assert.ok(early?.endsWith(`/at/w/${blog}?from=pi.coding.app`), `a link by id at once: ${early}`);
			assert.equal(await browser.evaluate(none(`[data-coding-row='${blog}'] [data-coding-opens-in]`)), true);
			await releaseFrames(w.page);
			await browser.wait(shows(`[data-coding-row='${blog}'] [data-coding-opens-in]`));
			await browser.click(`[data-coding-row='${blog}']`);
			await browser.wait(`location.search === ${JSON.stringify(`?app=${app}`)}`);
		} finally {
			await w.close();
		}
	});
});

// Astra, 4b round 1: apps.md's redesign recipe lost to the built-in rail without `replaces`.
describe("a redesigned rail", { skip: BROWSER_SKIP }, () => {
	it("replaces RailView through Components with replaces, the sections drawn over the model (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", ["test/plugins/coding-rail-replaced"]);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi]));
			await browser.wait(shows(`[data-test-my-rail='${w.pi}'] [data-coding-places]`));
			assert.equal(await browser.evaluate(none("[data-coding-rail]")), true);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});
