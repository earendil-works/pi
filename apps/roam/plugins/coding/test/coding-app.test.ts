// The coding app in a browser on the real server: the session, the project and the start drawn on a phone (the
// session's real composer and transcript, the project's start in its folder, the drawer); the start screen where the
// reader's role makes no session (a guest at Pi: her session opened in its stead; a Viewer of a project there: why, no
// composer; an Editor of a project at Pi: Where picking it, the composer back); a session archived while
// shown going up to its place, its row back after Restore; the session's Settings tab from its rail row on a phone (its things grouped as on a place's face),
// opening a thing's Settings in a drawer over the list and closing it, or in the same tab on desktop; a guest below Pi
// drawn in the app; a project made with the rail's + New (its folder picked in the folder picker) opened in the app. A
// place's Settings face in the app: no Move, Archive or Delete (its rail row has them), a thing's row opening the
// thing's Settings face in one step, its ⋯ the row sheet without a Settings row; the thing's face with Rename (the
// face's own head's name edited in place), Move and Delete; a thing nobody is let in on (Global's Helpers, a test
// kind) opening its face from its row too, with no ⋯. The app fills the page's main area below the bar, in a browser
// and in an app's titlebar area (ERNDL-1186). The address's choices, the main area by focus, the start screen's bar, a
// Settings face's head on a desktop, + New here and the first-login ask are the component cases' (`coding-app.component.test.tsx`,
// ERNDL-1768).

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BackupKind } from "@earendil-works/pi-roam/v1/backup";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { commandRow, menuClosed, pathTo, pickHome } from "../../../test/page-tools.ts";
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

	it("opens a Session Settings drawer over the grouped list and returns to it (phone)", async () => {
		const w = await codingWorld(PHONE, "dark");
		try {
			const { browser } = w.page;
			const session = w.at([w.pi, w.p3, w.deployFix]);
			const [plan, notes] = await w.store(async (store, ctx) => {
				const plan = await store.make(
					{ workspace: w.p3, kind: DocumentKind.name, name: "Inherited plan", by: BY, input: {} },
					ctx,
				);
				const notes = await store.make(
					{ workspace: w.deployFix, kind: DocumentKind.name, name: "My notes", by: BY, input: {} },
					ctx,
				);
				return [plan, notes] as const;
			});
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
			const face = '[data-coding-session-settings="things"] [data-things-list]';
			// Both documents, one inherited, fold into their kind's group, as on a place's face.
			const documents = `${face} [data-things-kind-group="${DocumentKind.name}"]`;
			await browser.settled(documents);
			await browser.click(documents);
			const planRow = `${face} [data-things-kind-item="${plan}"]`;
			const notesRow = `${face} [data-things-kind-item="${notes}"]`;
			await browser.wait(
				`document.querySelector('${planRow}') !== null && document.querySelector('${notesRow}') !== null`,
			);
			assert.deepEqual(
				await browser.evaluate(`(() => {
					const list = document.querySelector('${face}').getBoundingClientRect();
					return [list.left, window.innerWidth - list.right];
				})()`),
				[16, 16],
			);
			assert.equal(await browser.evaluate(`document.querySelector('${planRow} [data-things-from]') !== null`), true);
			// The head a place's face has: the session's name, no way up (the tab is the session's own).
			assert.equal(
				await browser.text('[data-coding-session-settings="things"] [data-things-head] [data-things-name]'),
				"Deploy fix",
			);
			assert.equal(
				await browser.evaluate(
					`document.querySelector('[data-coding-session-settings="things"] [data-things-settings-up]') === null`,
				),
				true,
			);
			const overview = await browser.evaluate("location.pathname + location.search");
			// The overview arrives while the sidebar is still sliding out.
			await browser.wait(`(() => {
				const sidebar = document.querySelector('[data-coding-drawer-kept]');
				return sidebar.getBoundingClientRect().right <= 0 || getComputedStyle(sidebar).visibility === "hidden";
			})()`);
			await browser.screenshot(join(SHOTS, "coding-settings-phone.png"));
			const more = `${face} [data-things-row-more="${notes}"]`;
			const actions = `[data-things-thing-sheet="${notes}"]`;
			await browser.settled(more);
			await browser.click(more);
			await browser.settled(`${actions} [data-things-row-rename="${notes}"]`);
			assert.equal(await browser.evaluate(`document.querySelector('${actions}')?.getAttribute("role")`), "dialog");
			await browser.back();
			await browser.wait(
				`document.querySelector('${actions}') === null && document.querySelector('${notesRow}') !== null`,
			);
			await browser.evaluate(`document.querySelector('${planRow}').scrollIntoView({ block: "nearest" })`);
			await browser.click(planRow);
			const drawer = '[data-sheet-frame="drawer"]';
			const swipeDrawer = async (frame: string) => {
				const grip = `${frame} [data-things-drawer-handle]`;
				await browser.settled(grip);
				const handle = await browser.box(grip);
				const x = handle.x + handle.width / 2;
				const y = handle.y + handle.height / 2;
				await browser.swipe(x, y, x, Math.min(PHONE.height - 1, y + 280));
			};
			await browser.wait(
				`document.querySelector('${drawer} [data-coding-session-settings-drawer="thing"] [data-things-thing-settings="above"]:not([data-drawing])') !== null`,
			);
			await browser.settled(drawer);
			const header = `${drawer} [data-settings-drawer-head]`;
			assert.ok(await browser.evaluate(`document.querySelector('${drawer} [data-sheet-close]') === null`));
			assert.equal(
				await browser.evaluate(`(() => {
					const sheet = document.querySelector('${drawer}');
					return sheet.scrollWidth - sheet.clientWidth;
				})()`),
				0,
			);
			assert.equal(await browser.evaluate(`document.querySelectorAll('${header}').length`), 1);
			assert.equal(
				await browser.evaluate(`document.querySelector('${header} [data-things-name]').textContent.trim()`),
				"Inherited plan",
			);
			const edit = `${drawer} [data-things-where-it-lives]`;
			await browser.settled(edit);
			assert.ok(
				await browser.evaluate(`(() => {
					const head = document.querySelector('${header}');
					const disable = document.querySelector('${drawer} [data-things-from-line="hide"]');
					const home = document.querySelector('${edit}').closest("ul");
					const sharesDivider = (above, below) => {
						const line = parseFloat(getComputedStyle(above).borderBlockEndWidth);
						return above.getBoundingClientRect().bottom - below.getBoundingClientRect().top === line;
					};
					return sharesDivider(head, disable) && sharesDivider(disable, home);
				})()`),
				"Disable here shares a single divider with the header and Edit where it lives",
			);
			const note = `${drawer} [data-things-manage-note="hide"]`;
			await browser.wait(`document.querySelector('${note}') !== null`);
			assert.equal(await browser.text(note), "Disable here turns it off at this place and below; it stays in p3.");
			assert.equal(
				await browser.evaluate(`document.querySelector('${note}').previousElementSibling?.textContent`),
				"Manage",
			);
			assert.equal(
				await browser.evaluate(
					`parseFloat(getComputedStyle(document.querySelector('${header}')).borderBlockEndWidth) > 0`,
				),
				true,
			);
			assert.equal(
				await browser.evaluate(
					`document.querySelector('${drawer}').getBoundingClientRect().top > innerHeight * 0.1`,
				),
				true,
			);
			assert.equal(await browser.evaluate("location.pathname + location.search"), overview);
			assert.equal(await browser.evaluate(`document.querySelector('${planRow}') !== null`), true);
			await browser.back();
			await browser.wait(
				`document.querySelector('${drawer}') === null && document.querySelector('${planRow}') !== null`,
			);
			await browser.click(notesRow);
			const localDetail = `[data-coding-session-settings-drawer="thing"] [data-things-thing-settings="here"]`;
			await browser.click(`${localDetail} [data-things-move-open]`);
			const moveDrawer = `${drawer}:has([data-things-move="${notes}"])`;
			await swipeDrawer(moveDrawer);
			await browser.wait(
				`document.querySelector('${moveDrawer}') === null && document.querySelector('${localDetail}')?.checkVisibility() === true`,
			);
			await browser.back();
			await browser.wait(
				`document.querySelector('${drawer}') === null && document.querySelector('${notesRow}') !== null`,
			);
			// The face's sections below its things, in a place's order: Inherit things, Share, Manage (Opens with).
			assert.deepEqual(
				await browser.evaluate(`(() => {
					const tab = document.querySelector('[data-coding-session-settings="things"]');
					const sections = ["[data-things-list]", "[data-things-inherit]", "[data-things-share-list]", "[data-things-manage]"];
					return sections.map((section) => {
						const at = tab.querySelector(section);
						return at === null ? -1 : [...tab.querySelectorAll("*")].indexOf(at);
					}).every((at, i, all) => at >= 0 && (i === 0 || at > all[i - 1]));
				})()`),
				true,
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("opens a thing inside the same Session Settings tab and returns to the list (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const plan = await w.store((store, ctx) =>
				store.make({ workspace: w.deployFix, kind: DocumentKind.name, name: "Plan", by: BY, input: {} }, ctx),
			);
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			const more = `[data-coding-sidebar] [data-coding-item="${w.deployFix}"] [data-coding-more]`;
			await browser.settled(more);
			await browser.click(more);
			await browser.click("[data-coding-action='pi.coding.settings']");
			const body = '[data-pane-body][data-pane="side:pi.coding.session-settings"]';
			const row = `${body} [data-coding-session-settings="things"] [data-things-row="${plan}"]`;
			await browser.settled(row);
			const overview = await browser.evaluate("location.pathname + location.search");
			const groups = await browser.evaluate(
				`document.querySelectorAll('[data-coding-area] [data-pane-group]').length`,
			);
			const trigger = `${body} [data-things-row-more="${plan}"]`;
			const menu = `[data-things-row-menu="${plan}"]`;
			const before = (await browser.history()).index;
			await browser.click(trigger);
			await browser.settled(`${menu} [data-things-row-rename="${plan}"]`);
			assert.equal(await browser.evaluate(`document.querySelector('${menu}')?.getAttribute("role")`), "menu");
			assert.equal((await browser.history()).index, before, "the anchored menu adds no history entry");
			await browser.escape();
			await browser.wait(
				`document.querySelector('${menu}') === null && document.activeElement?.matches('${trigger}')`,
			);
			await browser.click(row);
			const detail = `${body} [data-coding-session-settings="thing"] [data-things-thing-settings="here"]:not([data-drawing])`;
			await browser.wait(`document.querySelector('${detail}') !== null`);
			assert.equal(
				await browser.evaluate(`document.querySelectorAll('[data-coding-area] [data-pane-group]').length`),
				groups,
			);
			assert.equal(await browser.evaluate(`document.querySelector('[data-sheet-frame]') === null`), true);
			assert.equal(await browser.evaluate(`document.querySelector('[data-pane-tab="transcript"]') !== null`), true);
			const back = `${body} [data-coding-session-settings-back]`;
			assert.equal(await browser.evaluate(`document.querySelector('${back}').textContent.trim()`), "Settings");
			await browser.click(back);
			await browser.wait(`document.querySelector('${row}') !== null`);
			assert.equal(await browser.evaluate("location.pathname + location.search"), overview);
			await browser.click(row);
			await browser.wait(`document.querySelector('${detail}') !== null`);
			await w.store((store, ctx) => store.remove({ workspace: w.deployFix, thing: plan }, ctx));
			await browser.wait(
				`location.pathname + location.search === ${JSON.stringify(overview)} && document.querySelector('${row}') === null`,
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
		it(`opens Global Settings row actions in the sidebar's ${viewport.phone ? "drawer" : "anchored menu"} (${form})`, async () => {
			const w = await codingWorld(viewport, "light", "owner");
			try {
				const { browser } = w.page;
				const thing = await w.store((store, ctx) =>
					store.make({ workspace: w.pi, kind: DocumentKind.name, name: "Plan", by: BY, input: {} }, ctx),
				);
				const globalSettings = pathTo([w.pi], "/-/~settings?app=pi.coding.app");
				const trigger = `[data-things-row-more="${thing}"]`;
				const menu = viewport.phone ? `[data-things-thing-sheet="${thing}"]` : `[data-things-row-menu="${thing}"]`;
				const rename = `${menu} [data-things-row-rename="${thing}"]`;
				await w.page.open(globalSettings);
				await browser.settled(trigger);
				const before = (await browser.history()).index;
				await browser.click(trigger);
				await browser.settled(rename);
				assert.equal((await browser.history()).index, before + (viewport.phone ? 1 : 0));
				if (!viewport.phone) {
					assert.ok(
						await browser.evaluate(`(() => {
							const anchor = document.querySelector('${trigger}').getBoundingClientRect();
							const menu = document.querySelector('${menu}');
							return menu.getAttribute("role") === "menu"
								&& Math.abs(menu.getBoundingClientRect().right - anchor.right) < 2;
						})()`),
						"the menu is aligned with the row's trigger",
					);
					assert.ok(
						await browser.evaluate(`(() => {
							const menu = document.querySelector('${menu}');
							const actions = [...menu.querySelectorAll('[role="menuitem"]')];
							return menu.textContent.trim() === actions.map((item) => item.textContent.trim()).join("");
						})()`),
						"the quick menu shows its action labels without explanatory copy",
					);
					await browser.escape();
					await browser.wait(
						`document.querySelector('${menu}') === null && document.activeElement?.matches('${trigger}')`,
					);
					await browser.click(trigger);
					await browser.click(`${menu} [data-things-row-move="${thing}"]`);
					const move = `[data-sheet-frame="modal"]:has([data-things-move="${thing}"])`;
					await browser.wait(`document.querySelector('${menu}') === null`);
					await browser.settled(move);
					await browser.escape();
					await browser.wait(`document.querySelector('${move}') === null`);
					await browser.click(trigger);
					await browser.settled(rename);
				}
				await browser.click(rename);
				const input = `[data-things-thing-sheet="${thing}"] input[data-things-row-rename]`;
				await browser.wait(`document.activeElement?.matches('${input}') === true`);
				await browser.evaluate(`document.querySelector('${input}').select()`);
				await browser.call("Input.insertText", { text: "Updated plan" });
				await browser.enter();
				await browser.wait(
					`document.querySelector('[data-things-row="${thing}"]')?.textContent.includes("Updated plan")`,
				);
				if (!viewport.phone) {
					await browser.wait(`document.querySelector('${input}') === null`);
					await browser.click(trigger);
					const remove = `${menu} [data-things-row-delete="${thing}"]`;
					await browser.settled(remove);
					assert.ok(
						await browser.evaluate(`(() => {
							const item = document.querySelector('${remove}');
							const probe = document.createElement("span");
							probe.style.color = "var(--semantic-color-text-negative)";
							item.append(probe);
							const expected = getComputedStyle(probe).color;
							probe.remove();
							return getComputedStyle(item).color === expected && getComputedStyle(item.querySelector("svg")).color === expected;
						})()`),
						"Delete and its icon use the shared destructive menu color",
					);
					await browser.click(remove);
					const confirm = `[data-things-confirm-delete="${thing}"]`;
					const cancel = `${confirm} [data-things-confirm-cancel]`;
					await browser.settled(cancel);
					await browser.click(cancel);
					await browser.wait(
						`document.querySelector('${confirm}') === null && document.querySelector('[data-things-row="${thing}"]') !== null`,
					);
					await browser.click(`[data-things-row="${thing}"]`);
					const note = `[data-coding-settings-detail="${thing}"] [data-things-manage-note="delete"]`;
					await browser.wait(`document.querySelector('${note}') !== null`);
					assert.equal(await browser.text(note), "Delete removes it for everyone, everywhere.");
					assert.equal(
						await browser.evaluate(
							`document.querySelector('${note}').previousElementSibling?.hasAttribute("data-things-manage")`,
						),
						true,
					);
				}
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`Global's Helpers row (nobody let in) opens its Settings face in one step, with its 🔒 line; no ⋯ (${form})`, async () => {
			// The fixed probe's helpers: seeded in Pi, fixed, only an agents' tick, so no person is let in.
			const w = await codingWorld(viewport, "light", "owner", ["test/plugins/fixed-probe"]);
			try {
				const { browser } = w.page;
				const things = await w.store((store, ctx) => store.placesIn(w.pi, ctx));
				const tools = things.find(({ kind }) => kind === "roam-test-fixed-probe.helpers")!.thing;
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

describe("the start screen where the reader's role makes no session", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`opens a guest's session at Pi in place of the start screen, Back not coming back to it (${form})`, async () => {
			const w = await codingWorld(viewport, "light", "guest");
			try {
				const { browser } = w.page;
				await w.page.open("/?app=pi.coding.app");
				await browser.wait(`location.pathname.endsWith(${JSON.stringify(w.deployFix)})`);
				// A Viewer: the session drawn, with no composer of hers.
				await browser.wait(`document.querySelector("[data-coding-session]")?.checkVisibility() === true`);
				await browser.wait(
					`document.querySelector("[data-coding-session] [data-transcript-edge='start']") !== null`,
				);
				const { urls } = await browser.history();
				assert.equal(
					urls.some((url) => new URL(url).pathname === "/"),
					false,
					"the start screen's entry replaced",
				);
				await browser.screenshot(join(SHOTS, `coding-start-guest-session-${form}.png`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`tells a Viewer of a project at the project why, with no composer and no Where (${form})`, async () => {
			const w = await codingWorld(viewport, "light", "member");
			try {
				const { browser } = w.page;
				const { person } = w.page.as;
				await w.store((store, ctx) =>
					store.setRole(
						{ workspace: w.p3, party: { kind: "person", person }, role: "viewer", source: BY, by: BY },
						ctx,
					),
				);
				await w.page.open(w.at([w.pi, w.p3]));
				await browser.wait(`document.querySelector("[data-coding-start-denied]")?.checkVisibility() === true`);
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-composer]") === null`),
					true,
					"no composer",
				);
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-coding-where]") === null`),
					true,
					"no Where",
				);
				assert.equal(await browser.evaluate(`location.pathname.endsWith(${JSON.stringify(w.p3)})`), true, "stays");
				await browser.screenshot(join(SHOTS, `coding-start-denied-${form}.png`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("offers a member of a project Where at Pi, picking the project bringing the composer back (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "member");
		try {
			const { browser } = w.page;
			await w.page.open("/?app=pi.coding.app");
			await browser.wait(`document.querySelector("[data-coding-start-denied] [data-coding-where]") !== null`);
			await browser.screenshot(join(SHOTS, "coding-start-denied-elsewhere-desktop.png"));
			await browser.click("[data-coding-where]");
			await browser.settled(commandRow("p3"));
			await browser.click(commandRow("p3"));
			await menuClosed(browser);
			await browser.wait(`document.querySelector("[data-coding-start-composer] [data-composer]") !== null`);
			assert.equal(await browser.evaluate(`document.querySelector("[data-coding-start-denied]") === null`), true);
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
