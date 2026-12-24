// A side entry's plugin goes while the session's area is open: Chat gets the space, the tab can be collected,
// and the entry comes back in its group even across a resize. Each case applies changes on a server of its own.
// roam-test: service worker (a plugin removed while its pane is open)

import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import {
	address,
	GONE,
	GONE_PLUGIN,
	gone,
	goneWorld,
	groups,
	noErrors,
	SHARES_TEXT,
	settledArea,
	sidePane,
} from "../../../test/coding-area.ts";
import { addView, at } from "../../../test/page-tools.ts";

describe("a session's area on a desktop", { skip: BROWSER_SKIP }, () => {
	it("keeps an entry whose plugin went stored, not shown, and shows it again when it comes back", async () => {
		const { w, deployFix, file } = await goneWorld(DESKTOP);
		try {
			const { page } = w;
			await at(page, address(deployFix, ["~side", GONE]));
			await page.browser.wait(`document.querySelector("[data-side-entry='gone']") !== null`);
			await rm(file);
			await page.server.apply(context);
			// Its plugin gone, the address falls back to the transcript in place, and its pane goes.
			await at(page, address(deployFix));
			await gone(page, `[data-coding-area] [data-pane-tab='${sidePane(GONE)}']`);
			assert.equal(await groups(page), 1);
			await writeFile(file, GONE_PLUGIN);
			await page.server.apply(context);
			await page.browser.wait(
				`document.querySelector("[data-coding-area] [data-pane-tab='${sidePane(GONE)}']") !== null`,
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// A hidden group kept its rectangle (the shown cells' grow factors summed under 1), so
	// Chat took 585 of 976 px with the rest blank.
	it("gives an entry's room to the views shown once its plugin went", async () => {
		const { w, deployFix, file } = await goneWorld(DESKTOP);
		try {
			const { page } = w;
			await at(page, address(deployFix, ["~side", GONE]));
			await page.browser.wait(`document.querySelector("[data-side-entry='gone']") !== null`);
			await rm(file);
			await page.server.apply(context);
			await at(page, address(deployFix));
			await gone(page, `[data-coding-area] [data-pane-tab='${sidePane(GONE)}']`);
			await settledArea(page);
			const layout = await page.browser.box("[data-coding-area] [data-pane-layout]");
			const chat = await page.browser.box("[data-coding-area] [data-pane-group]");
			assert.ok(Math.abs(layout.width - chat.width) < 1, `Chat fills the area: ${chat.width} of ${layout.width}`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Hot swap: the release's swallowed click was heard on the window, so a tab released away from itself stayed, with
	// the layout's code, until the next press anywhere.
	it("keeps nothing of a tab dragged and released away from itself once the tab is gone", async () => {
		const { w, deployFix, file } = await goneWorld(DESKTOP);
		try {
			const { page } = w;
			await at(page, address(deployFix, ["~side", GONE]));
			await settledArea(page);
			const tab = `[data-pane-tab="${sidePane(GONE)}"] [role="tab"]`;
			const box = await page.browser.box(tab);
			const body = await page.browser.box(`[data-pane-body][data-pane="${sidePane(GONE)}"]`);
			const mouse = (type: string, x: number, y: number) =>
				page.browser.call("Input.dispatchMouseEvent", {
					type,
					button: "left",
					buttons: type === "mouseReleased" ? 0 : 1,
					clickCount: 1,
					x,
					y,
				});
			await mouse("mousePressed", box.x + box.width / 2, box.y + box.height / 2);
			await mouse("mouseMoved", box.x + box.width / 2 - 170, box.y + box.height / 2);
			await page.browser.wait(`document.querySelector("[data-pane-ghost]") !== null`);
			// Released in the middle of its own group's body: away from the tab, and no move.
			await mouse("mouseMoved", body.x + body.width / 2, body.y + body.height / 2);
			await mouse("mouseReleased", body.x + body.width / 2, body.y + body.height / 2);
			await page.browser.wait(`document.querySelector("[data-pane-ghost]") === null`);
			await page.browser.evaluate(
				`void (window.releasedTab = new WeakRef(document.querySelector(${JSON.stringify(tab)})))`,
			);
			// The tab goes with its plugin, with no press in between.
			await rm(file);
			await page.server.apply(context);
			await gone(page, `[data-coding-area] [data-pane-tab='${sidePane(GONE)}']`);
			for (let round = 0; round < 3; round++) {
				await page.browser.call("HeapProfiler.collectGarbage");
				await page.browser.evaluate("new Promise((done) => setTimeout(done, 0))");
			}
			assert.equal(
				await page.browser.evaluate("window.releasedTab.deref() === undefined"),
				true,
				"the tab collected",
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// The area handed the grid a tree without the views of entries the registry lacked, and
	// stored the tree a resize handed back, so the entry's view was gone when its plugin came back.
	it("keeps an entry whose plugin went in its group across a resize of the views shown", async () => {
		const { w, deployFix, file } = await goneWorld(DESKTOP);
		try {
			const { page } = w;
			const files = "pi.files.pane";
			await at(page, address(deployFix, ["~side", GONE]));
			// From Chat's "+": beside it, a tab of the entry's group right of it.
			await addView(page, files);
			await at(page, address(deployFix, ["~side", files]));
			await rm(file);
			await page.server.apply(context);
			await gone(page, `[data-coding-area] [data-pane-tab='${sidePane(GONE)}']`);
			await settledArea(page);
			const shares = await page.browser.evaluate<string>(SHARES_TEXT);
			await page.browser.evaluate(`document.querySelector("[data-coding-area] [data-pane-divider]").focus()`);
			for (const type of ["keyDown", "keyUp"])
				await page.browser.call("Input.dispatchKeyEvent", {
					type,
					key: "ArrowLeft",
					code: "ArrowLeft",
					windowsVirtualKeyCode: 37,
				});
			await page.browser.wait(`${SHARES_TEXT} !== ${JSON.stringify(shares)}`);
			await writeFile(file, GONE_PLUGIN);
			await page.server.apply(context);
			await page.browser.wait(
				`document.querySelector("[data-coding-area] [data-pane-tab='${sidePane(GONE)}']") !== null`,
			);
			assert.equal(
				await page.browser.evaluate(
					`document.querySelector("[data-coding-area] [data-pane-tab='${sidePane(GONE)}']").closest("[data-pane-group]") === document.querySelector("[data-coding-area] [data-pane-tab='${sidePane(files)}']").closest("[data-pane-group]")`,
				),
				true,
				"the entry back in its group, beside Files",
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
