// The rail's views (`rail-view.tsx`, `rail-row-view.tsx`, `rail-menu.tsx`, `rail-dialogs.tsx`) in a browser on the real
// server: every rail fixture drawn on a phone (rows, a place's lead its chevron there, with no hover, folds, things
// here then "from above" (grouped by kind, a group of two behind its own fold, its whole line pressing) and "hidden"
// behind their folds, each inherited row with where it comes from, pinned sessions only in Pinned with Unpin,
// a rail without the coding plugin's sections); focus after Unpin in an open or folded level and after Archive;
// levels' places by name and sessions by newest activity, a level made appearing live; a click steps to the row's full
// path with the app kept (its arrival address pushed, then replaced) and Back steps back; on a phone ☰ opens the drawer
// as one entry, Back closes it, a pick navigates leaving no drawer entry; a guest of one session sees the levels above
// it as text and no + New; the row menu on right click and ⋯ (desktop) and from its ⋯ as the row's sheet (phone; Back
// closes it first), its Rename in place (no Save, the name's bound) and Archive; a double click opening a session
// once and editing its name even when the composer mounts late or the path reaches a manually expanded project;
// a place opening with Home: its name
// whole or cut but always shown, Home's small mark after it in its link, a tap on the mark opening Home there, its ⋯
// "Open in Coding" showing it in the coding app once; the root's Archive listing a session archived inside a project
// "in" it (on a phone its ⋯ alone, a touch target; a long place name cut first), Restore from its ⋯ bringing it back,
// Delete removing it after its one question (from its ⋯ on a phone, from the line's own Delete on a desktop), a click
// on its line restoring it and opening it, its list kept across navigation; a session's row starting with its name and ending with its time, then its mark (an idle one's
// box empty), the marks and the times in columns, ⋯ in the time's place on hover, the mark staying; a click on a mark
// that has no tooltip (any but a failed one's) opening the row.
// The rest in component tests (`rail-view.component.test.tsx`, `rail-rename.test.tsx`, `rail-pinned.test.tsx`, `rail-states.test.tsx`, ERNDL-1768).

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	epochNow,
	epochPlus,
	MyMarks,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { setRowFacts, Things } from "@earendil-works/pi-roam/v1/server";
import { ReadAt, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, Place, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { homeFolder } from "../../../test/home-folder.ts";
import { gatedFrames, gateFrames, pathTo, recordFrames, releaseFrames, sentHolds } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { Project } from "../contract.ts";
import { KINDS, PROVIDER_INTERFACE, RAIL, railFixtures } from "../fixtures/rail.ts";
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
					summary: { run: "idle", busy: 0, answeredAt: 0, main: ROOT_MAIN },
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
			await browser.wait(seen("[data-coding-rail-actions] [data-command-menu-button]"));
			await browser.wait(seen("[data-coding-rail-foot] [data-coding-inbox-entry]"));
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

/** Whether the element itself is visible, including its ancestors' visibility and opacity. */
const seen = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({
		visibilityProperty: true, opacityProperty: true
	}) === true`;

/** Whether the page contains `selector`. */
const shows = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

/** Whether the page shows none of `selector`. */
const none = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) === null`;

describe("a session's row", { skip: BROWSER_SKIP }, () => {
	/** A world at `viewport` whose p3 has a third session, Idle. */
	async function threeRows(viewport: typeof DESKTOP) {
		const w = await codingWorld(viewport);
		const idle = await w.store((store, ctx) =>
			store.makeWorkspace({ kind: SessionWorkspace.name, workspace: w.p3, name: "Idle", input: {}, by: BY }, ctx),
		);
		return { w, idle };
	}

	/**
	 * The three rows' facts, in one end column: Loose ends working, active 23 hours ago; Fix deploy failed (`REASON`),
	 * active now ("now"); Idle, no mark, 120 days ago ("120d").
	 */
	async function setFacts(w: Awaited<ReturnType<typeof codingWorld>>, idle: WorkspaceId) {
		await w.page.server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const at = (ms: number) => epochPlus(epochNow(), ms);
			const busy = { run: "busy", busy: 1, answeredAt: 0, main: ROOT_MAIN } as const;
			const loose = { touchedAt: at(-23 * 3_600_000), attention: "working", summary: busy } as const;
			const fix = { touchedAt: at(0), attention: "failed", summary: { ...busy, reason: "no_model" } } as const;
			await setRowFacts(things, SessionWorkspace, { row: w.loose, ...loose }, ctx);
			await setRowFacts(things, SessionWorkspace, { row: w.deployFix, ...fix }, ctx);
			const old = { touchedAt: at(-120 * 86_400_000), attention: "none" } as const;
			const rest = { run: "idle", busy: 0, answeredAt: 0, main: ROOT_MAIN } as const;
			await setRowFacts(things, SessionWorkspace, { row: idle, ...old, summary: rest }, ctx);
		}, context);
	}

	/** What a person reads of the reason the worker reports ("no_model"). */
	const REASON = "No model available";
	const status = (session: string) => `[data-coding-item='${session}'] [data-coding-status]`;
	const time = (session: string) => `[data-coding-item='${session}'] [data-coding-session-time]`;
	/** An element's box edge (`left`, `right`) or centre, by its selector. */
	const at = (selector: string, edge: "left" | "right" | "centre") =>
		`(() => { const b = document.querySelector("${selector}").getBoundingClientRect(); return ${edge === "centre" ? "b.left + b.width / 2" : `b.${edge}`}; })()`;

	it("centers working, failed and unread marks under ⋯ on desktop and in the time column on a phone", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser, server } = w.page;
			await server.host.root(
				async (ctx) =>
					(await ctx.get(MyMarks, {})).set({ workspace: w.loose, row: w.loose, mark: ReadAt.name, value: 1 }, ctx),
				context,
				{ principal: w.page.as },
			);
			await w.page.open(w.at([w.pi, w.p3]));
			const menu = `[data-coding-item='${w.loose}'] [data-coding-more] svg`;
			for (const viewport of [DESKTOP, PHONE]) {
				if (viewport.phone) {
					await browser.size(PHONE);
					await browser.click("[data-coding-rail-open]");
					await browser.settled("[data-coding-drawer]");
				}
				await browser.wait(seen(time(w.deployFix)));
				await browser.wait(shows(menu));
				const more = await browser.box(menu);
				const center = viewport.phone
					? (await browser.evaluate<number>(at(time(w.deployFix), "right"))) - more.width / 2
					: more.x + more.width / 2;
				// Leave the row unread between viewports so the working animation doesn't keep the drawer settling.
				for (const kind of ["working", "failed", "unread"] as const) {
					await server.host.root(async (ctx) => {
						const attention = kind === "unread" ? "none" : kind;
						const summary =
							kind === "working"
								? { run: "busy", busy: 1, answeredAt: 0, main: ROOT_MAIN }
								: { run: "idle", busy: 0, answeredAt: 1000, main: ROOT_MAIN };
						await setRowFacts(
							await ctx.get(Things, {}),
							SessionWorkspace,
							{ row: w.loose, attention, summary },
							ctx,
						);
					}, context);
					const selector = `${status(w.loose)} [data-session-mark='${kind}']`;
					await browser.wait(seen(selector));
					const mark = await browser.box(selector);
					assert.equal(mark.x + mark.width / 2, center, kind);
					assert.equal(mark.y + mark.height / 2, more.y + more.height / 2, kind);
				}
			}
		} finally {
			await w.close();
		}
	});

	it("one end cell, its mark or else its time at the rows' edge, ⋯ in its place on hover; the failure in the menu (desktop)", async () => {
		const { w, idle } = await threeRows(DESKTOP);
		try {
			const { browser } = w.page;
			await setFacts(w, idle);
			await w.page.open(w.at([w.pi, w.p3]));
			await browser.wait(seen(`${status(w.loose)} [data-session-mark='working']`));
			await browser.wait(seen(`${status(w.deployFix)} [data-session-mark='failed']`));
			await browser.wait(seen(time(idle)));
			// No lead: the line starts with the row's link.
			assert.equal(
				await browser.evaluate(
					`document.querySelector("[data-coding-row='${w.loose}']").parentElement.firstElementChild.matches("[data-coding-row]")`,
				),
				true,
				"a session row starts with its link",
			);
			// The mark in its time's place, the cell last on the line; an idle row keeps no box, its time shows.
			assert.equal(
				await browser.evaluate(
					`document.querySelector("${status(w.loose)}").parentElement.parentElement.lastElementChild === document.querySelector("${status(w.loose)}").parentElement`,
				),
				true,
				"the cell last on its line",
			);
			for (const marked of [w.loose, w.deployFix])
				assert.ok(
					(await browser.evaluate<number>(
						`document.querySelector("${time(marked)}").parentElement.getBoundingClientRect().width`,
					)) <= 1,
					"a mark shows in its time's place",
				);
			assert.equal(await browser.evaluate(`document.querySelector("${status(idle)}").childElementCount`), 0);
			// The marks and the idle row's time end at one edge: where a place's cell (its ⋯) ends.
			const ends = await Promise.all(
				[status(w.loose), status(w.deployFix), time(idle)].map((selector) =>
					browser.evaluate<number>(at(selector, "right")),
				),
			);
			const placeCell = await browser.evaluate<number>(
				`document.querySelector("[data-coding-item='${w.p3}'] [data-coding-more]").parentElement.parentElement.getBoundingClientRect().right`,
			);
			assert.ok(
				Math.max(...ends, placeCell) - Math.min(...ends, placeCell) < 0.5,
				`ends at ${ends.join(", ")}, a place's at ${placeCell}`,
			);
			// The failure is the failed row's link's description too.
			const description = await browser.evaluate<string>(
				`document.querySelector("[data-coding-row='${w.deployFix}']").getAttribute("aria-description")`,
			);
			assert.ok(description.includes(REASON), description);
			// Hovered, ⋯ takes the mark's place, ending where the mark does; nothing moves.
			for (const [session, shown] of [
				[w.loose, status(w.loose)],
				[idle, time(idle)],
			] as const) {
				const row = await browser.box(`[data-coding-row='${session}']`);
				await browser.call("Input.dispatchMouseEvent", {
					type: "mouseMoved",
					x: row.x + 4,
					y: row.y + row.height / 2,
				});
				const more = `[data-coding-item='${session}'] [data-coding-more]`;
				await browser.wait(`getComputedStyle(document.querySelector("${more}").parentElement).opacity === "1"`);
				const menu = await browser.box(more);
				const settings = await browser.box("[data-coding-pi-settings]");
				assert.equal(menu.x + menu.width / 2, settings.x + settings.width / 2, "⋯ aligns with Settings");
				assert.equal(
					await browser.evaluate(
						`getComputedStyle(document.querySelector("${shown}")${session === idle ? ".parentElement" : ""}).opacity`,
					),
					"0",
					"⋯ takes its place",
				);
				assert.ok(
					Math.abs(
						(await browser.evaluate<number>(
							`document.querySelector("${more}").parentElement.getBoundingClientRect().right`,
						)) - ends[0]!,
					) < 0.5,
					"⋯ in the end cell",
				);
				assert.ok(Math.abs((await browser.evaluate<number>(at(shown, "right"))) - ends[0]!) < 0.5, "nothing moves");
			}
			// A pointer can't reach the failed mark under ⋯ (hidden, ⋯ is under it; shown, over it): the menu starts with the
			// failure, its mark's words.
			const fixRow = await browser.box(`[data-coding-row='${w.deployFix}']`);
			await browser.call("Input.dispatchMouseEvent", {
				type: "mouseMoved",
				x: fixRow.x + 4,
				y: fixRow.y + fixRow.height / 2,
			});
			await browser.click(`[data-coding-item='${w.deployFix}'] [data-coding-more]`);
			await browser.wait(shows("[data-coding-menu] [data-coding-note]"));
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-coding-menu] [data-coding-note]").textContent`),
				`Failed: ${REASON}`,
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("the cell, then ⋯; only a failed mark is above the link (phone)", async () => {
		const { w, idle } = await threeRows(PHONE);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3]));
			await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
			await browser.click("[data-coding-rail-open]");
			// The drawer slides in: a box read while it moves is elsewhere. The facts after: a working mark animates for good.
			await browser.settled("[data-coding-drawer]");
			await setFacts(w, idle);
			await browser.wait(seen(`[data-coding-drawer] ${status(w.deployFix)} [data-session-mark='failed']`));
			await browser.wait(seen(`[data-coding-drawer] ${time(idle)}`));
			const inDrawer = (selector: string) => `[data-coding-drawer] ${selector}`;
			// The marks and the idle row's time end at one edge, ⋯ after them.
			const ends = await Promise.all(
				[status(w.loose), status(w.deployFix), time(idle)].map((selector) =>
					browser.evaluate<number>(at(inDrawer(selector), "right")),
				),
			);
			assert.ok(Math.max(...ends) - Math.min(...ends) < 0.5, `ends at ${ends.join(", ")}`);
			assert.ok(
				(await browser.evaluate<number>(at(inDrawer(`[data-coding-item='${idle}'] [data-coding-more]`), "left"))) >=
					ends[0]!,
				"⋯ after the cell",
			);
			// A failed mark takes the pointer above the row's link (its reason is its tooltip); a working mark leaves it
			// to the link, which opens the row.
			const hit = (session: string) =>
				`(() => { const b = document.querySelector("${inDrawer(status(session))}").getBoundingClientRect(); const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return e?.closest("[data-coding-status]") != null ? "mark" : e?.closest("[data-coding-row]") != null ? "link" : "other"; })()`;
			assert.deepEqual(
				await Promise.all([w.deployFix, w.loose].map((session) => browser.evaluate<string>(hit(session)))),
				["mark", "link"],
				"only a failed mark is under the pointer, not the link",
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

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
			await page.open("/?view=rail&fixture=pinned");
			await browser.wait(seen(`[data-coding-row='${RAIL.rateLimit}']`));
			for (const id of [RAIL.loose, RAIL.fixDeploy]) {
				const row = `[data-coding-row='${id}']`;
				await browser.wait(seen(`[data-coding-pinned] ${row}`));
				assert.equal(await browser.evaluate(none(`[data-coding-places] ${row}`)), true, "only in Pinned");
			}
			await browser.click(`[data-coding-pinned-item='${RAIL.fixDeploy}'] [data-coding-more]`);
			await browser.wait(shows("[data-coding-menu-sheet] [data-coding-action='pi.coding.unpin']"));
			// The tree's rows, folds and switches.
			await page.open("/?view=rail&fixture=tree");
			await browser.wait(
				shows("[data-coding-row='ws-experiments'] ~ [data-coding-opens-in], [data-coding-opens-in]"),
			);
			await browser.wait(shows("[data-coding-fold='ws-pi'][aria-expanded='true']"));
			await browser.wait(shows("[data-coding-row='ws-fix-deploy']"));
			// Without hover a place's lead is its chevron, its kind's icon hidden: ⌄ open, › folded.
			// The chevron's box is hidden from assistive technology (it turns, not its icon); the kind's icon's isn't.
			const parts = { chevron: "span[aria-hidden]", icon: "span:not([aria-hidden])" };
			const lead = (fold: string, part: keyof typeof parts, style: "display" | "rotate") =>
				browser.evaluate<string>(
					`getComputedStyle(document.querySelector("[data-coding-fold='${fold}'] > ${parts[part]}")).${style}`,
				);
			assert.equal(
				await lead(RAIL.project, "chevron", "display"),
				// Its `inline-flex`, as a flex item of the fold's button.
				"flex",
				"on touch a place's lead is its chevron",
			);
			assert.equal(await lead(RAIL.project, "icon", "display"), "none");
			assert.equal(await lead(RAIL.project, "chevron", "rotate"), "none");
			assert.equal(await lead(RAIL.webshop, "chevron", "rotate"), "-90deg");
			// Things: after the level's sessions and places, here, then those from above behind one fold (no lock; the
			// place one comes from at its end only where that isn't Pi), grouped there (the two providers behind their
			// group's fold), the hidden ones behind another.
			await page.open("/?view=rail&fixture=things");
			await browser.wait(shows("[data-coding-thing='th-defaults']"));
			// A place's things have no label (the root's alone has one, "Global"): they follow its rows at their
			// indent.
			assert.equal(
				await browser.evaluate(none(`[data-coding-level='${RAIL.project}'] [data-coding-things-label]`)),
				true,
				"a place's things have no label",
			);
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
			assert.equal(await browser.text(`${group} [data-coding-group-name]`), "app", "its title, its count apart");
			// The whole line is its fold: its name presses (the pointer), folding it.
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
			// A folder inherits Pi's session defaults and its project's: only the nearest applies and shows, its origin
			// named; none named on Pi's coding tools.
			await page.open("/?view=rail&fixture=overridden");
			await browser.click(`[data-coding-level='${RAIL.api}'] [data-coding-things-fold='above']`);
			const inFolder = (thing: string) => `[data-coding-level='${RAIL.api}'] [data-coding-item='${thing}']`;
			await browser.wait(shows(`${inFolder(RAIL.defaults)} [data-coding-thing-from='${RAIL.project}']`));
			await browser.wait(shows(inFolder(RAIL.tools)));
			assert.equal(await browser.evaluate(none(`${inFolder(RAIL.tools)} [data-coding-thing-from]`)), true);
			assert.equal(await browser.evaluate(none(inFolder(RAIL.piDefaults))), true);
			// Two of the project's things alike by name: each says its kind at its end.
			const inProject = `[data-coding-level='${RAIL.project}'] [data-coding-item='${RAIL.plan}']`;
			assert.equal(await browser.text(`${inProject} [data-coding-thing-kind]`), KINDS.document);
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
			// On a phone the row ends in its time and its ⋯ alone, a full touch target (the line itself restores it).
			await browser.wait(shows(`${row} [data-coding-archived-at]`));
			const buttons = `${row} button:not([data-coding-restore-line])`;
			const heights = await browser.evaluate<number[]>(
				`[...document.querySelectorAll(${JSON.stringify(buttons)})].map((b) => b.getBoundingClientRect().height)`,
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

	it("a click on an archived row restores it and opens it (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.store((store, ctx) =>
				store.setArchived({ parent: w.p3, workspace: w.deployFix, archived: true }, ctx),
			);
			await w.page.open(w.at([w.pi]));
			await browser.wait(shows("[data-coding-archive-fold]"));
			await browser.click("[data-coding-archive-fold]");
			const row = `[data-coding-archived-row='${w.deployFix}']`;
			// The line's button: its click area covers the whole line, its name included.
			await browser.wait(shows(`${row} [data-coding-restore-line]`));
			assert.ok(
				await browser.evaluate<boolean>(`(() => {
					const name = document.querySelector(${JSON.stringify(`${row} [data-coding-archived-name]`)}).getBoundingClientRect();
					const hit = document.elementFromPoint(name.left + 2, name.top + name.height / 2);
					return hit?.closest("[data-coding-restore-line]") !== null;
				})()`),
			);
			await browser.click(`${row} [data-coding-restore-line]`);
			await browser.wait(none(row));
			await browser.wait(`location.pathname.includes(${JSON.stringify(w.deployFix)})`);
			await browser.wait(shows(`[data-coding-session='${w.deployFix}']`));
			await w.page.server.host.root(async (ctx) => {
				const [line] = await (await ctx.get(Things, {})).archivedOf({ workspaces: [w.deployFix] }, ctx);
				assert.equal(line?.archived, false);
			}, context);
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
	it("Unpin focuses the session or its folded place, Archive of the shown one its place's start composer (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const sibling = await w.store((store, ctx) =>
				store.makeWorkspace(
					{ kind: SessionWorkspace.name, workspace: w.p3, name: "Sibling", input: {}, by: BY },
					ctx,
				),
			);
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			const session = `[data-coding-row='${w.deployFix}']`;
			const inLevel = `[data-coding-level='${w.p3}'] ${session}`;
			const inPinned = `[data-coding-pinned] ${session}`;
			const fold = `[data-coding-fold='${w.p3}']`;
			const act = async (action: "pin" | "unpin" | "archive") => {
				const item = action === "unpin" ? "data-coding-pinned-item" : "data-coding-item";
				const more = `[${item}='${w.deployFix}'] [data-coding-more]`;
				await browser.wait(shows(more));
				await browser.click(more);
				const pick = `[data-coding-menu] [data-coding-action='pi.coding.${action}']`;
				await browser.wait(shows(pick));
				await browser.click(pick);
				await browser.wait(none("[data-coding-menu]"));
			};
			const focused = (selector: string) => browser.evaluate(`document.activeElement?.matches("${selector}")`);
			await browser.wait(shows(`[data-coding-session='${w.deployFix}'] [data-composer]`));
			await act("pin");
			await browser.wait(seen(inPinned));
			await act("unpin");
			await browser.wait(seen(inLevel));
			assert.equal(await focused(inLevel), true, "Unpin focuses the session back in its level");
			await act("pin");
			await browser.wait(seen(inPinned));
			await browser.click(fold);
			await browser.wait(shows(`${fold}[aria-expanded=false]`));
			await act("unpin");
			await browser.wait(none(inPinned));
			assert.equal(await focused(`[data-coding-row='${w.p3}']`), true, "Unpin focuses the folded project");
			assert.equal(await browser.evaluate(none(inLevel)), true, "Unpin leaves the project folded");
			await browser.click(fold);
			await act("archive");
			await browser.wait(none(inLevel));
			// The shown session archived: its place's start composer, never the next session.
			await browser.wait(shows("[data-coding-start-composer]"));
			assert.equal(await browser.evaluate("location.pathname"), new URL(w.at([w.pi, w.p3]), "http://x").pathname);
			assert.equal(await browser.evaluate(none(`[data-coding-session='${sibling}']`)), true, "not the next session");
			assert.equal(
				await focused("[data-coding-start-composer] [contenteditable]"),
				true,
				"Archive focuses the start composer it opens",
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	for (const level of ["root", "manually expanded project"]) {
		it(`a double click opens an inactive session once and the arriving composer leaves its rename focused (${level})`, async () => {
			const w = await codingWorld(DESKTOP);
			try {
				const { browser } = w.page;
				await recordFrames(w.page);
				await w.page.open(w.at([w.pi]));
				if (level === "manually expanded project") {
					const fold = `[data-coding-fold='${w.p3}'][aria-expanded='false']`;
					await browser.wait(shows(fold));
					await browser.click(fold);
				}
				const session = level === "root" ? w.loose : w.deployFix;
				const line = `[data-coding-row='${session}']`;
				await browser.wait(shows(line));
				const name = await browser.text(line);
				const box = await browser.box(line);
				const x = box.x + box.width / 2;
				const y = box.y + box.height / 2;
				await browser.evaluate(RECORD_NAVS);
				// No navigation or permission answer until both clicks have landed.
				await gateFrames(w.page, session);
				for (const clickCount of [1, 2]) {
					for (const type of ["mousePressed", "mouseReleased"])
						await browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount });
					if (clickCount === 1) await gatedFrames(w.page);
				}
				await browser.wait(shows(`${line}[aria-busy='true']`));
				assert.equal(await browser.evaluate(none("[data-coding-rename]")), true);
				await releaseFrames(w.page);
				await browser.wait(shows(`[data-coding-session='${session}'] [data-message]`));
				await browser.wait(shows(`[data-coding-item='${session}'] [data-coding-rename]:focus`));
				assert.equal(
					await browser.evaluate(
						`document.activeElement.value.slice(document.activeElement.selectionStart, document.activeElement.selectionEnd)`,
					),
					name,
				);
				assert.deepEqual(await browser.evaluate("window.navs"), ["push", "replace"]);
				await browser.call("Input.insertText", { text: "  Fixed  " });
				await browser.enter();
				await browser.wait(`document.querySelector(${JSON.stringify(line)})?.textContent === "Fixed"`);
				await browser.wait(shows(`${line}:focus`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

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
			// No sheet or navigation: the name selected in the row, Enter saves.
			await browser.wait(shows(`[data-coding-item='${w.p3}'] [data-coding-rename]:focus`));
			assert.equal(await browser.evaluate(HERE), w.at([w.pi]));
			assert.equal(
				await browser.evaluate(
					`document.activeElement.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`,
				),
				true,
				"the native text menu",
			);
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

	it("opens from a focused row's link with Shift+F10, at the row; Escape gives the link the focus back (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi]));
			const line = `[data-coding-row='${w.p3}']`;
			await browser.wait(shows(line));
			await browser.evaluate(`document.querySelector(${JSON.stringify(line)}).focus()`);
			// Shift (modifier 8) and F10, as Chromium on macOS sends them: no contextmenu event follows.
			for (const type of ["rawKeyDown", "keyUp"])
				await browser.call("Input.dispatchKeyEvent", {
					type,
					modifiers: 8,
					key: "F10",
					code: "F10",
					windowsVirtualKeyCode: 121,
					nativeVirtualKeyCode: 121,
				});
			await browser.wait(shows("[data-coding-menu] [data-coding-action='pi.coding.rename']"));
			assert.deepEqual(
				await browser.evaluate(
					`[...document.querySelectorAll("[data-coding-menu] [data-coding-action]")].map((e) => e.dataset.codingAction)`,
				),
				[
					"pi.coding.new",
					"pi.coding.rename",
					"pi.coding.move",
					"pi.coding.share",
					"pi.coding.settings",
					"pi.coding.archive",
					"pi.coding.remove",
				],
			);
			// At the row: the menu's top under the row's line, not at a pointer's last place.
			const row = await browser.box(line);
			const menu = await browser.box("[data-coding-menu]");
			assert.ok(menu.y >= row.y + row.height - 1 && menu.y <= row.y + row.height + 16, `menu at ${menu.y}`);
			await browser.wait(`document.querySelector("[data-coding-menu]").contains(document.activeElement)`);
			await browser.escape();
			await browser.wait(none("[data-coding-menu]"));
			await browser.wait(`document.activeElement === document.querySelector(${JSON.stringify(line)})`);
			assert.deepEqual(browser.errors, []);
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
				await browser.click(`[data-coding-item='${today}'] [data-coding-more]`);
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
