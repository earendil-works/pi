// A session's side pane in the coding app on a phone (`side-moves.ts`, `side-pane.tsx`; target §20 "The session
// frame", §21 "Back, reload, links"), from the side entries of `test/plugins/coding-side`, with the exact history moves
// of each step: the pane is a sheet; an open is a push and a replace onto the sheet's entry once it has opened, every
// move inside it a replace with the sheet still shown, its close a traversal back to the address without `~side`, and
// Back closes it; the drawer is named by its shown entry and its panel tied to its tab; a pasted link naming `~side`
// opens the sheet over the address without it; a reload closes it. Crossing widths keeps the pane open (widening: the
// sheet's close, then a replace; narrowing: the pasted link's moves). An open behind a held close names `~side` only
// on the sheet's entry, a refused push writes nothing and leaves the next press free, an open from an older desktop
// entry clears `~side` under the sheet; a denied session releases the sheet; the shown entry's plugin going keeps the
// sheet on the next entry. The desktop's pane: `side-pane.test.ts`. Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { HOLD_TRAVERSALS } from "../../../test/held-traversals.ts";
import { at, historyMoves } from "../../things/test/test-app-page.ts";
import {
	address,
	eventually,
	GONE,
	GONE_PLUGIN,
	gone,
	moved,
	NOTES,
	nameOf,
	noErrors,
	OTHER,
	settledPane,
	sideWorld,
	tiedPanel,
	visible,
} from "./side-world.ts";

describe("the side pane on a phone", { skip: BROWSER_SKIP }, () => {
	it("is a sheet: an open pushes and replaces, moves inside it replace, its close goes back, Back closes it", async () => {
		const { w, deployFix } = await sideWorld(PHONE, [], { scheme: "dark" });
		try {
			const { page } = w;
			let seen = (await historyMoves(page)).length;
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await at(page, address(deployFix, ["~side", NOTES]));
			await page.browser.wait(
				`document.querySelector("[data-coding-side-sheet] [data-side-entry='notes']") !== null`,
			);
			assert.equal(await visible(page, "[data-coding-side-sheet]"), true);
			seen = await moved(page, seen, ["pushState", "replaceState"], "the sheet's open");
			await settledPane(page);
			await page.browser.click("[data-side-go]");
			await at(page, address(deployFix, ["~side", NOTES, "start-next"]));
			await page.browser.wait(`document.querySelector("[data-side-page='start-next']") !== null`);
			seen = await moved(page, seen, ["replaceState"], "an entry's go is a replace on the sheet's entry");
			assert.equal(await visible(page, "[data-coding-side-sheet]"), true, "the sheet stays after a go");
			await settledPane(page);
			await page.browser.click("[data-side-replace]");
			await at(page, address(deployFix, ["~side", NOTES, "start-next-again"]));
			await page.browser.wait(`document.querySelector("[data-side-page='start-next-again']") !== null`);
			seen = await moved(page, seen, ["replaceState"], "an entry's replace");
			assert.equal(await visible(page, "[data-coding-side-sheet]"), true, "the sheet stays after a replace");
			await settledPane(page);
			await page.browser.click(`[data-coding-side-tab='${OTHER}']`);
			await at(page, address(deployFix, ["~side", OTHER]));
			seen = await moved(page, seen, ["replaceState"], "a tab switch is a replace on the sheet's entry");
			assert.equal(await visible(page, "[data-coding-side-sheet]"), true);
			await settledPane(page);
			await page.browser.click("[data-coding-side-close]");
			await at(page, address(deployFix));
			await gone(page, "[data-coding-side-sheet]");
			seen = await moved(page, seen, ["traverseTo"], "the sheet's close");
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await page.browser.wait(
				`document.querySelector("[data-coding-side-sheet] [data-side-page='start-next-again']") !== null`,
			);
			seen = await moved(page, seen, ["pushState", "replaceState"], "the sheet again, where its tab was");
			const { index } = await page.browser.history();
			await page.browser.back();
			await at(page, address(deployFix));
			await gone(page, "[data-coding-side-sheet]");
			assert.equal((await page.browser.history()).index, index - 1);
			await moved(page, seen, [], "Back is the browser's");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("names its drawer by the shown entry and ties the panel to its tab", async () => {
		const { w } = await sideWorld(PHONE, [], { scheme: "dark" });
		try {
			const { page } = w;
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await page.browser.wait(
				`document.querySelector("[data-coding-side-sheet] [data-side-entry='notes']") !== null`,
			);
			assert.equal(await page.browser.evaluate(nameOf("[data-coding-side-sheet]")), "Notes", "the drawer's name");
			assert.equal(await page.browser.evaluate(tiedPanel(NOTES)), true, "the panel is the Notes tab's");
			await settledPane(page);
			await page.browser.click(`[data-coding-side-tab='${OTHER}']`);
			await page.browser.wait(
				`document.querySelector("[data-coding-side-sheet] [data-side-entry='other']") !== null`,
			);
			assert.equal(await page.browser.evaluate(nameOf("[data-coding-side-sheet]")), "Other", "the drawer's name");
			assert.equal(await page.browser.evaluate(tiedPanel(OTHER)), true, "the panel is the Other tab's");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("opens a pasted link's pane as the sheet over the address without it", async () => {
		const { w, deployFix } = await sideWorld(PHONE, ["~side", NOTES, "p2"]);
		try {
			const { page } = w;
			await page.browser.wait(`document.querySelector("[data-coding-side-sheet] [data-side-page='p2']") !== null`);
			await at(page, address(deployFix, ["~side", NOTES, "p2"]));
			// The start keys its entry (a replace); then the address without `~side`, the sheet, `~side` on its entry.
			assert.deepEqual(
				await historyMoves(page),
				["replaceState", "replaceState", "pushState", "replaceState"],
				"a pasted link's pane on a phone",
			);
			await page.browser.back();
			await at(page, address(deployFix));
			await gone(page, "[data-coding-side-sheet]");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("closes on a reload, landing on the session without the pane", async () => {
		const { w, deployFix } = await sideWorld(PHONE);
		try {
			const { page } = w;
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await page.browser.wait(
				`document.querySelector("[data-coding-side-sheet] [data-side-entry='notes']") !== null`,
			);
			await at(page, address(deployFix, ["~side", NOTES]));
			await page.browser.reload();
			await at(page, address(deployFix));
			await page.browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-coding-side-sheet]") === null`), true);
			// The new document finds itself on the sheet's entry (keyed already) and passes it back to the one below.
			await moved(page, 0, ["traverseTo"], "a reload on the sheet's entry");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("keeps the pane open across widths: widening closes the sheet and names the pane, narrowing opens it", async () => {
		const { w, deployFix } = await sideWorld(PHONE);
		try {
			const { page } = w;
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await page.browser.wait(
				`document.querySelector("[data-coding-side-sheet] [data-side-entry='notes']") !== null`,
			);
			await settledPane(page);
			await page.browser.click("[data-side-go]");
			await at(page, address(deployFix, ["~side", NOTES, "start-next"]));
			let seen = (await historyMoves(page)).length;
			await page.browser.size(DESKTOP);
			// The sheet's close lands on the address without `~side`; the replace after it names the pane again.
			await gone(page, "[data-coding-side-sheet]");
			await at(page, address(deployFix, ["~side", NOTES, "start-next"]));
			await page.browser.wait(`document.querySelector("[data-coding-side] [data-side-page='start-next']") !== null`);
			seen = await moved(page, seen, ["traverseTo", "replaceState"], "widening");
			await page.browser.size(PHONE);
			await page.browser.wait(
				`document.querySelector("[data-coding-side-sheet] [data-side-page='start-next']") !== null`,
			);
			await at(page, address(deployFix, ["~side", NOTES, "start-next"]));
			seen = await moved(page, seen, ["replaceState", "pushState", "replaceState"], "narrowing");
			await page.browser.back();
			await at(page, address(deployFix));
			await gone(page, "[data-coding-side-sheet]");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("names `~side` only on the sheet's entry when opened behind a held close", async () => {
		const { w, deployFix } = await sideWorld(PHONE);
		try {
			const { page } = w;
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await page.browser.wait(
				`document.querySelector("[data-coding-side-sheet] [data-side-entry='notes']") !== null`,
			);
			await settledPane(page);
			await page.browser.evaluate(HOLD_TRAVERSALS);
			const seen = (await historyMoves(page)).length;
			await page.browser.click("[data-coding-side-close]");
			await gone(page, "[data-coding-side-sheet]");
			// The close's traversal is held: the open waits behind it, and its `~side` with it.
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await page.browser.evaluate("window.releaseTraversals()");
			await page.browser.wait(
				`document.querySelector("[data-coding-side-sheet] [data-side-entry='notes']") !== null`,
			);
			await at(page, address(deployFix, ["~side", NOTES]));
			// The open asked while the address still named `~side`: its clearing lands on the entry the close reaches.
			await moved(
				page,
				seen,
				["traverseTo", "replaceState", "pushState", "replaceState"],
				"the close, then the open",
			);
			const { index, urls } = await page.browser.history();
			assert.ok(!urls[index - 1]!.includes("~side"), "the entry under the sheet names no pane");
			await page.browser.back();
			await gone(page, "[data-coding-side-sheet]");
			await at(page, address(deployFix));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("changes no address when the browser refuses the sheet's push, and opens on the next press", async () => {
		const { w, deployFix } = await sideWorld(PHONE);
		try {
			const { page } = w;
			const seen = (await historyMoves(page)).length;
			await page.browser.evaluate(
				`window.keptPush = history.pushState; history.pushState = () => { throw new DOMException("refused", "SecurityError"); }`,
			);
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await eventually(() => page.browser.errors.length > 0);
			assert.deepEqual(page.browser.errors.length, 1);
			assert.ok(page.browser.errors[0]!.includes("the browser refused a history write"), page.browser.errors[0]);
			await at(page, address(deployFix));
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-coding-side-sheet]") === null`), true);
			await moved(page, seen, [], "nothing written");
			// The refused open left nothing waiting: the next press opens the sheet.
			await page.browser.evaluate("history.pushState = window.keptPush");
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await page.browser.wait(
				`document.querySelector("[data-coding-side-sheet] [data-side-entry='notes']") !== null`,
			);
			await at(page, address(deployFix, ["~side", NOTES]));
			await moved(page, seen, ["pushState", "replaceState"], "the next press's open");
			assert.equal(page.browser.errors.length, 1);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("clears `~side` under the sheet on an open from an older desktop entry naming it", async () => {
		const { w, deployFix } = await sideWorld(DESKTOP);
		try {
			const { page } = w;
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await settledPane(page);
			await page.browser.click("[data-side-go]");
			await at(page, address(deployFix, ["~side", NOTES, "start-next"]));
			await page.browser.size(PHONE);
			await page.browser.wait(
				`document.querySelector("[data-coding-side-sheet] [data-side-page='start-next']") !== null`,
			);
			await settledPane(page);
			await page.browser.click("[data-coding-side-close]");
			await gone(page, "[data-coding-side-sheet]");
			await at(page, address(deployFix));
			// Back onto the desktop's older entry: it names the pane, which a phone shows only on a sheet's entry.
			await page.browser.back();
			await at(page, address(deployFix, ["~side", NOTES]));
			const seen = (await historyMoves(page)).length;
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await page.browser.wait(
				`document.querySelector("[data-coding-side-sheet] [data-side-entry='notes']") !== null`,
			);
			await moved(page, seen, ["replaceState", "pushState", "replaceState"], "the base cleared, the sheet, `~side`");
			await settledPane(page);
			await page.browser.click("[data-coding-side-close]");
			await gone(page, "[data-coding-side-sheet]");
			await at(page, address(deployFix));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("releases the sheet when the session is archived while it is open", async () => {
		const { w, deployFix } = await sideWorld(PHONE);
		try {
			const { page } = w;
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await page.browser.wait(
				`document.querySelector("[data-coding-side-sheet] [data-side-entry='notes']") !== null`,
			);
			const seen = (await historyMoves(page)).length;
			await w.store((store, ctx) =>
				store.setArchived({ parent: w.p3, workspace: w.deployFix, archived: true }, ctx),
			);
			await page.browser.wait(`document.querySelector("[data-coding-empty='not-available']") !== null`);
			await gone(page, "[data-coding-side-sheet]");
			await at(page, address(deployFix));
			await moved(page, seen, ["traverseTo"], "the sheet's entry left");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("keeps the sheet open on the first remaining entry when the shown one's plugin goes", async () => {
		const { w, deployFix } = await sideWorld(PHONE);
		try {
			const { page } = w;
			await mkdir(page.server.userRoot, { recursive: true });
			const file = join(page.server.userRoot, "gone-side.web.tsx");
			await writeFile(file, GONE_PLUGIN);
			await page.server.apply(context);
			await page.browser.wait(`document.querySelector("[data-coding-side-toggle='${GONE}']") !== null`);
			await page.browser.click(`[data-coding-side-toggle='${GONE}']`);
			await page.browser.wait(
				`document.querySelector("[data-coding-side-sheet] [data-side-entry='gone']") !== null`,
			);
			const seen = (await historyMoves(page)).length;
			await rm(file);
			await page.server.apply(context);
			await page.browser.wait(
				`document.querySelector("[data-coding-side-sheet] [data-side-entry='notes']") !== null`,
			);
			await at(page, address(deployFix, ["~side", NOTES]));
			await moved(page, seen, ["replaceState"], "the gone tab gives way on the sheet's entry");
			assert.equal(await visible(page, "[data-coding-side-sheet]"), true);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
