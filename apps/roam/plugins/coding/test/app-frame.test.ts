// The app's frame (`app-frame.tsx`, Astra's round-1 cases): the phone's drawer opens at the left edge; widening the
// viewport with it open closes it through its sheet, so no invisible sheet keeps a history entry; a swipe opening it
// takes the focus from the composer behind (a phone's caret handle would float over the drawer); the desktop's sidebar
// resizes by its border, its width kept in the browser. The window's title bar holds the chrome's end items (the
// owner's Plugins chip while something changed, the connection only while not connected, the account) and of the app
// only ☰ on a phone, a touch target opening the drawer with Search below New and Inbox in its foot. A desktop's bar
// holds no item of the app; in an app's window that row lies in the titlebar area, beside the window's controls, and
// the phone's drawer starts its content below them. A desktop browser or Radius shell shares the window's top row
// (`extendIntoTitleBar`): the bar lies over the app, and a browser's sidebar uses the row when free. The grid's
// placement is covered in `title-row.test.ts`. Native windows keep a separate bar.
// The desktop's sidebar collapses to a rail and opens again by one control in the rail's foot that keeps the focus;
// the choice is kept per person on the device; Inbox sits left of the things switch; the collapsed rail shows New and
// Search at its top and keeps its expand control between Inbox over Settings and the Pi mark, Settings named in a
// tooltip, the things switch left out, the list hidden with its scroll position and folds
// kept, the start screen's composer in place; the phone keeps its drawer. Page stand-ins cover the history, the foot's
// button order and the owner's Plugins chip at the bar's end (`app-frame.stand-ins.test.tsx`).

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, type Browser, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { pluginFile } from "../../../test/support.ts";
import { setTitlebarArea, titlebarAreas, token } from "../../../test/titlebar-area.ts";
import { frames } from "../../../test/transcript-page.ts";
import { TRANSCRIPT } from "../area-grid.ts";

/** A page expression: whether `selector` matches an element that is drawn and visible. */
const shown = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** A page expression: whether nothing matches `selector`. */
const none = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) === null`;

/**
 * The window's title bar; its end (the chrome's items); the page's items (the app's: ☰ on a phone); where the session
 * works (`SessionLocation`), which is the composer's, never the bar's.
 */
const BAR = "[data-title-bar]";
const END = `${BAR} [data-title-bar-slot="end"]`;
const ITEMS = `${BAR} [data-title-bar-slot="items"]`;
const LOCATION = `${BAR} [data-sessions-location]`;

/** The sidebar, its collapse control (in the rail's foot), its list and the list's scroller; the main area beside it. */
const SIDEBAR = "[data-coding-sidebar]";
const COLLAPSE = `${SIDEBAR} [data-coding-rail-foot] [data-coding-rail-collapse]`;
const MARK = "[data-coding-rail-foot] [data-coding-pi-mark]";
const MARK_SHOWN = shown(`${MARK} svg`);

/**
 * Whether the rail's foot in `rail` keeps off the bottom safe area of `inset` px an app gives (a phone's rounded corners
 * and home indicator) with the same room below its row as above it: midway between its line and the area's edge.
 */
async function footMidway(browser: Browser, rail: string, inset: number): Promise<void> {
	await browser.evaluate(`document.documentElement.style.setProperty("--safe-area-inset-bottom", "${inset}px")`);
	const room = await browser.evaluate<{ above: number; below: number }>(`(() => {
		const foot = document.querySelector("${rail} [data-coding-rail-foot]");
		const row = foot.querySelector("[data-coding-pi-settings]").getBoundingClientRect();
		return { above: row.top - foot.getBoundingClientRect().top - foot.clientTop, below: innerHeight - ${inset} - row.bottom };
	})()`);
	assert.ok(
		room.above > 0 && Math.abs(room.above - room.below) <= 1,
		`${rail}, ${inset} px kept: ${JSON.stringify(room)}`,
	);
}
const RAIL = `${SIDEBAR} [data-coding-rail]`;
const SCROLL = `${SIDEBAR} [data-coding-rail-scroll]`;
const MAIN = "[data-coding-app] > main";
const SEARCH = "[data-command-menu-button]";
const INBOX = "[data-coding-inbox-entry]";
const NEW_MORE = "[data-coding-new-more]";

/** The header's Search row lines up with New. The footer keeps its compact icon buttons, Inbox among them. */
async function checkRailActions(browser: Browser) {
	assert.equal(await browser.evaluate(`document.querySelectorAll("${SEARCH}").length`), 1, "one search button");
	const actions = await browser.box("[data-coding-rail-actions]");
	const create = await browser.box("[data-coding-new]");
	const plus = await browser.box("[data-coding-new] svg");
	const label = await browser.box("[data-coding-new-label]");
	const color = (selector: string) =>
		browser.evaluate<string>(`getComputedStyle(document.querySelector("${selector} svg")).color`);
	for (const action of [SEARCH]) {
		const button = await browser.box(action);
		const icon = await browser.box(`${action} svg`);
		const name = await browser.box(`${action} > span:last-child`);
		assert.deepEqual([button.x, button.width, button.height], [actions.x, actions.width, create.height], action);
		assert.deepEqual([icon.x, icon.width, icon.height], [plus.x, plus.width, plus.height], action);
		assert.equal(await color(action), await color("[data-coding-new]"), action);
		assert.equal(name.x, label.x, action);
		assert.equal(icon.y + icon.height / 2, button.y + button.height / 2, action);
		assert.equal(name.y + name.height / 2, button.y + button.height / 2, action);
	}
	for (const selector of [INBOX, "[data-coding-things-switch]", "[data-coding-pi-settings]"]) {
		const button = await browser.box(selector);
		const icon = await browser.box(`${selector} svg`);
		assert.equal(button.width, button.height, "square target");
		assert.equal(icon.x + icon.width / 2, button.x + button.width / 2);
		assert.equal(icon.y + icon.height / 2, button.y + button.height / 2);
		const { density, fill } = await browser.evaluate<{ density: string; fill: number[] }>(`(() => {
			const button = document.querySelector("${selector}");
			const style = getComputedStyle(button, "::before");
			return { density: button.dataset.density, fill: [parseFloat(style.width), parseFloat(style.height)] };
		})()`);
		assert.equal(density, "compact", selector);
		assert.deepEqual(fill, [icon.width + 4, icon.height + 4], `${selector} leaves 2px around the glyph`);
	}
}

/** The bar's usual height: the row's where the titlebar area has none. */
const TOP_NAVIGATION = "--semantic-dimension-size-top-navigation";

/** A page expression: the collapse control's action name and disclosure state, not a pressed toggle. */
const CONTROL = `["aria-label", "aria-expanded", "aria-pressed"].map(name => document.querySelector(${JSON.stringify(COLLAPSE)}).getAttribute(name))`;

/** A page expression: the focused element's test hook among the collapsed rail's controls, else its tag. */
const FOCUSED =
	"(() => { const e = document.activeElement; for (const a of ['data-coding-rail-collapse', 'data-coding-pi-settings']) if (e?.hasAttribute(a)) return a; return e?.tagName ?? null; })()";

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
			assert.equal(await browser.evaluate(MARK_SHOWN), true, "the Pi mark is visible in the drawer");
			const add = "[data-coding-drawer] [data-coding-new] svg";
			await browser.wait(shown(add));
			const plus = await browser.box(add);
			const mark = await browser.box(MARK);
			assert.equal(plus.x + plus.width / 2, mark.x + mark.width / 2, "New's plus lines up with the Pi mark");
			const toggle = await browser.box("[data-coding-drawer] [data-coding-things-switch]");
			assert.ok(mark.x + mark.width < box.x + box.width / 2, "the Pi mark at the drawer's start");
			assert.ok(toggle.x > box.x + box.width / 2, "the controls at the drawer's end");
			assert.deepEqual([toggle.width, toggle.height], [32, 32], "Things target on a phone");
		} finally {
			await w.close();
		}
	});

	it("keeps New, Search, More and the footer controls in the drawer at double text size (narrow phone)", async () => {
		const w = await codingWorld({ ...PHONE, width: 280 });
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3]));
			await browser.wait(shown("[data-coding-rail-open]"));
			await browser.evaluate('document.documentElement.style.fontSize = "200%"');
			await browser.click("[data-coding-rail-open]");
			await browser.settled("[data-coding-drawer]");
			await browser.wait(shown("[data-coding-new-more]"));
			const rail = await browser.box("[data-coding-rail-scroll]");
			for (const control of [
				"[data-coding-new]",
				SEARCH,
				INBOX,
				NEW_MORE,
				"[data-coding-things-switch]",
				"[data-coding-pi-settings]",
			]) {
				const box = await browser.box(control);
				assert.ok(box.width >= 48 && box.height >= 48, `${control} keeps its touch target`);
				assert.ok(box.x >= rail.x && box.x + box.width <= rail.x + rail.width, `${control} fits without scrolling`);
			}
			await browser.click("[data-coding-new-more]");
			await browser.wait(shown("[data-coding-new-menu]"));
			assert.deepEqual(browser.errors, []);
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
			await browser.wait(`history.state?.roamSheet !== undefined`);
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
			await browser.wait(`history.state?.roamSheet === undefined`);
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
				assert.equal(await browser.evaluate(MARK_SHOWN), true, "the Pi mark is visible in the sidebar");
				const coloured = await browser.evaluate(`(() => {
					const mark = document.querySelector("${MARK}");
					const cells = [...mark.querySelectorAll("svg > [fill]")];
					return cells.length > 0 && cells.every(cell => getComputedStyle(cell).fill !== getComputedStyle(mark).color);
				})()`);
				assert.equal(coloured, true, "the Pi mark keeps its brand colours");
				await collapse(browser);
				assert.deepEqual(await browser.evaluate(CONTROL), ["Expand sidebar", "false", null]);
				assert.equal(await browser.evaluate(shown(RAIL)), false, "the collapsed rail shows no list");
				assert.equal(await browser.evaluate(MARK_SHOWN), true, "the Pi mark is visible in the compact rail");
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

	it("places Collapse after the Pi mark, Inbox before Things, and Expand below Inbox and Settings (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await openSession(w);
			const gear = await browser.evaluate<string>(
				`document.querySelector("${SIDEBAR} [data-coding-pi-settings]").getAttribute("aria-label")`,
			);
			const mark = await browser.box(MARK);
			const glyph = await browser.box(`${MARK} svg`);
			const open = await browser.box(COLLAPSE);
			assert.ok(mark.x + mark.width < open.x, "Collapse to the right of the Pi mark");
			for (const inset of [20, 0]) await footMidway(browser, SIDEBAR, inset);
			const inbox = await browser.box(`${SIDEBAR} [data-coding-rail-foot] ${INBOX}`);
			const things = await browser.box(`${SIDEBAR} [data-coding-things-switch]`);
			assert.ok(
				open.x + open.width < inbox.x && inbox.x + inbox.width <= things.x,
				"Inbox between Collapse and Things",
			);
			await collapse(browser);
			const control = await browser.box(COLLAPSE);
			const settings = await browser.box(`${SIDEBAR} [data-coding-pi-settings]`);
			const compactInbox = await browser.box(`${SIDEBAR} [data-coding-rail-foot] ${INBOX}`);
			assert.ok(compactInbox.y + compactInbox.height <= settings.y, "Inbox over ⚙");
			const top = `${SIDEBAR} [data-coding-compact-top]`;
			await browser.wait(shown(`${top} [data-coding-new]`));
			const create = await browser.box(`${top} [data-coding-new]`);
			const search = await browser.box(`${top} ${SEARCH}`);
			assert.ok(create.y + create.height <= search.y, "New over Search");
			assert.ok(search.y + search.height < compactInbox.y, "New and Search at the top");
			assert.equal(create.x, settings.x, "New in the foot's column");
			assert.equal(search.x, settings.x, "Search in the foot's column");
			await browser.screenshot(join(SHOTS, "rail-collapsed-desktop.png"));
			const compactMark = await browser.box(MARK);
			const compactGlyph = await browser.box(`${MARK} svg`);
			assert.deepEqual([compactMark.x, compactMark.y], [mark.x, mark.y], "the mark's box stays in the corner");
			assert.deepEqual([compactGlyph.x, compactGlyph.y], [glyph.x, glyph.y], "the glyph stays in place");
			assert.ok(control.y + control.height <= compactMark.y, "Expand above the Pi mark");
			assert.ok(settings.y + settings.height <= control.y, "⚙ over the expand control");
			assert.equal(
				await browser.evaluate(none(`${SIDEBAR} [data-coding-things-switch]`)),
				true,
				"no things switch in the collapsed rail: no list to fill",
			);
			assert.equal(await browser.evaluate(none(`${SIDEBAR} [data-account]`)), true, "the account is the bar's");
			// By the keyboard, from the control up to the gear and back, the gear showing its name in a tooltip.
			await browser.evaluate(`document.querySelector(${JSON.stringify(COLLAPSE)}).focus()`);
			await backTab(browser);
			assert.equal(await browser.evaluate(FOCUSED), "data-coding-pi-settings");
			await browser.wait(tip(gear));
			await tab(browser);
			assert.equal(await browser.evaluate(FOCUSED), "data-coding-rail-collapse");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("scrolls a short compact rail to its focused control without moving the main area at large text sizes", async () => {
		// At twice the text size even a full-height sidebar must scroll to show Expand below Settings.
		const w = await codingWorld({ ...DESKTOP, height: 140 });
		try {
			const { browser } = w.page;
			await w.page.open("/?app=pi.coding.app");
			await browser.wait(shown(`${SIDEBAR} [data-coding-pi-settings]`));
			await browser.evaluate('void (document.documentElement.style.fontSize = "200%")');
			const width = (await browser.box(SIDEBAR)).width;
			await collapse(browser);
			// Up to the gear above it in the compact foot, then back down to Expand.
			await backTab(browser);
			assert.equal(await browser.evaluate(FOCUSED), "data-coding-pi-settings");
			await tab(browser);
			assert.equal(await browser.evaluate(FOCUSED), "data-coding-rail-collapse");
			const scroll = await browser.evaluate<[number, number]>(`(() => {
				const sidebar = document.querySelector("${SIDEBAR}");
				return [sidebar.scrollTop, sidebar.closest("main").scrollTop];
			})()`);
			assert.equal(scroll[1], 0, "focusing the control does not scroll the page's main area");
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
		// Short enough to scroll even with the browser's sidebar starting at the top of the window.
		const w = await codingWorld({ ...DESKTOP, height: 220 });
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
			await browser.wait(shown("[data-coding-session] [data-composer]"));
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

	it("keeps the chrome's statuses at the title bar's end, expanded or collapsed (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser, server } = w.page;
			// A plugin whose web facet fails to build: the owner's chip says so from the page's start.
			await mkdir(server.userRoot, { recursive: true });
			await writeFile(await pluginFile(server.userRoot, "probe", "web.tsx"), "export const broken = ;\n");
			await server.apply(context);
			await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
			const chip = `${END} [data-plugins-chip]`;
			await browser.wait(shown(chip));
			await collapse(browser);
			await browser.wait(shown(chip));
			assert.equal(await browser.evaluate(none(`${ITEMS} [data-plugins-chip]`)), true);
			assert.equal(await browser.evaluate(none(`${SIDEBAR} [data-plugins-chip]`)), true);
			// The start screen: the same.
			await w.page.open("/?app=pi.coding.app");
			await browser.wait(shown("[data-coding-start-composer]"));
			await browser.wait(shown(chip));
			await browser.click(COLLAPSE);
			await browser.wait(shown(`${SIDEBAR} [data-coding-rail]`));
			assert.equal(await browser.evaluate(shown(chip)), true);
			assert.equal(await browser.evaluate(none("[data-coding-start] [data-plugins-chip]")), true);
			assert.deepEqual(browser.errors, []);
			// The broken facet is reported once, on the web host, by its name: the server's only report.
			assert.deepEqual(
				server.errors.map((error) =>
					error.kind === "plugin_failed" ? [error.kind, error.host, error.plugin] : [error.kind],
				),
				[["plugin_failed", "web", "probe"]],
			);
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
});

describe("the title bar and the app's items", { skip: BROWSER_SKIP }, () => {
	it("starts a root session's name at New's plus, and a project's rows under its name (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await openSession(w);
			const loose = `[data-coding-row="${w.loose}"] [data-coding-row-name]`;
			await browser.wait(shown(loose));
			await browser.wait(shown(`[data-coding-row="${w.deployFix}"] [data-coding-row-name]`));
			// A session has no lead: its name starts at its level's edge, where a place's icon (and New's "+")
			// starts. One level in is one icon and its gap: a project's session starts under the project's name, as
			// New's label does.
			const [edge, plus, name, label, child] = await browser.evaluate<number[]>(`(() => {
				const q = (s) => document.querySelector(s);
				const left = (label) => { const text = document.createRange(); text.selectNodeContents(label); return text.getBoundingClientRect().left; };
				return [left(q(${JSON.stringify(loose)})), q('[data-coding-new] svg').getBoundingClientRect().left,
					left(q(${JSON.stringify(`[data-coding-row="${w.p3}"] [data-coding-row-name]`)})), left(q('[data-coding-new-label]')),
					left(q(${JSON.stringify(`[data-coding-row="${w.deployFix}"] [data-coding-row-name]`)}))];
			})()`);
			assert.ok(Math.abs(edge - plus) < 0.5, `a root session's name at ${edge}, New's "+" at ${plus}`);
			assert.ok(Math.abs(label - name) < 0.5, `New's label at ${label}, the project's name at ${name}`);
			assert.ok(Math.abs(child - name) < 0.5, `the project's session at ${child}, its name at ${name}`);
			// The Archive empty: its note where an archived row's name would start, under "Archive".
			await browser.click("[data-coding-archive-fold]");
			await browser.wait(shown("[data-coding-archive-note]"));
			const [note, archive] = await browser.evaluate<number[]>(`(() => {
				const left = (label) => { const text = document.createRange(); text.selectNodeContents(label); return text.getBoundingClientRect().left; };
				return [left(document.querySelector("[data-coding-archive-note]")), left(document.querySelector("[data-coding-archive-name]"))];
			})()`);
			assert.ok(Math.abs(note - archive) < 0.5, `the note at ${note}, "Archive" at ${archive}`);
			assert.equal(
				await browser.evaluate(
					`document.querySelector(${JSON.stringify(`[data-coding-item="${w.loose}"]`)}).querySelector("button[data-coding-fold]")`,
				),
				null,
				"a session has no fold",
			);
		} finally {
			await w.close();
		}
	});

	for (const colorScheme of ["light", "dark"] as const) {
		it(`shares the browser row with the sidebar and tabs, with no app item in the bar (desktop, ${colorScheme})`, async () => {
			const w = await codingWorld(DESKTOP, colorScheme);
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
				await browser.wait(shown("[data-coding-session] [data-composer]"));
				await browser.wait(shown(`${END} [data-account]`));
				assert.deepEqual(
					await browser.evaluate(
						`[...document.querySelectorAll(${JSON.stringify(`${ITEMS} :is(button, a)`)})].filter((e) => e.checkVisibility()).map((e) => e.outerHTML.slice(0, 60))`,
					),
					[],
					"no item of the app in the bar",
				);
				// Connected: the bar says nothing of the connection.
				await browser.wait(none(`${BAR} [data-connection]`));
				// Views are added from the area's "+", after its tabs, not from the bar.
				await browser.wait(shown("[data-coding-area] [data-pane-tabs] [data-coding-add]"));
				assert.equal(await browser.evaluate(none(`${BAR} [data-coding-add]`)), true, "no + in the bar");
				const bar = await browser.box(BAR);
				assert.equal(bar.height, 40, "the compact browser row");
				for (const under of [SIDEBAR, MAIN, "[data-coding-splitter]"])
					assert.equal((await browser.box(under)).y, bar.y, under);
				const room = await browser.box(`${SIDEBAR} [data-coding-title-row]`);
				assert.equal(room.height, 0, "the row is free above the sidebar");
				assert.equal(
					(await browser.box("[data-coding-area] [data-pane-group]")).y,
					bar.y + bar.height,
					"the composition below the row",
				);
				const chat = `[data-pane-tab="${TRANSCRIPT}"] [role=tab]`;
				await browser.wait(shown(chat));
				await browser.wait(shown("[data-coding-new]"));
				await checkRailActions(browser);
				const create = await browser.box("[data-coding-new]");
				assert.equal(await browser.evaluate(shown(NEW_MORE)), false, "New's ⋯ is hidden at rest");
				await browser.screenshot(join(SHOTS, `rail-desktop-${colorScheme}.png`));
				await browser.call("Input.dispatchMouseEvent", {
					type: "mouseMoved",
					x: create.x + create.width / 2,
					y: create.y + create.height / 2,
				});
				await browser.wait(shown(NEW_MORE));
				assert.deepEqual(await browser.box("[data-coding-new]"), create, "revealing ⋯ keeps New in place");
				// Search's row responds across its full width.
				const background = (selector: string) =>
					browser.evaluate<string>(`getComputedStyle(document.querySelector("${selector}")).backgroundColor`);
				const idle = await background(SEARCH);
				const row = await browser.box(SEARCH);
				await browser.call("Input.dispatchMouseEvent", {
					type: "mouseMoved",
					x: row.x + row.width - 2,
					y: row.y + row.height / 2,
				});
				await browser.wait(shown(`${SEARCH}:hover`));
				assert.notEqual(await background(SEARCH), idle);
				await browser.screenshot(join(SHOTS, `rail-hover-search-${colorScheme}.png`));
				assert.equal(await browser.evaluate(shown(NEW_MORE)), false, "⋯ hides when the pointer leaves New");
				await browser.evaluate('document.querySelector("[data-coding-new]").focus()');
				await tab(browser);
				await browser.wait(shown(`${NEW_MORE}:focus-visible`));
				const session = `[data-coding-item="${w.loose}"]`;
				const time = `${session} [data-coding-session-time]`;
				await browser.wait(shown(time));
				const timeColor = () =>
					browser.evaluate<string>(`getComputedStyle(document.querySelector(${JSON.stringify(time)})).color`);
				const restingColor = await timeColor();
				for (const [more, menu] of [
					[NEW_MORE, "[data-coding-new-menu]"],
					[`${session} [data-coding-more]`, "[data-coding-menu]"],
				] as const) {
					await browser.click(more);
					await browser.wait(shown(menu));
					await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
					assert.equal(await browser.evaluate(shown(more)), true, "⋯ stays visible with the menu open");
					for (const type of ["mousePressed", "mouseReleased"])
						await browser.call("Input.dispatchMouseEvent", { type, x: 1, y: 1, button: "left", clickCount: 1 });
					// The popup decides where focus goes after its exit animation.
					await browser.wait(none(menu));
					await frames(browser);
					assert.equal(await browser.evaluate(shown(more)), false, `outside click hides ${more}`);
					assert.equal(await browser.evaluate(none(`${more}:focus`)), true, "the hidden button has no focus");
				}
				assert.equal(await browser.evaluate(shown(time)), true);
				assert.equal(await timeColor(), restingColor, "the time returns to its resting colour");
				// Where the session works is the composer footer's, not the bar's.
				await browser.wait(shown("[data-composer-footer] [data-sessions-location]"));
				assert.equal(await browser.evaluate(none(LOCATION)), true, "no location in the bar");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	for (const colorScheme of ["light", "dark"] as const) {
		it(`opens the drawer from ☰ with Search below New and Inbox in its foot (phone, ${colorScheme})`, async () => {
			const w = await codingWorld(PHONE, colorScheme);
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
				await browser.wait(shown(`${ITEMS} [data-coding-rail-open]`));
				assert.deepEqual(
					await browser.evaluate(
						`[...document.querySelectorAll(${JSON.stringify(`${ITEMS} :is(button, a):not([hidden])`)})].filter((e) => e.checkVisibility()).map((e) => e.hasAttribute("data-coding-rail-open") ? "☰" : e.outerHTML.slice(0, 60))`,
					),
					["☰"],
					"☰ the bar's one item of the app",
				);
				// Every button of the bar a touch target, as the chrome's own (phone-bar.test.ts).
				assert.deepEqual(
					await browser.evaluate(
						`[...document.querySelectorAll(${JSON.stringify(`${BAR} button:not([hidden])`)})].filter((b) => b.checkVisibility()).filter((b) => { const r = b.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).map((b) => b.getAttribute("aria-label") + ": " + Math.round(b.getBoundingClientRect().width) + "x" + Math.round(b.getBoundingClientRect().height))`,
					),
					[],
					"touch targets in the phone's bar",
				);
				// Where the session works is the composer footer's, not the bar's.
				await browser.wait(shown("[data-composer-footer] [data-sessions-location]"));
				assert.equal(await browser.evaluate(none(LOCATION)), true, "no location in the bar");
				assert.equal(await browser.evaluate(none("[data-coding-sidebar]")), true);
				await browser.click("[data-coding-rail-open]");
				// The drawer slides in: a tap aimed while it moves lands elsewhere.
				await browser.settled("[data-coding-drawer]");
				const foot = "[data-coding-drawer] [data-coding-rail-foot]";
				await browser.wait(shown(NEW_MORE));
				await checkRailActions(browser);
				const settings = await browser.box(`${foot} [data-coding-pi-settings]`);
				const things = await browser.box(`${foot} [data-coding-things-switch]`);
				const inbox = await browser.box(`${foot} ${INBOX}`);
				assert.equal(things.x - (inbox.x + inbox.width), 8, "Inbox left of the things switch");
				const actions = await browser.box("[data-coding-rail-actions]");
				assert.equal(actions.y, (await browser.box("[data-coding-rail-scroll]")).y);
				assert.equal((await browser.box("[data-coding-new]")).y, actions.y);
				assert.equal(settings.x - (things.x + things.width), 8);
				await browser.screenshot(join(SHOTS, `rail-phone-${colorScheme}.png`));
				assert.equal(
					await browser.evaluate(none("[data-coding-drawer] :is([data-connection], [data-account])")),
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
				await browser.wait(shown("[data-coding-session] [data-composer]"));
				// Its first control: ☰ on a phone, the chrome's end items on a desktop (no item of the app).
				const first = viewport.phone ? `${ITEMS} [data-coding-rail-open]` : END;
				await browser.wait(shown(first));
				for (const area of titlebarAreas(viewport.width)) {
					const where = JSON.stringify(area);
					await setTitlebarArea(browser, area);
					const bar = await browser.box(BAR);
					assert.ok((await browser.box(first)).x >= area.x, `its first control after the window's: ${where}`);
					const end = await browser.box(END);
					assert.ok(end.x + end.width <= area.x + area.width, `its last control before the window's: ${where}`);
					if (viewport.phone) {
						assert.equal(
							(await browser.box("[data-coding-app]")).y,
							bar.y + bar.height,
							`the app below: ${where}`,
						);
						continue;
					}
					// A desktop shares the row: the bar across the area's span at its top, the area's height where it has
					// one, else the bar's own; the app under it from its top.
					const height = area.height > 0 ? area.height : Math.max(await token(browser, TOP_NAVIGATION), 44);
					assert.deepEqual(
						[bar.x, bar.y, bar.width, bar.height],
						[area.x, area.y, area.width, height],
						`the row: ${where}`,
					);
					assert.equal((await browser.box("[data-coding-app]")).y, bar.y, `the app under it: ${where}`);
					assert.equal(
						(await browser.box(`${SIDEBAR} [data-coding-title-row]`)).height,
						bar.height,
						`the shell reserves the row over the sidebar: ${where}`,
					);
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
			const actions = "[data-coding-drawer] [data-coding-rail-actions]";
			await browser.wait(shown(actions));
			assert.equal((await browser.box("[data-coding-drawer]")).y, 0, "the drawer at the window's top");
			assert.ok(
				(await browser.box(actions)).y >= area.y + area.height,
				"the drawer's head below the window's controls",
			);
			await browser.settled("[data-coding-drawer]");
			for (const inset of [0, 34]) await footMidway(browser, "[data-coding-drawer]", inset);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
