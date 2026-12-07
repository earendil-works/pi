// The project's machine (`project-make.tsx`, Astra's round-1 case of ERNDL-1537): a machine the reader picked stays
// picked when its row leaves the live list (here its box is removed): the form shows it as no longer available, and the
// make sends it, so the server's machine rule refuses it; the project is never made on This device instead.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/p4/v1/testing";
import { CodingBox } from "../../../test/plugins/coding-box/contract.ts";
import { BY, codingWorld } from "./world.ts";

/** The box test plugin (paths from `apps/p4`). */
const CODING_BOX = "test/plugins/coding-box";

describe("a project's machine", { skip: BROWSER_SKIP }, () => {
	it("keeps a picked machine whose row went: shown gone, sent, refused, never This device (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [CODING_BOX]);
		try {
			const { browser } = w.page;
			const box = await w.store((store, ctx) =>
				store.make({ kind: CodingBox.name, workspace: w.coding, name: "Build box", input: {}, by: BY }, ctx),
			);
			await w.page.open(w.at([w.pi, w.coding]));
			const open = "[data-coding-start] [data-things-new]";
			await browser.wait(`document.querySelector(${JSON.stringify(open)}) !== null`);
			await browser.click(open);
			await browser.click('[data-things-places] [data-things-make="p4.coding.project"]');
			await browser.wait(`document.querySelector("[data-coding-folder]") !== null`);
			await browser.type("[data-coding-folder]", "/build");
			await browser.click("[data-coding-machine]");
			await browser.wait(`document.querySelector('[data-coding-machine-item="${box}"]') !== null`);
			await browser.click(`[data-coding-machine-item="${box}"]`);
			await browser.wait(`document.querySelector("[data-coding-machine]").textContent.includes("Build box")`);
			await w.store((store, ctx) => store.remove({ workspace: w.coding, thing: box }, ctx));
			await browser.wait(`document.querySelector("[data-coding-machine][data-coding-machine-gone]") !== null`);
			assert.match(
				await browser.evaluate<string>(`document.querySelector("[data-coding-machine]").textContent`),
				/Build box \(no longer available here\)/,
				"the picked machine shows as gone",
			);
			await browser.wait(`document.querySelector("[data-coding-project-next]:not([disabled])") !== null`);
			await browser.click("[data-coding-project-next]");
			// The make's end: its refusal in the sheet, or (wrongly) the project made and opened.
			const refusal = `document.querySelector("[data-things-add-thing] [data-things-error]")`;
			await browser.wait(`${refusal} !== null || document.querySelector("[data-coding-project]") !== null`);
			const made = await w.store(async (store, ctx) =>
				(await store.workspaces.children.page({ parent: w.coding }, 20, ctx)).items.filter(
					(row) => row.name === "Project",
				),
			);
			assert.deepEqual(made, [], "a gone machine's project was made on This device");
			assert.ok(await browser.evaluate<boolean>(`${refusal} !== null`), "the make was refused");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
