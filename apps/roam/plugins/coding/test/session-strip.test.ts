// A session's area on a phone (`session-strip.tsx`; target §20 "The session frame"), from documents made in Deploy fix and
// the cards of `test/plugins/coding-side`, in a browser: tabs scroll between pinned Chat and the
// "+" button. Chat and the start composer use the column's inset alone; another view (a document) fills the area
// to its edges, the strip right above it.
// At 320 px a clipped tab never leaves a stray close button next to Chat. The shown tab and a new
// unseen one scroll into view, and the transcript hides while a view shows. A double tap never closes a newly selected
// tab, and a frame sharing the screen with a second frame can still close its tab. A plugin's drawer of the views at
// the screen's end (`test/plugins/coding-tabs-replaced`, `useDrawerSwipe`) opens by a swipe toward the start across the
// session's area, through its sheet, so Back closes it; the rail's swipe the other way still opens the rail. Steps and
// history in a component page:
// `session-strip.component.test.tsx` (ERNDL-1768). Shots at 400 px, with 1, 3 and 8 open views. Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import {
	address,
	areaWorld,
	gone,
	makeDocument,
	noErrors,
	thingPane,
	visible,
	writeCall,
} from "../../../test/coding-area.ts";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { at, gatedFrames, pathTo, press, recordFrames, releaseFrames } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";

/** Wait for the sheet itself to finish sliding in: its items can be hit before they reach their final positions. */
async function recall(w: CodingWorld, thing: ThingId, frame = ""): Promise<void> {
	await press(w, `${frame} [data-coding-add]`);
	const { browser } = w.page;
	const item = `[data-coding-add-thing='${thing}']`;
	await browser.settled(`[role=dialog]:has(${item})`);
	await press(w, item);
}

/** The transcript's pane id. */
const CHAT = "transcript";

describe("a session's area on a phone", { skip: BROWSER_SKIP }, () => {
	it("leaves Chat and the start composer to the transcript column, another view filling the area to its edges", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			const checkSides = async (selector: string, inset: number) => {
				await browser.wait(
					`document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect().width > 0`,
				);
				const { x, width } = await browser.box(selector);
				assert.deepEqual([x, PHONE.width - x - width], [inset, inset], selector);
			};
			await w.page.open("/?app=pi.coding.app");
			await checkSides("[data-coding-start] [data-composer-field]", 12);
			const doc = await makeDocument(w, "Release notes");
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await checkSides("[data-coding-strip]", 0);
			const column = "[data-transcript-scroller] [data-selectable]";
			await checkSides(column, 0);
			assert.equal(
				await browser.evaluate(`getComputedStyle(document.querySelector("${column}")).paddingInline`),
				"12px",
			);
			await checkSides("[data-coding-session] [data-composer-field]", 12);
			assert.equal(
				await browser.evaluate(`getComputedStyle(document.querySelector("[data-coding-session]")).paddingBlockEnd`),
				"0px",
				"Chat's dock alone keeps the room below the composer",
			);
			await recall(w, doc);
			await checkSides(`[data-coding-view='${thingPane(doc)}']`, 0);
			const strip = await browser.box("[data-coding-strip]");
			const view = await browser.box(`[data-coding-view='${thingPane(doc)}']`);
			assert.equal(view.y, strip.y + strip.height, "the view right under the strip");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("gives × room only to the shown tab, and a second tap still lands on the tab just selected", async () => {
		const { w, deployFix } = await areaWorld(PHONE);
		try {
			const { page } = w;
			const { browser } = page;
			const first = await makeDocument(w, "Release notes");
			const more = await makeDocument(w, "More");
			await page.open(address(deployFix, ["~thing", first]));
			await recall(w, more);
			await at(page, address(deployFix, ["~thing", more]));
			await browser.click(`[data-coding-chip='${thingPane(first)}'] [role=tab]`);
			await at(page, address(deployFix, ["~thing", first]));
			const tab = `[data-coding-chip='${thingPane(more)}']`;
			await browser.settled(tab);
			const box = await browser.box(tab);
			const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
			for (let tap = 0; tap < 2; tap++) {
				await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
				await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
				if (tap === 0) await at(page, address(deployFix, ["~thing", more]));
			}
			// The tab before it lost its ×, so More moved by that much and grew by its own: the first tap's point is
			// still on it.
			const after = await browser.box(tab);
			assert.ok(after.width > box.width, "the shown tab has room for its ×");
			assert.ok(point.x > after.x && point.x < after.x + after.width, "the second tap landed on the same tab");
			assert.equal(await visible(page, `${tab} [data-coding-chip-close]`), true, "More is still selected");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("keeps × and + reachable in a frame sharing the phone with another frame", async () => {
		const w = await codingWorld(PHONE, "light", "owner", ["test/plugins/coding-frame-probe"]);
		try {
			await w.store((store, ctx) =>
				store.makeWorkspace(
					{ kind: SessionWorkspace.name, workspace: w.p3, name: "Second", input: {}, by: BY },
					ctx,
				),
			);
			const first = await makeDocument(w, "Release notes");
			await makeDocument(w, "More");
			await w.page.open(pathTo([w.pi, w.p3], "?app=roam-coding-frame-probe.app"));
			const frame = `[data-coding-session='${w.deployFix}']`;
			await recall(w, first, frame);
			const { browser } = w.page;
			const close = `${frame} [data-coding-chip-close]`;
			await browser.settled(close);
			assert.equal(await visible(w.page, `${frame} [data-coding-add]`), true);
			await browser.click(close);
			await browser.wait(`document.querySelector("${frame} [data-coding-chip='${CHAT}'][data-active]") !== null`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("keeps many views readable between Chat and +, scrolling the shown and unseen tabs into view", async () => {
		const { w, deployFix } = await areaWorld(PHONE);
		try {
			const { page } = w;
			const things: ThingId[] = [];
			const names = [
				"Release checklist",
				"Plan",
				"Deploy notes",
				"Staging logs",
				"Ideas",
				"Migration steps",
				"Rollback plan",
				"I",
				"Metrics",
			];
			for (const name of names) things.push(await makeDocument(w, name));
			// Stay in this session. Reloading after each selection races the previous page's save of its open tabs.
			const select = (thing: ThingId) =>
				page.browser.evaluate(
					`history.pushState({ roamEntry: crypto.randomUUID() }, "", ${JSON.stringify(address(deployFix, ["~thing", thing]))})`,
				);
			for (const [at, thing] of things.slice(0, 8).entries()) {
				await select(thing);
				await page.browser.wait(
					`document.querySelector("[data-coding-chip='${thingPane(thing)}'][data-active]") !== null`,
				);
				await page.browser.settled("[data-coding-strip]");
				if (at === 0 || at === 2 || at === 7)
					await page.browser.screenshot(join(SHOTS, `session-strip-400-${at + 1}-open.png`));
			}
			// These labels all fit under the long-title cap. Neither stretch short labels nor squeeze tabs to fit.
			const widths = await page.browser.evaluate<{ tab: number; expected: number }[]>(`(() => {
				const close = document.querySelector("[data-coding-chip-close]").getBoundingClientRect().width;
				return [...document.querySelectorAll("[data-coding-strip-views] [data-coding-chip]")].map(chip => {
					const button = chip.querySelector("[role=tab]");
					const label = document.createRange();
					label.selectNodeContents(button);
					const start = parseFloat(getComputedStyle(button).paddingInlineStart);
					// Only the shown tab has ×; the others end at their title's padding.
					const end = chip.querySelector("[data-coding-chip-close]") ? close : parseFloat(getComputedStyle(button).paddingInlineEnd);
					return { tab: chip.getBoundingClientRect().width, expected: start + label.getBoundingClientRect().width + end };
				});
			})()`);
			assert.equal(widths.length, 8);
			for (const { tab, expected } of widths)
				assert.ok(Math.abs(tab - expected) < 1, `tabs fit their labels: ${tab} px, expected ${expected}`);
			assert.equal(await page.browser.evaluate(inView(thingPane(things[7]!))), true, "the shown tab is in view");
			assert.equal(await page.browser.evaluate(inView(CHAT)), true, "Chat pinned");
			assert.equal(await visible(page, "[data-coding-strip] [data-coding-add]"), true, "the + pinned");
			assert.equal(await visible(page, "[data-coding-area] [data-composer]"), false, "the transcript hidden");
			// A narrower viewport still fits the whole tab and its close button alongside the pinned controls.
			await page.browser.size({ ...PHONE, width: 320 });
			await page.browser.wait(inView(thingPane(things[7]!)));
			for (const selector of [
				"[data-coding-chip='transcript'] [role=tab]",
				"[data-coding-chip][data-active] [role=tab]",
			]) {
				const { width, height } = await page.browser.box(selector);
				assert.equal(height, 36, selector);
				assert.ok(width > 0, `${selector} has room beside the controls`);
			}
			for (const selector of ["[data-coding-chip-close]", "[data-coding-add]", "[data-pane-group-menu]"]) {
				const { width, height } = await page.browser.box(selector);
				assert.deepEqual([width, height], [32, 32], selector);
			}
			// The drawer includes Chat and every open view, even the first one scrolled off the strip.
			await press(w, "[data-coding-strip] [data-pane-group-menu]");
			await page.browser.settled("[role=dialog]:has([data-pane-pick])");
			assert.deepEqual(
				await page.browser.evaluate(
					`[...document.querySelectorAll("[data-pane-pick]")].map(el => el.dataset.panePick)`,
				),
				[CHAT, ...things.slice(0, 8).map(thingPane)],
			);
			assert.equal(
				await page.browser.evaluate(`document.querySelector("[data-pane-pick][aria-current]")?.dataset.panePick`),
				thingPane(things[7]!),
			);
			await press(w, `[data-pane-pick='${thingPane(things[0]!)}']`);
			await gone(page, "[data-pane-menu]");
			await page.browser.wait(
				`document.querySelector("[data-coding-chip='${thingPane(things[0]!)}'][data-active]") !== null`,
			);
			await page.browser.wait(inView(thingPane(things[0]!)));
			// Scroll the title away but leave the space for its × in view. It must not be a close target.
			await page.browser.evaluate(`(() => {
				const row = document.querySelector("[data-coding-strip-views]");
				const tab = row.querySelector("[data-active]");
				row.scrollLeft = tab.getBoundingClientRect().width - 40;
			})()`);
			await page.browser.wait(
				`!document.querySelector("[data-coding-chip-close]")?.checkVisibility({ visibilityProperty: true })`,
			);
			await page.browser.size(PHONE);
			// The agent opens a ninth unseen from Chat: its tab scrolls into view with its dot.
			await writeCall(w, "thing_open", things[8]!);
			await page.browser.click(`[data-coding-chip='${CHAT}'] button[role='tab']`);
			await at(page, address(deployFix));
			// Chat shows: the stylesheet shows the transcript again.
			await page.browser.wait(
				`document.querySelector("[data-coding-area] [data-composer]")?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
			);
			await page.browser.click(`[data-thing-show='${things[8]}']`);
			await page.browser.wait(`document.querySelector("[data-coding-unseen='${thingPane(things[8]!)}']") !== null`);
			await page.browser.wait(inView(thingPane(things[8]!)));
			await page.browser.settled("[data-coding-strip]");
			await page.browser.screenshot(join(SHOTS, "session-strip-400-9-unseen.png"));
			// A finger on the tabs moves only the row, not the pinned buttons or the selected view.
			const row = await page.browser.box("[data-coding-strip-views]");
			const y = row.y + row.height / 2;
			await page.browser.swipe(row.x + 24, y, row.x + row.width - 24, y);
			await page.browser.wait(`!(${inView(thingPane(things[8]!))})`);
			assert.deepEqual(await page.browser.box("[data-coding-strip-views]"), row, "pinned controls stayed put");
			assert.equal(await page.browser.evaluate(inView(CHAT)), true);
			await at(page, address(deployFix));
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

describe("a plugin's drawer of a session's views on a phone", { skip: BROWSER_SKIP }, () => {
	it("opens by a swipe toward the start across the area, Back closing it; the other way opens the rail", async () => {
		const w = await codingWorld(PHONE, "light", "owner", ["test/plugins/coding-tabs-replaced"]);
		try {
			const { browser } = w.page;
			await recordFrames(w.page);
			await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `window.gate.match = ${JSON.stringify(AgentConversation.name)}`,
			});
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await gatedFrames(w.page);
			await browser.wait(`document.querySelector("[data-test-tabs]") !== null`);
			const area = await browser.box("[data-coding-area]");
			const y = area.y + area.height / 3;
			await browser.swipe(area.x + area.width - 80, y, area.x + 40, y);
			await browser.wait(`document.querySelector("[data-test-tabs-drawer='open']") !== null`);
			await browser.wait(`document.querySelector("[data-coding-drawer]") === null`);
			await browser.back();
			await browser.wait(`document.querySelector("[data-test-tabs-drawer='closed']") !== null`);
			// The drawer's backdrop takes touches until it has faded out: swipe once the area is under the finger again.
			await browser.wait(`document.elementFromPoint(${area.x + 80}, ${y})?.closest("[data-coding-area]") != null`);
			// The conversation arrives under the finger. The remaining moves and release still go to the
			// loading row the transcript replaced: they no longer reach the window.
			await browser.evaluate(
				`window.addEventListener("touchstart", e => window.touched = e.target, { once: true })`,
			);
			const touch = (type: string, step: number) =>
				browser.call("Input.dispatchTouchEvent", {
					type,
					touchPoints: [{ x: area.x + 80 + ((area.width - 120) * step) / 10, y }],
				});
			await touch("touchStart", 0);
			await touch("touchMove", 1);
			await releaseFrames(w.page);
			await browser.wait(`document.querySelector("[data-transcript-scroller]") !== null`);
			assert.equal(await browser.evaluate("window.touched?.isConnected"), false, "the touch target was replaced");
			for (let step = 2; step <= 10; step++) await touch("touchMove", step);
			await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
			await browser.wait(
				`document.querySelector("[data-coding-drawer]") !== null && history.state?.roamSheet !== undefined`,
			);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-test-tabs-drawer]")?.dataset.testTabsDrawer`),
				"closed",
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

/** Whether the whole tab fits inside the scroller (Chat: inside the strip). */
function inView(pane: string): string {
	return `(() => {
		const chip = document.querySelector("[data-coding-chip='${pane}']")?.getBoundingClientRect();
		const row = document.querySelector("${pane === CHAT ? "[data-coding-strip]" : "[data-coding-strip-views]"}").getBoundingClientRect();
		return chip !== undefined && chip.left >= row.left - 1 && chip.right <= row.right + 1;
	})()`;
}
