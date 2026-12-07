// The rail (ERNDL-1277 tests 1, 2, 4, 5, 7): levels by name and sessions by newest activity, a level made appearing
// live; a click pushes the row's full path with the app kept and Back steps back; the new-session sheet is one history
// entry (Back closes it) and making the session opens it with the sheet's entry taken (Back returns where the person
// was); on a phone ☰ opens the drawer as one entry, Back closes it, a pick navigates leaving no drawer entry; a guest
// of one session sees the levels above it as text.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, epochNow, epochPlus, SessionWorkspace } from "@earendil-works/p4/v1";
import { setRowFacts, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { Project } from "../contract.ts";
import { BY, codingWorld } from "./world.ts";

/** The page's address now: its path and query. */
const HERE = "location.pathname + location.search";

describe("the rail", { skip: BROWSER_SKIP }, () => {
	it("lists levels and sessions live, and a click pushes the row's address in the app (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.coding]));
			await browser.wait(
				`document.querySelector("[data-coding-sidebar] [data-coding-session-row='${w.loose}']") !== null`,
			);
			// A project made meanwhile shows live, by name before p3.
			const alpha = await w.store((store, ctx) =>
				store.makeWorkspace(
					{ kind: Project.name, workspace: w.coding, name: "alpha", input: { folder: "/a" }, by: BY },
					ctx,
				),
			);
			await browser.wait(`document.querySelector("[data-coding-level-row='${alpha}']") !== null`);
			const levels = await browser.evaluate<string[]>(
				`[...document.querySelectorAll("[data-coding-level='${w.coding}'] > ul > [data-coding-level-row]")].map((e) => e.dataset.codingLevelRow)`,
			);
			assert.deepEqual(levels, [alpha, w.p3]);
			// Sessions newest first: Loose ends touched later than a new one goes above it.
			const later = await w.store((store, ctx) =>
				store.makeWorkspace(
					{ kind: SessionWorkspace.name, workspace: w.coding, name: "Later", input: {}, by: BY },
					ctx,
				),
			);
			await browser.wait(`document.querySelector("[data-coding-session-row='${later}']") !== null`);
			await w.page.server.host.root(async (ctx) => {
				const facts = {
					touchedAt: epochPlus(epochNow(), 60_000),
					attention: "none",
					summary: { run: "idle", busy: 0, answeredAt: 0 },
				} as const;
				await setRowFacts(await ctx.get(Things, {}), SessionWorkspace, { row: w.loose, ...facts }, ctx);
			}, context);
			await browser.wait(
				`[...document.querySelectorAll("[data-coding-level='${w.coding}'] > ul > [data-coding-session-row]")].map((e) => e.dataset.codingSessionRow).join() === "${w.loose},${later}"`,
			);
			await browser.click(`[data-coding-fold='${w.p3}']`);
			await browser.wait(`document.querySelector("[data-coding-session-row='${w.deployFix}']") !== null`);
			// One push straight to the app's address: no address without the app replaced in place after it.
			await browser.evaluate(
				`void (window.navs = [], navigation.addEventListener("navigate", (e) => window.navs.push(e.navigationType)))`,
			);
			await browser.click(`[data-coding-row='${w.deployFix}']`);
			await browser.wait(`${HERE} === ${JSON.stringify(w.at([w.pi, w.coding, w.p3, w.deployFix]))}`);
			await browser.wait(`document.querySelector("[data-coding-session='${w.deployFix}']") !== null`);
			assert.deepEqual(await browser.evaluate("window.navs"), ["push"]);
			await browser.back();
			await browser.wait(`${HERE} === ${JSON.stringify(w.at([w.pi, w.coding]))}`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`makes a session with + New at a project: Back closes the sheet, Back from the session returns (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				const start = w.at([w.pi, w.coding, w.p3]);
				const plus = "[data-coding-project] [data-things-new]";
				// On a desktop the menu's recommended Session opens its form; on a phone the sheet lists it first.
				const pick = viewport.phone
					? '[data-things-recommended] [data-things-make="p4.sessions.session"]'
					: '[data-things-new-pick="p4.sessions.session"]';
				await w.page.open(start);
				await browser.wait(`document.querySelector(${JSON.stringify(plus)}) !== null`);
				await browser.click(plus);
				await browser.click(pick);
				await browser.wait(`document.querySelector("[data-sessions-make]") !== null`);
				await browser.back();
				await browser.wait(`document.querySelector("[data-things-add-thing]") === null`);
				assert.equal(await browser.evaluate(HERE), start);
				await browser.click(plus);
				await browser.click(pick);
				await browser.wait(`document.querySelector("[data-sessions-make-go]:not([disabled])") !== null`);
				await browser.click("[data-sessions-make-go]");
				await browser.wait(
					`document.querySelector("[data-coding-session]") !== null && location.pathname.split("/").length === 6`,
				);
				assert.ok((await browser.evaluate<string>(HERE)).endsWith("?app=p4.coding.app"));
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
			const start = w.at([w.pi, w.coding, w.p3]);
			// At the app's start the rail is the main area, with no entry of its own.
			await w.page.open(w.at([w.pi, w.coding]));
			await browser.wait(`document.querySelector("[data-coding-rail-main] [data-coding-session-row]") !== null`);
			await w.page.open(start);
			await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
			const before = (await browser.history()).index;
			await browser.click("[data-coding-rail-open]");
			await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
			await browser.back();
			await browser.wait(`document.querySelector("[data-coding-drawer]") === null`);
			assert.equal(await browser.evaluate(HERE), start);
			await browser.click("[data-coding-rail-open]");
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
			await w.page.open(w.at([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("[data-coding-inert='${w.p3}']") !== null`);
			await browser.wait(`document.querySelector("[data-coding-session-row='${w.deployFix}']") !== null`);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-coding-row='${w.loose}']") === null`),
				true,
			);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-coding-rail] > * [data-things-new]") === null`),
				true,
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});
