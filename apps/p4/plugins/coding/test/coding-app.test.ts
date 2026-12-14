// The coding app: chosen by the address (Pi opens with it: written in place as `?app=pi.coding.app` at an address with
// no choice, for a guest below Pi too; a place opening with a view is drawn by that view in the app's main area), the
// main area by focus (the start at the rail's root, a project's screen, a session's frame, a thing's own view hosted, a
// thing with no view its own Settings face, drawn by `~settings` too with a way out, a session archived while
// shown going up to its place, its row back after Restore), named by `?app=` at home its rail rooted at Pi, the
// first-login ask gone live once a model reaches Pi, and a project made with the rail's + New (its folder picked in the
// folder picker) opened in the app. A place's Settings face in the app: no Move, Archive or Delete (its rail row has
// them), a thing's row opening the thing's Settings face in one step, its ⋯ the row sheet without a Settings row; the
// thing's face with Rename (the header's title edited in place), Move and Delete; a thing nobody is let in on (Global's
// Subagents) opening its face from its row too, with no ⋯. The app fills the page's main area below the bar, in a
// browser and in an app's titlebar area (ERNDL-1186).

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { CodingApp } from "@earendil-works/p4/v1/coding";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, SHOTS, testModelProvider } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { fills, setTitlebarArea, titlebarAreas } from "../../../test/titlebar-area.ts";

describe("the coding app", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`draws the session, the project and the start (${form})`, async () => {
			const w = await codingWorld(viewport, viewport.phone ? "dark" : "light");
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
				await browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
				await browser.wait(
					`document.querySelector("[data-coding-session] [data-transcript-edge='start']") !== null`,
				);
				assert.equal(await browser.evaluate("location.search"), "?app=pi.coding.app");
				await browser.screenshot(join(SHOTS, `coding-session-${form}.png`));
				await w.page.open(w.at([w.pi, w.p3]));
				// The project's start: a new session there starts in the project's folder.
				await browser.wait(
					`document.querySelector("[data-coding-project] [data-sessions-location]")?.textContent === "This device · /home/anna/p3"`,
				);
				await browser.screenshot(join(SHOTS, `coding-project-${form}.png`));
				await w.page.open(w.at([w.pi]));
				// The start screen; on a desktop the rail beside it (on a phone behind ☰).
				await browser.wait(`document.querySelector("[data-coding-start]") !== null`);
				if (!viewport.phone) await browser.wait(`document.querySelector("[data-coding-row]") !== null`);
				await browser.screenshot(join(SHOTS, `coding-start-${form}.png`));
				if (viewport.phone) {
					await w.page.open(w.at([w.pi, w.p3]));
					await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
					await browser.click("[data-coding-rail-open]");
					// The drawer slides in: a tap aimed while it moves lands elsewhere.
					await browser.settled("[data-coding-drawer]");
					await browser.wait(`document.querySelector("[data-coding-drawer] [data-coding-row]") !== null`);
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

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`the start screen draws no title and no gear: on a phone ☰ leads the title bar, no other button (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open("/?app=pi.coding.app");
				await browser.wait(`document.querySelector("[data-coding-start] [data-coding-start-composer]") !== null`);
				assert.equal(
					await browser.evaluate<string>(
						`[...document.querySelectorAll("[data-coding-start] :is(button, h1, h2, [data-coding-place-header])")]
							.filter((e) => !e.closest("[data-coding-start-composer]"))
							.map((e) => e.outerHTML.slice(0, 60))
							.join(",")`,
					),
					"",
					"nothing above the composer",
				);
				// The title bar: no title; besides a desktop's switcher, statuses and sidebar control, only ☰ on a phone (the
				// statuses say nothing here).
				assert.equal(await browser.evaluate(`document.querySelector("[data-title-bar-title]") === null`), true);
				assert.equal(
					await browser.evaluate<string>(
						`[...document.querySelectorAll("[data-title-bar] :is(button, a)")]
							.filter((e) => !e.closest("[data-coding-rail-head]"))
							.map((e) => e.getAttribute("data-coding-rail-open") === null ? e.outerHTML.slice(0, 60) : "☰")
							.join(",")`,
					),
					viewport.phone ? "☰" : "",
					"☰ leads the phone's bar",
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("named by ?app= at home roots its rail at Pi, and hosts a thing's own view (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open("/?app=pi.coding.app");
			await browser.wait(
				`document.querySelector("[data-coding-rail='${w.pi}'] [data-coding-row='${w.p3}']") !== null`,
			);
			await browser.wait(`document.querySelector("[data-coding-start]") !== null`);
			const note = await w.store((store, ctx) =>
				store.make({ kind: NotesKind.name, workspace: w.p3, name: "Plan", input: {}, by: BY }, ctx),
			);
			await w.page.open(pathTo([w.pi, w.p3], `/t/${note}?app=pi.coding.app`));
			await browser.wait(`document.querySelector("[data-coding-hosted] [data-coding-hosted-view]") !== null`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("goes up to its place from a session archived while shown; Restore brings its row back (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("[data-coding-session-header]") !== null`);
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

	// ERNDL-1504: the app drew an empty page under the gear for a thing whose kind has no view.
	for (const viewport of [DESKTOP, PHONE]) {
		it(`shows a focused thing with no view its Settings face in the app (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				// p3's fixed Defaults: their kind has no view, so the order ends at Settings.
				const defaults = await w.store(async (store, ctx) => (await store.placesIn(w.p3, ctx))[0]!.thing);
				await w.page.open(pathTo([w.pi, w.p3], `/t/${defaults}?app=pi.coding.app`));
				await browser.wait(
					`document.querySelector("[data-coding-hosted] [data-coding-hosted-settings] [data-things-settings='thing']") !== null`,
				);
				assert.equal(await browser.evaluate("location.search"), "?app=pi.coding.app");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`Settings shows the session path, links to parent Settings and closes back to the session (${form})`, async () => {
			const w = await codingWorld(viewport, viewport.phone ? "dark" : "light");
			try {
				const { browser } = w.page;
				const session = w.at([w.pi, w.p3, w.deployFix]);
				await w.page.open(session);
				await browser.click('[data-coding-settings-gear][aria-label="Session settings"]');
				const path = "[data-coding-settings-path]";
				await browser.wait(`document.querySelector("${path} [aria-current]")?.textContent === "Deploy fix"`);
				assert.equal(await browser.evaluate(`document.querySelector("[data-things-settings-up]") === null`), true);
				await browser.screenshot(join(SHOTS, `coding-settings-${form}.png`));
				if (viewport.phone) await browser.click("[data-coding-settings-more]");
				await browser.click(`[data-coding-ancestor="${w.p3}"]`);
				await browser.wait(`document.querySelector('[data-things-workspace-settings="${w.p3}"]') !== null`);
				await browser.click("[data-coding-settings-close]");
				await browser.wait(
					`location.pathname + location.search === ${JSON.stringify(session)} && document.querySelector("[data-coding-session]") !== null`,
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("Close returns to the session when Global settings changed the root of the rail", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.store(async (store, ctx) => {
				await store.setOpensWith({ workspace: w.pi, opensWith: null }, ctx);
				await store.setOpensWith({ workspace: w.p3, opensWith: { kind: "app", app: CodingApp } }, ctx);
			});
			const session = w.at([w.pi, w.p3, w.deployFix]);
			await w.page.open(session);
			await browser.wait(`document.querySelector('[data-coding-rail="${w.p3}"]') !== null`);
			await browser.click('[data-coding-pi-settings][aria-label="Global settings"]');
			await browser.wait(
				`document.querySelector('[data-coding-settings-path] [aria-current]')?.textContent === "Global"`,
			);
			await browser.click("[data-coding-settings-close]");
			await browser.wait(
				`location.pathname + location.search === ${JSON.stringify(session)} && document.querySelector("[data-coding-session]") !== null`,
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a notebook created in Settings opens its settings, Back returns to the project settings", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const at = pathTo([w.pi, w.p3], "/-/~settings?app=pi.coding.app");
			await w.page.open(at);
			await browser.click("[data-things-new-here]");
			await browser.click(`[data-things-make="${NotesKind.name}"]`);
			await browser.wait(`document.querySelector("[data-things-thing-settings]") !== null`);
			assert.equal(await browser.evaluate(`location.pathname.endsWith("/-/~settings")`), true);
			await browser.back();
			await browser.wait(
				`location.pathname + location.search === ${JSON.stringify(at)} && document.querySelector("[data-things-new-here]") !== null`,
			);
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
				const place = pathTo([w.pi, w.p3], "/-/~settings?app=pi.coding.app");
				const thing = pathTo([w.pi, w.p3], `/t/${notebook}/-/~settings?app=pi.coding.app`);
				const here = (path: string) =>
					browser.wait(`location.pathname + location.search === ${JSON.stringify(path)}`);
				const absent = (selector: string) =>
					browser.evaluate<boolean>(`document.querySelector(${JSON.stringify(selector)}) === null`);
				await w.page.open(place);
				// The place's face: its Move, Archive and Delete are its rail row's.
				await browser.wait(`document.querySelector('[data-things-row="${notebook}"]') !== null`);
				for (const row of ["[data-things-move-open]", "[data-things-archive]", "[data-things-delete-place]"])
					assert.equal(await absent(row), true, row);
				// The row: the thing's Settings face, one step.
				const before = (await browser.history()).index;
				await browser.click(`[data-things-row="${notebook}"]`);
				await here(thing);
				assert.equal((await browser.history()).index, before + 1, "one step");
				await browser.back();
				await here(place);
				// Its ⋯: the row sheet, with no Settings row (the row goes there) and Open for its view.
				await browser.click(`[data-things-row-more="${notebook}"]`);
				await browser.wait(
					`document.querySelector('[data-things-thing-sheet="${notebook}"] [data-things-row-view]') !== null`,
				);
				assert.equal(await absent("[data-things-row-open]"), true, "no Settings row on the sheet");
				await browser.back();
				await browser.wait(`document.querySelector("[data-things-thing-sheet]") === null`);
				// The thing's face: Rename starts the header's title's edit; Move and Delete there too.
				await browser.click(`[data-things-row="${notebook}"]`);
				await here(thing);
				await browser.wait(`document.querySelector("[data-things-manage] [data-things-move-open]") !== null`);
				await browser.click("[data-things-manage] [data-things-rename-start]");
				const field = "[data-coding-settings-path] [data-things-rename]";
				await browser.wait(`document.activeElement?.matches(${JSON.stringify(field)}) === true`);
				await browser.evaluate(`document.querySelector(${JSON.stringify(field)}).select()`);
				await browser.call("Input.insertText", { text: "Plan B" });
				await browser.enter();
				await browser.wait(
					`document.querySelector("[data-coding-settings-path] [aria-current]")?.textContent === "Plan B"`,
				);
				await browser.click("[data-things-manage] [data-things-delete]");
				await browser.click("[data-things-confirm-delete] [data-things-confirm-go]");
				await here(place);
				const left = await w.store(async (store, ctx) =>
					(await store.placeOf(notebook, ctx)) === undefined ? 0 : 1,
				);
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
		it(`Global's Subagents row (nobody let in) opens its Settings face in one step, with its 🔒 line; no ⋯ (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				const tools = await w.store(
					async (store, ctx) =>
						(await store.placesIn(w.pi, ctx)).find(({ kind }) => kind === "pi.subagents.tools")!.thing,
				);
				await w.page.open(pathTo([w.pi], "/-/~settings?app=pi.coding.app"));
				await browser.wait(`document.querySelector('[data-things-row="${tools}"]') !== null`);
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
					`document.querySelector("[data-coding-hosted-settings] [data-things-thing-settings='here']:not([data-drawing]) [data-things-fixed-line]") !== null`,
				);
				assert.equal((await browser.history()).index, before + 1, "one step");
				assert.equal(
					await browser.evaluate<string>(
						`document.querySelector("[data-coding-settings-path] [aria-current]").textContent`,
					),
					"Subagents",
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("starts a session from a place's Settings face's + New here on the start screen there, as from the rail (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(pathTo([w.pi, w.p3], "/-/~settings?app=pi.coding.app"));
			await browser.wait(`document.querySelector("[data-things-new-here]") !== null`);
			await browser.click("[data-things-new-here]");
			await browser.wait(`document.querySelector('[data-things-make="pi.sessions.session"]') !== null`);
			await browser.click('[data-things-make="pi.sessions.session"]');
			// The session kind is made elsewhere (`MakeElsewhere`): the start screen with its Where at p3, no make step.
			await browser.wait(
				`document.querySelector('[data-coding-start-composer] [data-coding-where="${w.p3}"]') !== null`,
			);
			await browser.wait(`document.querySelector("[data-things-add-thing]") === null`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("gives a thing with no view its own Settings face, not its workspace's (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			// p3's fixed Defaults: their kind has no view, so the order ends at Settings.
			const defaults = await w.store(async (store, ctx) => (await store.placesIn(w.p3, ctx))[0]!.thing);
			await w.page.open(pathTo([w.pi, w.p3], `/t/${defaults}?app=pi.coding.app`));
			// Its Settings face is its only view: Close on a direct link must still leave Settings.
			await browser.wait(
				`document.querySelector("[data-coding-hosted] [data-things-settings='thing']") !== null && document.querySelector("[data-things-settings='workspace']") === null`,
			);
			assert.equal(await browser.evaluate(`document.querySelector("[data-coding-settings-gear]") === null`), true);
			await browser.click("[data-coding-settings-close]");
			await browser.wait(`document.querySelector("[data-coding-start]") !== null`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("draws `~settings` on a thing whose only face is Settings with a close button (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const defaults = await w.store(async (store, ctx) => (await store.placesIn(w.p3, ctx))[0]!.thing);
			await w.page.open(pathTo([w.pi, w.p3], `/t/${defaults}/-/~settings?app=pi.coding.app`));
			await browser.wait(
				`document.querySelector("[data-coding-hosted] [data-things-settings='thing']") !== null && document.querySelector('[data-coding-settings-close]') !== null`,
			);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-things-settings='workspace']") === null`),
				true,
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
			await w.page.open(w.at([w.pi]));
			await browser.wait(`document.querySelector("[data-sessions-first-login]") !== null`);
			await testModelProvider(w.page.server, { workspace: w.pi, by: w.page.as }, context);
			await browser.wait(`document.querySelector("[data-sessions-first-login]") === null`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("makes a project with the rail's + New, its folder picked, and opens it in the app (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const start = w.at([w.pi]);
			await w.page.open(start);
			// The rail's + New: Project opens its make step, its folder picked in the folder picker (This device's home).
			await browser.wait(`document.querySelector("[data-coding-new]") !== null`);
			await browser.click("[data-coding-new]");
			await browser.click('[data-things-make="pi.coding.project"]');
			const folder = "[data-coding-folder] [data-sessions-location]";
			await browser.wait(`document.querySelector(${JSON.stringify(folder)}) !== null`);
			await browser.click(folder);
			await browser.wait(`document.querySelector("[data-sessions-location-home]:not([disabled])") !== null`);
			await browser.click("[data-sessions-location-home]");
			await browser.wait(`document.querySelector("[data-things-make-go]:not([disabled])") !== null`);
			await browser.click("[data-things-make-go]");
			await browser.wait(
				`document.querySelector("[data-coding-project] [data-sessions-location]")?.textContent === "This device · ~"`,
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
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`draws a fresh Pi and the places below in the coding app with no ?app= asked (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi]));
				await browser.wait(`location.search === "?app=pi.coding.app"`);
				// The rail rooted at Pi (on a phone in its drawer).
				if (viewport.phone) {
					await browser.click("[data-coding-rail-open]");
					// The drawer slides in: a tap aimed while it moves lands elsewhere.
					await browser.settled("[data-coding-drawer]");
				}
				await browser.wait(`document.querySelector("[data-coding-rail='${w.pi}']") !== null`);
				await w.page.open(pathTo([w.pi, w.p3]));
				await browser.wait(`location.search === "?app=pi.coding.app"`);
				await browser.wait(
					`document.querySelector("[data-coding-hosted] [data-coding-project='${w.p3}']") !== null`,
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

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

	it("draws a place opening with a view by that view in the coding app's main area (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", ["test/plugins/test-app"]);
		try {
			const { browser } = w.page;
			await w.store((store, ctx) =>
				store.setOpensWith(
					{ workspace: w.p3, opensWith: { kind: "view", view: ids.view("p4-test-app.wide") } },
					ctx,
				),
			);
			await w.page.open(pathTo([w.pi, w.p3]));
			await browser.wait(`location.search === "?app=pi.coding.app"`);
			await browser.wait(`document.querySelector("[data-coding-hosted-view] [data-wide='${w.p3}']") !== null`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});
