// The coding app (ERNDL-1275 tests 4-7): chosen by the address (written in place as
// `?app=p4.coding.app` at a session's address with no choice), the main area by focus (the start at
// Coding, a project's screen, a session's frame, a thing's own view hosted, a thing with no view its own Settings face,
// the empty state where no Coding is on the path, an archived session Not available in place and back live after
// Restore), the first-login ask gone live once a model reaches Coding, and a project made from the start opened in the
// app. The app fills the page's main area below the bar, in a browser and in an app's titlebar area (ERNDL-1186).

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, NotesKind } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS, testModelProvider } from "@earendil-works/p4/v1/testing";
import { fills, setTitlebarArea, titlebarAreas } from "../../chrome/test/titlebar-area.ts";
import { pathTo } from "../../things/test/test-app-page.ts";
import { BY, codingWorld } from "./world.ts";

describe("the coding app", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`draws the session, the project and the start (${form})`, async () => {
			const w = await codingWorld(viewport, viewport.phone ? "dark" : "light");
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.coding, w.p3, w.deployFix]));
				await browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
				await browser.wait(
					`document.querySelector("[data-coding-session] [data-transcript-edge='start']") !== null`,
				);
				assert.equal(await browser.evaluate("location.search"), "?app=p4.coding.app");
				await browser.screenshot(join(SHOTS, `coding-session-${form}.png`));
				await w.page.open(w.at([w.pi, w.coding, w.p3]));
				await browser.wait(
					`document.querySelector("[data-coding-project-folder]")?.textContent.includes("/home/anna/p3")`,
				);
				await browser.screenshot(join(SHOTS, `coding-project-${form}.png`));
				await w.page.open(w.at([w.pi, w.coding]));
				await browser.wait(`document.querySelector("[data-coding-session-row]") !== null`);
				await browser.screenshot(join(SHOTS, `coding-start-${form}.png`));
				if (viewport.phone) {
					await w.page.open(w.at([w.pi, w.coding, w.p3]));
					await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
					await browser.click("[data-coding-rail-open]");
					await browser.wait(`document.querySelector("[data-coding-drawer] [data-coding-session-row]") !== null`);
					await browser.screenshot(join(SHOTS, `coding-drawer-${form}.png`));
				}
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

describe("the coding app's main area", { skip: BROWSER_SKIP }, () => {
	// ERNDL-1186: a height computed from the window's ran past the main area in an app's titlebar area.
	for (const viewport of [DESKTOP, PHONE]) {
		it(`fills the page's main area below the bar, in a browser and in an app's window (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.coding, w.p3, w.deployFix]));
				await browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
				for (const area of [undefined, ...titlebarAreas(viewport.width)]) {
					await setTitlebarArea(browser, area);
					assert.deepEqual(
						await browser.evaluate(fills("[data-coding-app]")),
						{ scrolls: 0, gap: 0 },
						`the coding app fills the main area: ${JSON.stringify(area)}`,
					);
				}
			} finally {
				await w.close();
			}
		});
	}

	it("shows its empty state where no Coding is on the path, and a thing's own view hosted (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(pathTo([w.pi], "?app=p4.coding.app"));
			await browser.wait(`document.querySelector("[data-coding-empty='no-coding']") !== null`);
			const note = await w.store((store, ctx) =>
				store.make({ kind: NotesKind.name, workspace: w.p3, name: "Plan", input: {}, by: BY }, ctx),
			);
			await w.page.open(pathTo([w.pi, w.coding, w.p3], `/t/${note}?app=p4.coding.app`));
			await browser.wait(`document.querySelector("[data-coding-hosted] [data-coding-hosted-view]") !== null`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("shows an archived session as Not available in place, and again after Restore (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const address = w.at([w.pi, w.coding, w.p3, w.deployFix]);
			await w.page.open(address);
			await browser.wait(`document.querySelector("[data-coding-session-header]") !== null`);
			const archived = (value: boolean) =>
				w.store((store, ctx) => store.setArchived({ parent: w.p3, workspace: w.deployFix, archived: value }, ctx));
			await archived(true);
			// The app's own Not available, in place: the rail beside it, the address kept.
			await browser.wait(`document.querySelector("[data-coding-empty='not-available']") !== null`);
			assert.equal(await browser.evaluate(`document.querySelector("[data-coding-rail]") !== null`), true);
			assert.equal(await browser.evaluate("location.pathname + location.search"), address);
			// Restored: the frame comes back live, with no reload.
			await archived(false);
			await browser.wait(`document.querySelector("[data-coding-session-header]") !== null`);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	// ERNDL-1504: the app drew an empty page under the gear for a thing whose kind has no view.
	for (const viewport of [DESKTOP, PHONE]) {
		it(`shows a focused thing with no view its Settings face in the app (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				// p3's fixed Defaults: their kind has no view, so the order ends at Settings.
				const defaults = await w.store(
					async (store, ctx) => (await store.places.here.page({ workspace: w.p3 }, 1, ctx)).items[0]!.thing,
				);
				await w.page.open(pathTo([w.pi, w.coding, w.p3], `/t/${defaults}?app=p4.coding.app`));
				await browser.wait(
					`document.querySelector("[data-coding-hosted] [data-coding-hosted-settings] [data-things-settings='thing']") !== null`,
				);
				assert.equal(await browser.evaluate("location.search"), "?app=p4.coding.app");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("gives a thing with no view its own Settings face, not its workspace's (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			// p3's fixed Defaults: their kind has no view, so the order ends at Settings.
			const defaults = await w.store(
				async (store, ctx) => (await store.places.here.page({ workspace: w.p3 }, 1, ctx)).items[0]!.thing,
			);
			await w.page.open(pathTo([w.pi, w.coding, w.p3], `/t/${defaults}?app=p4.coding.app`));
			await browser.wait(`document.querySelector("[data-coding-thing-settings]") !== null`);
			await browser.click("[data-coding-thing-settings]");
			await browser.wait(
				`location.pathname === ${JSON.stringify(pathTo([w.pi, w.coding, w.p3], `/t/${defaults}/settings`))}`,
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("asks for a login while no model reaches a new session, gone live once one does (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.coding]));
			await browser.wait(`document.querySelector("[data-sessions-first-login]") !== null`);
			await testModelProvider(w.page.server, { workspace: w.coding, by: w.page.as }, context);
			await browser.wait(`document.querySelector("[data-sessions-first-login]") === null`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("makes a project from the start and opens it in the app (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const start = w.at([w.pi, w.coding]);
			await w.page.open(start);
			// Nothing recommended at Coding: "+ New" opens the sheet's list at once.
			await browser.wait(`document.querySelector("[data-coding-start] [data-things-new]") !== null`);
			await browser.click("[data-coding-start] [data-things-new]");
			await browser.click('[data-things-places] [data-things-make="p4.coding.project"]');
			await browser.wait(`document.querySelector("[data-coding-folder]") !== null`);
			await browser.type("[data-coding-folder]", "/home/anna/pi-mono");
			await browser.wait(`document.querySelector("[data-coding-project-next]:not([disabled])") !== null`);
			await browser.click("[data-coding-project-next]");
			await browser.wait(
				`document.querySelector("[data-coding-project-folder]")?.textContent.includes("/home/anna/pi-mono")`,
			);
			assert.ok((await browser.evaluate<string>("location.search")) === "?app=p4.coding.app");
			await browser.back();
			await browser.wait(`location.pathname + location.search === ${JSON.stringify(start)}`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});
