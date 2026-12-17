// The coding app in a browser on the real server: the session, the project and the start drawn on a phone (the
// session's real composer and transcript, the project's start in its folder, the drawer); a session archived while
// shown going up to its place, its row back after Restore; a session's Settings face from its rail row's ⋯ on a phone,
// its own head naming it and its way up to the parent's Settings; a guest below Pi
// drawn in the app; a project made with the rail's + New (its folder picked in the folder picker) opened in the app. A
// place's Settings face in the app: no Move, Archive or Delete (its rail row has them), a thing's row opening the
// thing's Settings face in one step, its ⋯ the row sheet without a Settings row; the thing's face with Rename (the
// face's own head's name edited in place), Move and Delete; a thing nobody is let in on (Global's Helpers, a test
// kind) opening its face from its row too, with no ⋯. The app fills the page's main area below the bar, in a browser
// and in an app's titlebar area (ERNDL-1186). The address's choices, the main area by focus, the start screen's bar, a
// Settings face's head on a desktop, + New here and the first-login ask are page stand-ins' (`coding-app.test.tsx`,
// ERNDL-1768).

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BackupKind } from "@earendil-works/p4/v1/backup";
import { DocumentKind } from "@earendil-works/p4/v1/markdown-documents";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { pathTo, pickHome } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { fills, setTitlebarArea, titlebarAreas } from "../../../test/titlebar-area.ts";

describe("the coding app", { skip: BROWSER_SKIP }, () => {
	it("draws the session, the project and the start (phone)", async () => {
		const w = await codingWorld(PHONE, "dark");
		try {
			const { browser } = w.page;
			await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
			await browser.wait(`document.querySelector("[data-coding-session] [data-transcript-edge='start']") !== null`);
			assert.equal(await browser.evaluate("location.search"), "?app=pi.coding.app");
			await browser.screenshot(join(SHOTS, "coding-session-phone.png"));
			await w.page.open(w.at([w.pi, w.p3]));
			// The project's start: a new session there starts in the project's folder (unnamed, "Change folder" beside it).
			await browser.wait(
				`document.querySelector("[data-coding-project] [data-coding-start-change-folder]") !== null`,
			);
			await browser.screenshot(join(SHOTS, "coding-project-phone.png"));
			await w.page.open(w.at([w.pi]));
			// The start screen; on a desktop the rail beside it (on a phone behind ☰).
			await browser.wait(`document.querySelector("[data-coding-start]") !== null`);
			await browser.screenshot(join(SHOTS, "coding-start-phone.png"));
			await w.page.open(w.at([w.pi, w.p3]));
			await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
			await browser.click("[data-coding-rail-open]");
			// The drawer slides in: a tap aimed while it moves lands elsewhere.
			await browser.settled("[data-coding-drawer]");
			await browser.wait(`document.querySelector("[data-coding-drawer] [data-coding-row]") !== null`);
			await browser.screenshot(join(SHOTS, "coding-drawer-phone.png"));
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("the coding app's main area", { skip: BROWSER_SKIP }, () => {
	// ERNDL-1186: a height computed from the window's ran past the main area in an app's titlebar area.
	for (const viewport of [DESKTOP, PHONE]) {
		it(`fills the page's main area below the bar, in a browser and in an app's window (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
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

	it("goes up to its place from a session archived while shown; Restore brings its row back (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
			const archived = (value: boolean) =>
				w.store((store, ctx) => store.setArchived({ parent: w.p3, workspace: w.deployFix, archived: value }, ctx));
			await archived(true);
			// The page goes up to the project, in place: its start there, the rail beside it.
			await browser.wait(`location.pathname + location.search === ${JSON.stringify(w.at([w.pi, w.p3]))}`);
			await browser.wait(`document.querySelector("[data-coding-project]") !== null`);
			assert.equal(await browser.evaluate(`document.querySelector("[data-coding-rail]") !== null`), true);
			// Restored: its row is back in the rail, live.
			await archived(false);
			await browser.wait(`document.querySelector("[data-coding-row='${w.deployFix}']") !== null`);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a session's Settings face from its rail row's ⋯ names it in its own head, its way up to the parent's (phone)", async () => {
		const w = await codingWorld(PHONE, "dark");
		try {
			const { browser } = w.page;
			const session = w.at([w.pi, w.p3, w.deployFix]);
			await w.page.open(session);
			// The session drawn for good first: its arrival closes a drawer opened before it.
			await browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
			await browser.settled("[data-coding-rail-open]");
			await browser.click("[data-coding-rail-open]");
			// The drawer slides in: click its ⋯ once it stopped moving with its rail drawn.
			await browser.settled("[data-coding-drawer]");
			await browser.wait(`document.querySelector("[data-coding-drawer] [data-coding-rail]") !== null`);
			await browser.settled("[data-coding-drawer]");
			await browser.click(`[data-coding-drawer] [data-coding-item='${w.deployFix}'] [data-coding-more]`);
			await browser.click("[data-coding-action='pi.coding.settings']");
			const face = `[data-coding-hosted-settings] [data-things-workspace-settings="${w.deployFix}"]`;
			await browser.wait(
				`document.querySelector(${JSON.stringify(`${face} [data-things-head]`)})?.textContent.includes("Deploy fix") === true`,
			);
			await browser.screenshot(join(SHOTS, "coding-settings-phone.png"));
			await browser.click(`${face} [data-things-settings-up="${w.p3}"]`);
			await browser.wait(`document.querySelector('[data-things-workspace-settings="${w.p3}"]') !== null`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`a place's thing row opens its Settings face in one step, its ⋯ its sheet; the thing's face has Rename, Move and Delete (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				const plan = await w.page.server.host.root(
					async (ctx) =>
						(
							await makeThing(
								await ctx.get(Things, {}),
								DocumentKind,
								{ workspace: w.p3, name: "Plan", input: {}, by: BY },
								ctx,
							)
						).thing,
					context,
				);
				const place = pathTo([w.pi, w.p3], "/-/~settings?app=pi.coding.app");
				const thing = pathTo([w.pi, w.p3], `/t/${plan}/-/~settings?app=pi.coding.app`);
				const here = (path: string) =>
					browser.wait(`location.pathname + location.search === ${JSON.stringify(path)}`);
				const absent = (selector: string) =>
					browser.evaluate<boolean>(`document.querySelector(${JSON.stringify(selector)}) === null`);
				await w.page.open(place);
				// The place's face: its Move, Archive and Delete are its rail row's.
				await browser.wait(`document.querySelector('[data-things-row="${plan}"]') !== null`);
				for (const row of ["[data-things-move-open]", "[data-things-archive]", "[data-things-delete-place]"])
					assert.equal(await absent(row), true, row);
				// The row: the thing's Settings face, one step.
				const before = (await browser.history()).index;
				await browser.click(`[data-things-row="${plan}"]`);
				await here(thing);
				assert.equal((await browser.history()).index, before + 1, "one step");
				await browser.back();
				await here(place);
				// Its ⋯: the row sheet, with no Settings row (the row goes there) and Open for its view.
				await browser.click(`[data-things-row-more="${plan}"]`);
				await browser.wait(
					`document.querySelector('[data-things-thing-sheet="${plan}"] [data-things-row-view]') !== null`,
				);
				assert.equal(await absent("[data-things-row-open]"), true, "no Settings row on the sheet");
				await browser.back();
				await browser.wait(`document.querySelector("[data-things-thing-sheet]") === null`);
				// The thing's face: Rename starts the edit of its own head's name; Move and Delete there too.
				await browser.click(`[data-things-row="${plan}"]`);
				await here(thing);
				await browser.wait(`document.querySelector("[data-things-manage] [data-things-move-open]") !== null`);
				await browser.click("[data-things-manage] [data-things-rename-start]");
				const field = "[data-coding-hosted-settings] [data-things-head] [data-things-rename]";
				await browser.wait(`document.activeElement?.matches(${JSON.stringify(field)}) === true`);
				await browser.evaluate(`document.querySelector(${JSON.stringify(field)}).select()`);
				await browser.call("Input.insertText", { text: "Plan B" });
				await browser.enter();
				await browser.wait(
					`document.querySelector("[data-coding-hosted-settings] [data-things-head]")?.textContent.includes("Plan B") === true`,
				);
				await browser.click("[data-things-manage] [data-things-delete]");
				await browser.click("[data-things-confirm-delete] [data-things-confirm-go]");
				await here(place);
				const left = await w.store(async (store, ctx) => ((await store.placeOf(plan, ctx)) === undefined ? 0 : 1));
				assert.equal(left, 0, "deleted");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`Global's Helpers row (nobody let in) opens its Settings face in one step, with its 🔒 line; no ⋯ (${form})`, async () => {
			// The fixed probe's helpers: seeded in Pi, fixed, only an agents' tick, so no person is let in.
			const w = await codingWorld(viewport, "light", "owner", ["test/plugins/fixed-probe"]);
			try {
				const { browser } = w.page;
				const things = await w.store((store, ctx) => store.placesIn(w.pi, ctx));
				const tools = things.find(({ kind }) => kind === "p4-test-fixed-probe.helpers")!.thing;
				const backup = things.find(({ kind }) => kind === BackupKind.name)!.thing;
				const globalSettings = pathTo([w.pi], "/-/~settings?app=pi.coding.app");
				const list = `[data-things-workspace-settings="${w.pi}"]`;
				const detail = "[data-coding-hosted-settings] [data-things-thing-settings='here']:not([data-drawing])";
				await w.page.open(globalSettings);
				await browser.wait(`document.querySelector('[data-things-row="${tools}"]') !== null`);
				await browser.evaluate(`document.querySelector('${list}').setAttribute("data-test-kept", "")`);
				assert.equal(
					await browser.evaluate<boolean>(`document.querySelector('[data-things-row-more="${tools}"]') === null`),
					true,
					"no ⋯ over an empty sheet",
				);
				const before = (await browser.history()).index;
				await browser.click(`[data-things-row="${tools}"]`);
				await browser.wait(
					`location.pathname + location.search === ${JSON.stringify(pathTo([w.pi], `/t/${tools}/-/~settings?app=pi.coding.app`))}`,
				);
				await browser.wait(
					`document.querySelector(${JSON.stringify(`${detail} [data-things-fixed-line]`)}) !== null`,
				);
				assert.equal((await browser.history()).index, before + 1, "one step");
				assert.equal(
					await browser.evaluate<boolean>(
						`document.querySelector("[data-coding-hosted-settings] [data-things-head]").textContent.includes("Helpers")`,
					),
					true,
				);
				if (viewport.phone) {
					assert.equal(await browser.evaluate(`document.querySelector('${list}') === null`), true);
					await browser.back();
					await browser.wait(`location.pathname + location.search === ${JSON.stringify(globalSettings)}`);
				} else {
					assert.equal(
						await browser.evaluate(`(() => {
							const list = document.querySelector('${list}[data-test-kept]');
							const detail = document.querySelector('[data-coding-settings-detail="${tools}"]');
							return list?.checkVisibility() === true && list.getBoundingClientRect().right <= detail.getBoundingClientRect().left;
						})()`),
						true,
						"the same workspace face is visible to the left of the thing",
					);
				}
				const backupRow = `${list} [data-things-row="${backup}"]`;
				await browser.wait(`document.querySelector('${backupRow}') !== null`);
				await browser.click(backupRow);
				await browser.wait(
					`document.querySelector(${JSON.stringify(`${detail} [data-backup-settings]`)})?.checkVisibility() === true`,
				);
				assert.equal(
					await browser.evaluate(`document.querySelector('${list}')?.checkVisibility() === true`),
					!viewport.phone,
				);
				if (!viewport.phone) {
					await browser.size({ ...viewport, width: 800 });
					await browser.wait(`document.querySelector('${list}')?.checkVisibility() === false`);
					assert.equal(
						await browser.evaluate('document.querySelector("[data-backup-settings]").checkVisibility()'),
						true,
					);
					await browser.size(viewport);
				}
				await browser.click(`${detail} [data-things-settings-up="${w.pi}"]`);
				await browser.wait(`location.pathname + location.search === ${JSON.stringify(globalSettings)}`);
				await browser.wait(`document.querySelector('${list}')?.checkVisibility() === true`);
				assert.equal(await browser.evaluate('document.querySelector("[data-backup-settings]") === null'), true);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("makes a project with the rail's + New, its folder picked, and opens it in the app (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const start = w.at([w.pi]);
			await w.page.open(start);
			// The rail's + New ⋯ New Project opens its make step, its folder picked in the folder picker (This device's home).
			await browser.wait(`document.querySelector("[data-coding-new-more]") !== null`);
			await browser.click("[data-coding-new-more]");
			await browser.click("[data-coding-new-entry='pi.coding.project']");
			const folder = "[data-coding-folder] [data-sessions-location]";
			await browser.wait(`document.querySelector(${JSON.stringify(folder)}) !== null`);
			await pickHome(browser, folder);
			await browser.wait(`document.querySelector("[data-things-make-go]:not([disabled])") !== null`);
			await browser.click("[data-things-make-go]");
			// The project made, its own folder Home: none named, "Change folder" beside it.
			await browser.wait(
				`document.querySelector("[data-coding-project] [data-coding-start-change-folder]") !== null`,
			);
			assert.ok((await browser.evaluate<string>("location.search")) === "?app=pi.coding.app");
			await browser.back();
			await browser.wait(`location.pathname + location.search === ${JSON.stringify(start)}`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("Pi opening with the coding app", { skip: BROWSER_SKIP }, () => {
	it("draws it for a guest present only in a session below Pi, Pi inert on her path (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "guest");
		try {
			const { browser } = w.page;
			await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
			await browser.wait(`location.search === "?app=pi.coding.app"`);
			await browser.wait(
				`document.querySelector("[data-coding-rail='${w.pi}'] [data-coding-row='${w.deployFix}']") !== null`,
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});
