// The app's frame (`app-frame.tsx`, Astra's round-1 cases): the phone's drawer opens at the left edge; widening the
// viewport with it open closes it through its sheet, so no invisible sheet keeps a history entry; a swipe opening it
// takes the focus from the composer behind (a phone's caret handle would float over the drawer); the desktop's sidebar
// resizes by its border, its width kept in the browser. The app places the chrome's items in the window's title bar
// itself (`frame: "own"`): on a desktop leading the bar the switcher, the chrome's statuses (the owner's Plugins chip
// while something changed, the connection only while not connected) and the collapse control, then the session's title
// and buttons; on a phone ☰ first, the switcher at the drawer's head and the statuses at the end of the bar; none of
// the chrome's own items over the app, a phone's buttons touch targets; in an app's window that row lies in the
// titlebar area, beside the window's controls, and the phone's drawer starts its content below them.
// The desktop's sidebar collapses to a rail and opens again by one control that keeps the focus, without moving or a
// history step; the choice is kept per person on the device; the title bar stays as it was, the collapsed rail keeps
// the account and Pi's ⚙ reachable and named in tooltips (the things switch left out), the list hidden with its scroll position and folds kept, the
// start screen's composer in place; the phone keeps its drawer.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, type Browser, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { historyMoves, pathTo, recordHistory } from "../../../test/page-tools.ts";
import { setTitlebarArea, titlebarAreas } from "../../../test/titlebar-area.ts";
import { frames } from "../../../test/transcript-page.ts";

/** A page expression: whether `selector` matches an element that is drawn and visible. */
const shown = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** A page expression: whether nothing matches `selector`. */
const none = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) === null`;

/** The window's title bar; the session's buttons in it, its title, and where the session works (`SessionLocation`). */
const BAR = "[data-title-bar]";
const HEADER = "[data-coding-session-header]";
const TITLE = `${BAR} [data-title-bar-title]`;
const LOCATION = `${TITLE} [data-sessions-location]`;

/** The sidebar, its collapse control (in the title bar), its list and the list's scroller; the main area beside it. */
const SIDEBAR = "[data-coding-sidebar]";
const COLLAPSE = `${BAR} [data-coding-rail-collapse]`;
const RAIL = `${SIDEBAR} [data-coding-rail]`;
const SCROLL = `${SIDEBAR} [data-coding-rail-scroll]`;
const MAIN = "[data-coding-app] > main";

/** A page expression: the collapse control's action name and disclosure state, not a pressed toggle. */
const CONTROL = `["aria-label", "aria-expanded", "aria-pressed"].map(name => document.querySelector(${JSON.stringify(COLLAPSE)}).getAttribute(name))`;

/** A page expression: the focused element's test hook among the collapsed rail's controls, else its tag. */
const FOCUSED =
	"(() => { const e = document.activeElement; for (const a of ['data-switcher-pi', 'data-switcher', 'data-coding-rail-collapse', 'data-account-menu', 'data-coding-pi-settings']) if (e?.hasAttribute(a)) return a; return e?.tagName ?? null; })()";

/** A page expression: whether a tooltip naming a compact control shows `name`. */
const tip = (name: string) =>
	`[...document.querySelectorAll("[data-compact-tip], [data-coding-tip]")].some((e) => e.textContent === ${JSON.stringify(name)} && e.checkVisibility({ opacityProperty: true }))`;

/** Opens the world's session in the coding app and waits for the sidebar's control. */
async function openSession(w: CodingWorld): Promise<void> {
	await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
	await w.page.browser.wait(shown(RAIL));
	await w.page.browser.wait(shown(COLLAPSE));
}

/** Collapses the sidebar by a click on its control. */
async function collapse(browser: Browser): Promise<void> {
	await browser.click(COLLAPSE);
	await browser.wait(`document.querySelector(${JSON.stringify(COLLAPSE)})?.getAttribute("aria-expanded") === "false"`);
}

/** Presses Tab in the focused element. */
async function tab(browser: Browser): Promise<void> {
	for (const type of ["keyDown", "keyUp"])
		await browser.call("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
}

/** Presses Shift+Tab in the focused element. */
async function backTab(browser: Browser): Promise<void> {
	for (const type of ["keyDown", "keyUp"])
		await browser.call("Input.dispatchKeyEvent", {
			type,
			key: "Tab",
			code: "Tab",
			windowsVirtualKeyCode: 9,
			modifiers: 8,
		});
}

/** A user plugin's web facet that builds. */
const WEB_OK = 'import { defineFacet } from "@earendil-works/p4/v1";\nexport default defineFacet(() => {});\n';

describe("the app's frame", { skip: BROWSER_SKIP }, () => {
	it("opens the drawer at the left edge (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3]));
			await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
			await browser.click("[data-coding-rail-open]");
			// The drawer slides in: a tap aimed while it moves lands elsewhere.
			await browser.settled("[data-coding-drawer]");
			await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
			await browser.evaluate(
				"Promise.all(document.getAnimations().filter((a) => a.effect.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {})))",
			);
			const box = await browser.box("[data-coding-drawer]");
			assert.ok(Math.abs(box.x) < 2, `the drawer at x ${box.x}`);
		} finally {
			await w.close();
		}
	});

	it("takes the focus from the main area's field when a swipe opens the drawer (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			await w.page.open("/?app=pi.coding.app");
			const field = "[data-coding-start-composer] [data-message]";
			await browser.wait(`document.querySelector(${JSON.stringify(field)}) !== null`);
			await browser.evaluate(`document.querySelector(${JSON.stringify(field)}).focus()`);
			await browser.wait(`document.activeElement === document.querySelector(${JSON.stringify(field)})`);
			// In headless Chromium the focus also leaves as the chrome takes it for the drawer's history entry, so this pins
			// the outcome a phone needs, not the frame's own blur (a phone's caret handle stayed: checked on the device).
			// Below the composer: a drag on its field is the field's.
			await browser.swipe(100, 780, 380, 780);
			await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
			await browser.wait(`!document.querySelector("[data-coding-app] > main")?.contains(document.activeElement)`);
		} finally {
			await w.close();
		}
	});

	// Page audit round 2 (coding D4): the widening's cleanup stopped the listeners only, so a swipe under way stayed
	// active: back at the phone's width the drawer showed open with no sheet for Back to close, and no swipe began.
	it("ends a swipe under way when the viewport widens: back at a phone's width the drawer is closed (phone, desktop, phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3]));
			await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
			const touch = (type: string, x: number) =>
				browser.call("Input.dispatchTouchEvent", {
					type,
					touchPoints: type === "touchEnd" ? [] : [{ x, y: 600 }],
				});
			// A drag under way, the drawer following the finger.
			await touch("touchStart", 100);
			for (let x = 110; x <= 300; x += 10) await touch("touchMove", x);
			await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
			await browser.size(DESKTOP);
			await browser.wait(`document.querySelector("[data-coding-sidebar]") !== null`);
			await touch("touchEnd", 300);
			await browser.size(PHONE);
			await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
			await frames(browser);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-coding-drawer]") === null`),
				true,
				"no drawer held open by an ended swipe",
			);
			// A new swipe opens it, through its sheet.
			await browser.swipe(100, 600, 380, 600);
			await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
			await browser.wait(`history.state?.p4sheet !== undefined`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("closes the drawer when the viewport widens, leaving its history entry (phone, then desktop)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3]));
			await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
			const base = (await browser.history()).index;
			await browser.click("[data-coding-rail-open]");
			// The drawer slides in: a tap aimed while it moves lands elsewhere.
			await browser.settled("[data-coding-drawer]");
			await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
			await browser.size(DESKTOP);
			await browser.wait(`document.querySelector("[data-coding-sidebar]") !== null`);
			await browser.wait(`history.state?.p4sheet === undefined`);
			await frames(browser);
			assert.equal((await browser.history()).index, base);
			assert.equal(await browser.evaluate(`document.querySelector("[data-coding-drawer]") === null`), true);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("resizes the sidebar by its border, dragged or stepped, and keeps its width in this browser (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3]));
			await browser.wait(shown("[data-coding-splitter]"));
			const sidebarWidth = `Math.round(document.querySelector("[data-coding-sidebar]").getBoundingClientRect().width)`;
			const before = await browser.evaluate<number>(sidebarWidth);
			const splitter = await browser.box("[data-coding-splitter]");
			await browser.drag("[data-coding-splitter]", splitter.x + 80, splitter.y + splitter.height / 2);
			await browser.wait(`Math.abs(${sidebarWidth} - ${before + 80}) <= 2`);
			await browser.evaluate(`document.querySelector("[data-coding-splitter]").focus()`);
			for (const type of ["rawKeyDown", "keyUp"])
				await browser.call("Input.dispatchKeyEvent", {
					type,
					key: "ArrowLeft",
					code: "ArrowLeft",
					windowsVirtualKeyCode: 37,
				});
			await browser.wait(`Math.abs(${sidebarWidth} - ${before + 64}) <= 2`);
			await collapse(browser);
			assert.equal(await browser.evaluate(none("[data-coding-splitter]")), true, "no resize grip while compact");
			await browser.enter();
			await browser.wait(shown("[data-coding-splitter]"));
			await browser.wait(`Math.abs(${sidebarWidth} - ${before + 64}) <= 2`);

			await w.page.open(w.at([w.pi, w.p3]));
			await browser.wait(shown("[data-coding-splitter]"));
			await browser.wait(`Math.abs(${sidebarWidth} - ${before + 64}) <= 2`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("the sidebar's collapse", { skip: BROWSER_SKIP }, () => {
	for (const colorScheme of ["light", "dark"] as const) {
		it(`collapses to a rail and opens again by its control, the main area taking the room (desktop, ${colorScheme})`, async () => {
			const w = await codingWorld(DESKTOP, colorScheme);
			try {
				const { browser } = w.page;
				await openSession(w);
				const open = await browser.box(SIDEBAR);
				const main = await browser.box(MAIN);
				assert.deepEqual(await browser.evaluate(CONTROL), ["Collapse sidebar", "true", null]);
				await collapse(browser);
				assert.deepEqual(await browser.evaluate(CONTROL), ["Expand sidebar", "false", null]);
				assert.equal(await browser.evaluate(shown(RAIL)), false, "the collapsed rail shows no list");
				const rail = await browser.box(SIDEBAR);
				assert.ok(rail.width < 80, `the collapsed rail ${rail.width} px wide`);
				const wider = await browser.box(MAIN);
				assert.ok(
					Math.abs(wider.width - (main.width + open.width - rail.width)) <= 1,
					`the main area takes the room: ${main.width} → ${wider.width}`,
				);
				await browser.click(COLLAPSE);
				await browser.wait(shown(RAIL));
				assert.deepEqual(await browser.evaluate(CONTROL), ["Collapse sidebar", "true", null]);
				assert.equal((await browser.box(SIDEBAR)).width, open.width);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("keeps the focus on its control as it collapses and opens, by a click and by the keyboard (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await openSession(w);
			await collapse(browser);
			assert.equal(await browser.evaluate(FOCUSED), "data-coding-rail-collapse", "after a click");
			await browser.enter();
			await browser.wait(shown(RAIL));
			assert.equal(await browser.evaluate(FOCUSED), "data-coding-rail-collapse", "after Enter, opened");
			await browser.enter();
			await browser.wait(`!(${shown(RAIL)})`);
			assert.equal(await browser.evaluate(FOCUSED), "data-coding-rail-collapse", "after Enter, collapsed");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("keeps the title bar as it was, the account and Pi's ⚙ in the collapsed rail, each named in a tooltip, no things switch (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await openSession(w);
			await browser.wait(shown(`${SIDEBAR} [data-account-menu]`));
			// The bar's π, switcher and control where the expanded sidebar has them; the rail's names as it shows them.
			const head = ["[data-switcher-pi]", "[data-switcher]", "[data-coding-rail-collapse]"];
			const boxes = async () => Promise.all(head.map((selector) => browser.box(`${BAR} ${selector}`)));
			const before = await boxes();
			const app = await browser.text(`${BAR} [data-switcher]`);
			const person = await browser.evaluate<string>(
				`document.querySelector("${SIDEBAR} [data-account-menu] [data-person-initial]").nextElementSibling.textContent`,
			);
			const gear = await browser.evaluate<string>(
				`document.querySelector("${SIDEBAR} [data-coding-pi-settings]").getAttribute("aria-label")`,
			);
			await collapse(browser);
			assert.deepEqual(await boxes(), before, "the title bar's π, switcher and control stay as they were");
			assert.equal(await browser.text(`${BAR} [data-switcher]`), app, "the switcher names the app");
			assert.deepEqual(
				await browser.evaluate(
					`["[data-account-menu]", "[data-coding-pi-settings]"].map((s) => document.querySelector(${JSON.stringify(SIDEBAR)} + " " + s)?.getAttribute("aria-label") ?? null)`,
				),
				[person, gear],
			);
			assert.equal(
				await browser.evaluate(none(`${SIDEBAR} [data-coding-things-switch]`)),
				true,
				"no things switch in the collapsed rail: no list to fill",
			);
			// By the keyboard, from the account to the gear and back, each showing its name in a tooltip.
			await browser.evaluate(`document.querySelector("${SIDEBAR} [data-account-menu]").focus()`);
			await tab(browser);
			assert.equal(await browser.evaluate(FOCUSED), "data-coding-pi-settings");
			await browser.wait(tip(gear));
			await backTab(browser);
			assert.equal(await browser.evaluate(FOCUSED), "data-account-menu");
			await browser.wait(tip(person));
			// The switcher still switches apps while collapsed.
			await browser.click(`${BAR} [data-switcher]`);
			await browser.wait(shown('[data-switcher-popup] [data-switcher-app="pi.home.app"]'));
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("scrolls a short compact rail to its focused gear without moving the main area at large text sizes", async () => {
		// The rail below the title bar shorter than its foot at twice the text size.
		const w = await codingWorld({ ...DESKTOP, height: 220 });
		try {
			const { browser } = w.page;
			await w.page.open("/-/~plugins?app=pi.coding.app");
			await browser.wait(shown(`${SIDEBAR} [data-coding-pi-settings]`));
			await browser.evaluate('void (document.documentElement.style.fontSize = "200%")');
			const width = (await browser.box(SIDEBAR)).width;
			await collapse(browser);
			await tab(browser);
			await tab(browser);
			assert.equal(await browser.evaluate(FOCUSED), "data-coding-pi-settings");
			const scroll = await browser.evaluate<[number, number]>(`(() => {
				const sidebar = document.querySelector("${SIDEBAR}");
				return [sidebar.scrollTop, sidebar.closest("main").scrollTop];
			})()`);
			assert.equal(scroll[1], 0, "focusing the gear does not scroll the page's main area");
			assert.ok(scroll[0] > 0, "only the compact rail scrolls");
			await browser.click(`${SIDEBAR} [data-coding-pi-settings]`);
			await browser.wait(shown('[data-coding-pi-settings="on"]'));
			await browser.evaluate(`document.querySelector("${COLLAPSE}").focus()`);
			await browser.enter();
			await browser.wait(shown("[data-coding-splitter]"));
			assert.equal((await browser.box(SIDEBAR)).width, width);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("keeps the rail's scroll position and folds while collapsed (desktop)", async () => {
		// Short enough for the rail to scroll once its Archive is open.
		const w = await codingWorld({ ...DESKTOP, height: 300 });
		try {
			const { browser } = w.page;
			await openSession(w);
			const fold = `${SIDEBAR} [data-coding-archive-fold]`;
			await browser.evaluate(`document.querySelector(${JSON.stringify(fold)}).scrollIntoView({ block: "center" })`);
			await browser.click(fold);
			await browser.wait(
				`document.querySelector("${SIDEBAR} [data-coding-archive]")?.dataset.codingArchive === "open"`,
			);
			const scroller = `document.querySelector(${JSON.stringify(SCROLL)})`;
			await browser.wait(`${scroller}.scrollHeight > ${scroller}.clientHeight`);
			await browser.evaluate(`${scroller}.scrollTop = ${scroller}.scrollHeight`);
			const top = await browser.evaluate<number>(`${scroller}.scrollTop`);
			assert.ok(top > 0, "the rail scrolled");
			await collapse(browser);
			await browser.click(COLLAPSE);
			await browser.wait(shown(RAIL));
			assert.equal(await browser.evaluate(`${scroller}.scrollTop`), top, "where it was scrolled");
			assert.equal(
				await browser.evaluate(`document.querySelector("${SIDEBAR} [data-coding-archive]").dataset.codingArchive`),
				"open",
				"its Archive still open",
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("keeps the choice per person on this device across a reload; the phone keeps its drawer (desktop, then phone)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
			await browser.wait(shown(COLLAPSE));
			await collapse(browser);
			await browser.reload();
			await browser.wait(shown("[data-coding-session-header]"));
			await browser.wait(shown(COLLAPSE));
			assert.equal(
				await browser.evaluate(`document.querySelector(${JSON.stringify(COLLAPSE)}).getAttribute("aria-expanded")`),
				"false",
				"collapsed after a reload",
			);
			assert.equal(await browser.evaluate(shown(RAIL)), false);
			// The phone has no sidebar to collapse: its drawer shows the whole rail, with no collapse control.
			await browser.size(PHONE);
			await browser.wait(shown("[data-coding-rail-open]"));
			await browser.click("[data-coding-rail-open]");
			// The drawer slides in: a tap aimed while it moves lands elsewhere.
			await browser.settled("[data-coding-drawer]");
			await browser.wait(shown("[data-coding-drawer] [data-coding-rail]"));
			assert.equal(await browser.evaluate(none("[data-coding-rail-collapse]")), true);
			await browser.escape();
			await browser.wait(none("[data-coding-drawer]"));
			await browser.size(DESKTOP);
			await browser.wait(shown(COLLAPSE));
			await browser.click(COLLAPSE);
			await browser.wait(shown(`${SIDEBAR} [data-coding-rail]`));
			await browser.reload();
			await browser.wait(shown(`${SIDEBAR} [data-coding-rail]`));
			assert.equal(
				await browser.evaluate(`document.querySelector(${JSON.stringify(COLLAPSE)}).getAttribute("aria-expanded")`),
				"true",
				"open after a reload",
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("keeps the chrome's statuses leading the title bar, expanded or collapsed (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser, server } = w.page;
			// A plugin whose web facet fails to build: the owner's chip says so from the page's start.
			await mkdir(server.userRoot, { recursive: true });
			await writeFile(join(server.userRoot, "probe.web.tsx"), "export const broken = ;\n");
			await server.apply(context);
			await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
			const chip = `${BAR} [data-coding-rail-head] [data-plugins-chip]`;
			await browser.wait(shown(chip));
			await collapse(browser);
			await browser.wait(shown(chip));
			assert.equal(await browser.evaluate(none(`${HEADER} [data-plugins-chip]`)), true);
			assert.equal(await browser.evaluate(none(`${SIDEBAR} [data-plugins-chip]`)), true);
			// The start screen, which has no title or buttons of its own on a desktop: the same.
			await w.page.open("/?app=pi.coding.app");
			await browser.wait(shown("[data-coding-start-composer]"));
			await browser.wait(shown(chip));
			await browser.click(COLLAPSE);
			await browser.wait(shown(`${SIDEBAR} [data-coding-rail]`));
			assert.equal(await browser.evaluate(shown(chip)), true);
			assert.equal(await browser.evaluate(none("[data-coding-start] [data-plugins-chip]")), true);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("keeps the start screen's composer in place as the sidebar collapses with nothing to say (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open("/?app=pi.coding.app");
			const composer = "[data-coding-start-composer]";
			await browser.wait(shown(composer));
			await browser.wait(shown(COLLAPSE));
			const before = await browser.box(composer);
			await collapse(browser);
			const after = await browser.box(composer);
			assert.equal(after.y, before.y, "the composer stays at its height");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("collapses and opens at once, nothing animating (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await openSession(w);
			// The click's handler has run when the click returns: the width is the rail's in that same frame, and no animation
			// or transition runs in the sidebar or on the main area (a status's endless pulse is no move).
			const still = `(() => { const s = document.querySelector(${JSON.stringify(SIDEBAR)}); const m = document.querySelector(${JSON.stringify(MAIN)}); return [s.getBoundingClientRect().width, [...s.getAnimations({ subtree: true }), ...m.getAnimations()].filter((a) => a.effect.getTiming().iterations !== Infinity).length]; })()`;
			await browser.click(COLLAPSE);
			const [width, moving] = await browser.evaluate<[number, number]>(still);
			assert.ok(width < 80, `the rail's width at once: ${width}`);
			assert.equal(moving, 0, "nothing animates");
			await browser.click(COLLAPSE);
			const [opened, after] = await browser.evaluate<[number, number]>(still);
			assert.ok(opened > 200, `the sidebar's width at once: ${opened}`);
			assert.equal(after, 0, "nothing animates");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("moves no history as it collapses and opens: neither is a step (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await recordHistory(w.page);
			await openSession(w);
			const before = [await browser.evaluate<string>("location.href"), (await historyMoves(w.page)).length];
			await collapse(browser);
			await browser.click(COLLAPSE);
			await browser.wait(shown(RAIL));
			assert.deepEqual(
				[await browser.evaluate<string>("location.href"), (await historyMoves(w.page)).length],
				before,
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("the app's items in the title bar", { skip: BROWSER_SKIP }, () => {
	it("aligns New with a session's mark and label (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await openSession(w);
			const row = `[data-coding-row="${w.loose}"]`;
			await browser.wait(shown(`${row} svg`));
			// These filled SVGs have different amounts of empty space in their viewBoxes. Measure their paths in page
			// coordinates, not the matching buttons (or SVG boxes), which would pass even with the glyphs misaligned.
			type Columns = readonly [marker: number, label: number];
			const [session, ...rows] = await browser.evaluate<[Columns, Columns]>(`(() => {
				const q = (s) => document.querySelector(s);
				const ink = (control, fraction) => {
					const svg = control.querySelector('svg'), b = svg.getBBox();
					return new DOMPoint(b.x + b.width * fraction, b.y).matrixTransform(svg.getScreenCTM()).x;
				};
				const columns = (lead, label) => {
					const text = document.createRange(); text.selectNodeContents(label);
					return [ink(lead, 0.5), text.getBoundingClientRect().left];
				};
				const row = q(${JSON.stringify(row)});
				return [columns(row, row.querySelector('[data-coding-row-name]')),
					columns(q('[data-coding-new]'), q('[data-coding-new] span'))];
			})()`);
			for (const columns of rows) {
				for (const i of [0, 1] as const) {
					assert.ok(Math.abs(columns[i] - session[i]) < 0.5, `column ${i}: ${columns[i]} vs ${session[i]}`);
				}
			}
		} finally {
			await w.close();
		}
	});

	for (const colorScheme of ["light", "dark"] as const) {
		it(`leads the bar with the switcher and the statuses, the session's title and buttons after them (desktop, ${colorScheme})`, async () => {
			const w = await codingWorld(DESKTOP, colorScheme);
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
				await browser.wait(shown(`${TITLE} h1`));
				await browser.wait(
					shown(`${BAR} [data-title-bar-slot="leading"] [data-coding-rail-head] [data-switcher-pi]`),
				);
				assert.equal(await browser.evaluate(shown(`${BAR} [data-coding-rail-head] [data-switcher]`)), true);
				// Connected: the bar says nothing of the connection; the session's items have none of the chrome's items.
				await browser.wait(none(`${BAR} [data-connection]`));
				assert.equal(await browser.evaluate(none(`${HEADER} :is([data-connection], [data-plugins-chip])`)), true);
				assert.equal(
					await browser.evaluate(`document.querySelector("${TITLE} h1").textContent.includes("Deploy fix")`),
					true,
					"the bar names the session",
				);
				assert.equal(
					await browser.evaluate(
						`document.querySelector("${HEADER}")?.closest("[data-title-bar-slot]")?.dataset.titleBarSlot`,
					),
					"trailing",
				);
				// The sidebar and the main area start right below the bar.
				const bar = await browser.box(BAR);
				for (const below of [SIDEBAR, MAIN]) assert.equal((await browser.box(below)).y, bar.y + bar.height, below);
				// One line: where the session works sits beside its name.
				await browser.wait(shown(LOCATION));
				const name = await browser.box(`${TITLE} h1`);
				const where = await browser.box(LOCATION);
				assert.ok(where.x >= name.x + name.width, "where the session works sits after its name");
				assert.ok(Math.abs(where.y + where.height / 2 - (name.y + name.height / 2)) <= 4, "on the name's line");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("shows the owner's Plugins chip leading the title bar while a plugin changed (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser, server } = w.page;
			await mkdir(server.userRoot, { recursive: true });
			await writeFile(join(server.userRoot, "probe.web.tsx"), WEB_OK);
			await server.apply(context);
			await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
			await browser.wait(shown(`${BAR} [data-coding-rail-head] [data-switcher]`));
			assert.equal(await browser.evaluate(none("[data-plugins-chip]")), true);
			await writeFile(join(server.userRoot, "probe.web.tsx"), `${WEB_OK}// edited\n`);
			await browser.wait(shown(`${BAR} [data-coding-rail-head] [data-plugins-chip]`));
			assert.equal(await browser.evaluate(none(`${HEADER} [data-plugins-chip]`)), true);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
		} finally {
			await w.close();
		}
	});

	for (const colorScheme of ["light", "dark"] as const) {
		it(`leads the bar with ☰ on a phone, the switcher at the drawer's head, the statuses at the bar's end (phone, ${colorScheme})`, async () => {
			const w = await codingWorld(PHONE, colorScheme);
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
				await browser.wait(shown(`${BAR} [data-title-bar-slot="leading"] [data-coding-rail-open]`));
				assert.equal(
					await browser.evaluate(none(`${BAR} [data-switcher]`)),
					true,
					"no switcher in the phone's bar",
				);
				// Every button of the bar's slots a touch target, as the chrome's own (phone-bar.test.ts); the title's
				// line (where the session works) is text.
				assert.deepEqual(
					await browser.evaluate(
						`[...document.querySelectorAll(${JSON.stringify(`${BAR} :is([data-title-bar-slot="leading"], [data-title-bar-slot="trailing"]) button`)})].filter((b) => { const r = b.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).map((b) => b.getAttribute("aria-label") + ": " + Math.round(b.getBoundingClientRect().width) + "x" + Math.round(b.getBoundingClientRect().height))`,
					),
					[],
					"touch targets in the phone's bar",
				);
				// On a phone where the session works goes under its name.
				await browser.wait(shown(LOCATION));
				const name = await browser.box(`${TITLE} h1`);
				assert.ok(
					(await browser.box(LOCATION)).y >= name.y + name.height - 1,
					"where the session works under its name",
				);
				assert.equal(await browser.evaluate(none("[data-coding-sidebar]")), true);
				await browser.click("[data-coding-rail-open]");
				// The drawer slides in: a tap aimed while it moves lands elsewhere.
				await browser.settled("[data-coding-drawer]");
				await browser.wait(shown("[data-coding-drawer] [data-coding-rail-head] [data-switcher]"));
				// The statuses are the bar's on a phone, never the drawer's.
				assert.equal(
					await browser.evaluate(none("[data-coding-drawer] [data-coding-rail-head] [data-connection]")),
					true,
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	// The bug the title bar fixes: the app's top row dropped below an app window's controls.
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`lays its top row in an app window's titlebar area, beside the window's controls (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
				await browser.wait(shown(`${TITLE} h1`));
				const first = viewport.phone ? `${BAR} [data-coding-rail-open]` : `${BAR} [data-switcher-pi]`;
				for (const area of titlebarAreas(viewport.width)) {
					const where = JSON.stringify(area);
					await setTitlebarArea(browser, area);
					const bar = await browser.box(BAR);
					assert.ok((await browser.box(first)).x >= area.x, `its first control after the window's: ${where}`);
					const gear = await browser.box(`${HEADER} [data-coding-settings-gear]`);
					assert.ok(gear.x + gear.width <= area.x + area.width, `its last control before the window's: ${where}`);
					assert.equal((await browser.box("[data-coding-app]")).y, bar.y + bar.height, `the app below: ${where}`);
				}
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("starts the drawer's content below an app window's controls, its background to the top (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
			await browser.wait(shown(`${BAR} [data-coding-rail-open]`));
			const area = titlebarAreas(PHONE.width)[0]!;
			await setTitlebarArea(browser, area);
			await browser.click("[data-coding-rail-open]");
			await browser.wait(shown("[data-coding-drawer] [data-switcher-pi]"));
			assert.equal((await browser.box("[data-coding-drawer]")).y, 0, "the drawer at the window's top");
			assert.ok(
				(await browser.box("[data-coding-drawer] [data-switcher-pi]")).y >= area.y + area.height,
				"π below the window's controls",
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
