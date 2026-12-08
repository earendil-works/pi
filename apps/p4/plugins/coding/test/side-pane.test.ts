// A session's side pane in the coding app on a desktop (`side-moves.ts`, `side-pane.tsx`, `side-divider.tsx`; target
// §20 "The session frame", §21 "Back, reload, links"), from the side entries of `test/plugins/coding-side`, with the
// exact history moves of each step: a header toggle opens the pane on its tab (a push), an entry's `go` pushes and its
// `replace` replaces, closing replaces, Back steps back through the pane's pieces; a closed pane mounts no entry; two
// entries give tabs in plugin order, each panel named by its tab, a switch pushes and lands where that tab was; a
// reload and a pasted link land on the tab and its piece; the width steps with the arrow keys and is kept on the
// device, a drag follows one pointer and stores once, and a width the storage refuses holds across sessions. A part
// the registry doesn't have, `~side` on a project or with no Coding on the path and a malformed entry piece fall back
// in place; an entry whose plugin goes closes its tab (the first remaining one takes its place at its kept piece), and
// the last one going closes the pane (at both widths). Opening, switching and resizing render no transcript row again.
// A tool card opens the pane through `useSessionSide` at both widths, and in the session's own view it has no pane to
// open. The phone's sheet: `side-sheet.test.ts`. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { at, historyMoves, recordHistory } from "../../things/test/test-app-page.ts";
import { beforeLoad, COUNT_RENDERS } from "../../transcript/test/page-tools.ts";
import {
	ANSWER,
	address,
	countWrites,
	GONE,
	GONE_PLUGIN,
	gone,
	goneWorld,
	moved,
	NOTES,
	nameOf,
	noErrors,
	OTHER,
	press,
	SIDE,
	settledPane,
	sideWorld,
	tiedPanel,
	touch,
	visible,
	WIDTH,
} from "./side-world.ts";
import { codingWorld } from "./world.ts";

describe("the side pane on a desktop", { skip: BROWSER_SKIP }, () => {
	it("opens from its toggle, steps through its entry's pieces, closes in place, and Back returns", async () => {
		const { w, deployFix } = await sideWorld(DESKTOP);
		try {
			const { page } = w;
			let seen = (await historyMoves(page)).length;
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await at(page, address(deployFix, ["~side", NOTES]));
			await page.browser.wait(
				`document.querySelector("[data-side-entry='notes'][data-side-page='start']") !== null`,
			);
			assert.equal(await visible(page, "[data-coding-side]"), true);
			assert.equal(
				await page.browser.evaluate(
					`document.querySelector("[data-coding-side-toggle='${NOTES}']").getAttribute("aria-pressed")`,
				),
				"true",
			);
			assert.equal(
				await page.browser.evaluate(
					`document.querySelector("[data-side-entry='notes']").dataset.sideSession === "${w.deployFix}"`,
				),
				true,
			);
			seen = await moved(page, seen, ["pushState"], "the toggle opens the pane");
			await settledPane(page);
			await page.browser.click("[data-side-go]");
			await at(page, address(deployFix, ["~side", NOTES, "start-next"]));
			seen = await moved(page, seen, ["pushState"], "an entry's go");
			await settledPane(page);
			await page.browser.click("[data-side-replace]");
			await at(page, address(deployFix, ["~side", NOTES, "start-next-again"]));
			seen = await moved(page, seen, ["replaceState"], "an entry's replace");
			await settledPane(page);
			await page.browser.click("[data-coding-side-close]");
			await at(page, address(deployFix));
			await gone(page, "[data-coding-side]");
			seen = await moved(page, seen, ["replaceState"], "closing the pane");
			// The go's entry became the replace's, then the close's: Back reaches the pane's opening.
			await page.browser.back();
			await at(page, address(deployFix, ["~side", NOTES]));
			await page.browser.wait(`document.querySelector("[data-side-page='start']") !== null`);
			// The toggle of the shown tab closes the pane, in place.
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await at(page, address(deployFix));
			seen = await moved(page, seen, ["replaceState"], "the shown tab's toggle closes");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("mounts no entry while the pane is closed", async () => {
		const { w } = await sideWorld(DESKTOP);
		try {
			const { page } = w;
			await page.browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-side-entry]") === null`), true);
			assert.equal(await page.browser.evaluate("window.sideEntryMounts ?? 0"), 0, "a closed pane mounts nothing");
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await page.browser.wait(`document.querySelector("[data-side-entry='notes']") !== null`);
			assert.equal(await page.browser.evaluate("window.sideEntryMounts"), 1, "the shown entry alone");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("gives two entries as tabs in plugin order, each panel named by its tab; a switch pushes and lands where that tab was", async () => {
		const { w, deployFix } = await sideWorld(DESKTOP, ["~side", NOTES], { scheme: "dark" });
		try {
			const { page } = w;
			await page.browser.wait(`document.querySelector("[data-side-entry='notes']") !== null`);
			assert.deepEqual(
				await page.browser.evaluate(
					`[...document.querySelectorAll("[data-coding-side-tab]")].map((tab) => tab.dataset.codingSideTab)`,
				),
				[NOTES, OTHER],
			);
			assert.equal(await page.browser.evaluate(nameOf("[data-coding-side]")), "Notes", "the pane's name");
			assert.equal(await page.browser.evaluate(tiedPanel(NOTES)), true, "the panel is the Notes tab's");
			await settledPane(page);
			await page.browser.click("[data-side-go]");
			await at(page, address(deployFix, ["~side", NOTES, "start-next"]));
			let seen = (await historyMoves(page)).length;
			await settledPane(page);
			await page.browser.click(`[data-coding-side-tab='${OTHER}']`);
			await at(page, address(deployFix, ["~side", OTHER]));
			await page.browser.wait(`document.querySelector("[data-side-entry='other']") !== null`);
			seen = await moved(page, seen, ["pushState"], "a tab switch");
			assert.equal(await page.browser.evaluate(tiedPanel(OTHER)), true, "the panel is the Other tab's");
			await settledPane(page);
			await page.browser.click(`[data-coding-side-tab='${NOTES}']`);
			await at(page, address(deployFix, ["~side", NOTES, "start-next"]));
			await page.browser.wait(`document.querySelector("[data-side-page='start-next']") !== null`);
			seen = await moved(page, seen, ["pushState"], "back to the tab where it was");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("lands on the tab and its piece from a pasted link and a reload; keeps its width on the device", async () => {
		const { w, deployFix } = await sideWorld(DESKTOP, ["~side", NOTES, "p2"]);
		try {
			const { page } = w;
			await page.browser.wait(`document.querySelector("[data-side-entry='notes'][data-side-page='p2']") !== null`);
			assert.equal(await page.browser.evaluate(WIDTH), "40");
			await page.browser.evaluate(`document.querySelector("[data-coding-side-divider]").focus()`);
			await press(page, "ArrowLeft");
			await page.browser.wait(`${WIDTH} === "45"`);
			await press(page, "ArrowRight");
			await press(page, "ArrowRight");
			await page.browser.wait(`${WIDTH} === "35"`);
			await page.browser.reload();
			await at(page, address(deployFix, ["~side", NOTES, "p2"]));
			await page.browser.wait(`document.querySelector("[data-side-entry='notes'][data-side-page='p2']") !== null`);
			await page.browser.wait(`${WIDTH} === "35"`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("follows one pointer per drag and stores its width once, where the pointer let go", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [SIDE]);
		const deployFix = [w.pi, w.coding, w.p3, w.deployFix];
		try {
			const { page } = w;
			await beforeLoad(page.browser, countWrites(false));
			await page.open(address(deployFix, ["~side", NOTES]));
			await page.browser.wait(`document.querySelector("[data-side-entry='notes']") !== null`);
			await settledPane(page);
			// Two contacts on the divider: the first drags, the second is ignored, and its release ends nothing.
			const { x, y, right, width } = await page.browser.evaluate<Record<"x" | "y" | "right" | "width", number>>(
				`(() => { const d = document.querySelector("[data-coding-side-divider]").getBoundingClientRect();` +
					` const b = document.querySelector("[data-coding-side]").parentElement.getBoundingClientRect();` +
					" return { x: d.left + d.width / 2, y: d.top + d.height / 2, right: b.right, width: b.width }; })()",
			);
			await page.browser.call("Emulation.setTouchEmulationEnabled", { enabled: true });
			const first = (at: number) => ({ x: at, y, id: 1 });
			const second = { x, y: y + 40, id: 2 };
			const to = Math.round(right - width * 0.5);
			await touch(page, "touchStart", [first(x)]);
			await touch(page, "touchStart", [first(x), second]);
			await touch(page, "touchMove", [first(to), second]);
			await touch(page, "touchMove", [first(to)]);
			await touch(page, "touchEnd", []);
			// Each release has run its handlers by the time its event is sent back: the writes are all there.
			assert.deepEqual(await page.browser.evaluate("window.widthWrites"), ["0.5"], "one write, where it let go");
			await page.browser.wait(`${WIDTH} === "50"`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("keeps a width the device's storage refuses as the person moves to another session", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [SIDE]);
		try {
			const { page } = w;
			await beforeLoad(page.browser, countWrites(true));
			await page.open(address([w.pi, w.coding, w.p3, w.deployFix], ["~side", NOTES]));
			await page.browser.wait(`document.querySelector("[data-side-entry='notes']") !== null`);
			await page.browser.evaluate(`document.querySelector("[data-coding-side-divider]").focus()`);
			await press(page, "ArrowLeft");
			await page.browser.wait(`${WIDTH} === "45"`);
			assert.deepEqual(await page.browser.evaluate("window.widthWrites"), ["0.45"], "asked, and refused");
			await page.browser.click(`[data-coding-row='${w.loose}']`);
			await page.browser.wait(`document.querySelector("[data-coding-session='${w.loose}']") !== null`);
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await page.browser.wait(
				`document.querySelector("[data-coding-session='${w.loose}'] [data-side-entry]") !== null`,
			);
			assert.equal(await page.browser.evaluate(WIDTH), "45");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("falls back in place: a part the registry doesn't have, `~side` on a project, a malformed entry piece", async () => {
		const { w, deployFix } = await sideWorld(DESKTOP, ["~side", "nobody.pane"]);
		try {
			const { page } = w;
			await at(page, address(deployFix));
			// Each a fresh document: the start's keying replace, then the fallback's.
			await moved(page, 0, ["replaceState", "replaceState"], "a part the registry doesn't have");
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-coding-side]") === null`), true);
			const p3 = [w.pi, w.coding, w.p3];
			await page.open(address(p3, ["~side", NOTES]));
			await at(page, address(p3));
			await moved(page, 0, ["replaceState", "replaceState"], "`~side` on a project");
			await page.open(address(deployFix, ["~side", NOTES, "~bad"]));
			await at(page, address(deployFix, ["~side", NOTES]));
			await page.browser.wait(`document.querySelector("[data-side-page='start']") !== null`);
			await moved(page, 0, ["replaceState", "replaceState"], "a malformed entry piece");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("clears `~side` where no Coding is on the path, with one replace", async () => {
		const { w } = await sideWorld(DESKTOP);
		try {
			const { page } = w;
			await page.open(address([w.pi], ["~side", "example.pane"]));
			await at(page, address([w.pi]));
			await page.browser.wait(`document.querySelector("[data-coding-empty='no-coding']") !== null`);
			await moved(page, 0, ["replaceState", "replaceState"], "the start's keying, then the fallback");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("closes the tab of an entry whose plugin went, the first remaining one taking its place at its kept piece", async () => {
		const { w, deployFix } = await sideWorld(DESKTOP);
		try {
			const { page } = w;
			await mkdir(page.server.userRoot, { recursive: true });
			const file = join(page.server.userRoot, "gone-side.web.tsx");
			await writeFile(file, GONE_PLUGIN);
			await page.server.apply(context);
			await page.browser.wait(`document.querySelector("[data-coding-side-toggle='${GONE}']") !== null`);
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await settledPane(page);
			await page.browser.click("[data-side-go]");
			await at(page, address(deployFix, ["~side", NOTES, "start-next"]));
			await page.browser.click(`[data-coding-side-toggle='${GONE}']`);
			await at(page, address(deployFix, ["~side", GONE]));
			await page.browser.wait(`document.querySelector("[data-side-entry='gone']") !== null`);
			const seen = (await historyMoves(page)).length;
			await rm(file);
			await page.server.apply(context);
			await page.browser.wait(`document.querySelector("[data-side-page='start-next']") !== null`);
			await at(page, address(deployFix, ["~side", NOTES, "start-next"]));
			await moved(page, seen, ["replaceState"], "the gone tab closes in place");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("renders no transcript row again as the pane opens, switches tabs or resizes", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [SIDE, ANSWER]);
		try {
			const { page } = w;
			const deployFix = [w.pi, w.coding, w.p3, w.deployFix];
			await page.server.host.root(async (ctx) => {
				const answer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
				await answer.answer({ text: "An answer." }, ctx);
			}, context);
			await beforeLoad(page.browser, COUNT_RENDERS);
			await page.open(address(deployFix));
			await page.browser.wait(`document.body.textContent.includes("An answer.")`);
			await page.browser.wait(`document.querySelector("[data-coding-side-toggle='${NOTES}']") !== null`);
			const renders = () => page.browser.evaluate<Record<string, number>>("({ ...window.rowRenders })");
			const before = await renders();
			assert.ok(Object.keys(before).length > 0, "the transcript's rows rendered");
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await page.browser.wait(`document.querySelector("[data-side-entry='notes']") !== null`);
			await settledPane(page);
			await page.browser.click(`[data-coding-side-tab='${OTHER}']`);
			await page.browser.wait(`document.querySelector("[data-side-entry='other']") !== null`);
			await page.browser.evaluate(`document.querySelector("[data-coding-side-divider]").focus()`);
			await press(page, "ArrowLeft");
			await page.browser.wait(`${WIDTH} === "45"`);
			assert.deepEqual(await renders(), before);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

describe("the side pane's last entry going", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE])
		it(`closes the pane (${viewport.phone ? "phone: the sheet goes back" : "desktop: a replace to the main area"})`, async () => {
			const { w, deployFix, file } = await goneWorld(viewport);
			try {
				const { page } = w;
				await page.browser.click(`[data-coding-side-toggle='${GONE}']`);
				await at(page, address(deployFix, ["~side", GONE]));
				await page.browser.wait(`document.querySelector("[data-side-entry='gone']") !== null`);
				const seen = (await historyMoves(page)).length;
				await rm(file);
				await page.server.apply(context);
				await gone(page, "[data-side-entry]");
				await at(page, address(deployFix));
				await moved(page, seen, viewport.phone ? ["traverseTo"] : ["replaceState"], "the last entry's close");
				noErrors(w);
			} finally {
				await w.close();
			}
		});
});

describe("a tool card opening the side pane", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE])
		it(`opens it at the call's piece (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", [SIDE, ANSWER]);
			try {
				const { page } = w;
				const deployFix = [w.pi, w.coding, w.p3, w.deployFix];
				await page.server.host.root(async (ctx) => {
					const answer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
					await answer.call({ tool: "side_open", what: "p9", result: "ok" }, ctx);
				}, context);
				await recordHistory(page);
				await page.open(address(deployFix));
				await page.browser.click("[data-transcript-activity]");
				const seen = (await historyMoves(page)).length;
				await page.browser.click("[data-side-open='p9']");
				await at(page, address(deployFix, ["~side", NOTES, "p9"]));
				await page.browser.wait(
					`document.querySelector("[data-side-entry='notes'][data-side-page='p9']") !== null`,
				);
				await moved(page, seen, viewport.phone ? ["pushState", "replaceState"] : ["pushState"], "the card's open");
				noErrors(w);
			} finally {
				await w.close();
			}
		});

	it("has no side pane to open in the session's own view", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [SIDE, ANSWER]);
		try {
			const { page } = w;
			await page.server.host.root(async (ctx) => {
				const answer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
				await answer.call({ tool: "side_open", what: "p9", result: "ok" }, ctx);
			}, context);
			await page.open(address([w.pi, w.coding, w.p3, w.deployFix], [], "?view=p4.transcript.session"));
			await page.browser.click("[data-transcript-activity]");
			await page.browser.wait(`document.querySelector("[data-side-none]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-side-open]") === null`), true);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
