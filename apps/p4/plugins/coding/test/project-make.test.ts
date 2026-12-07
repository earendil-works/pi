// The project's make form (`project-make.tsx`). Its machine (Astra's round-1 case of ERNDL-1537): a machine the reader
// picked stays picked when its row leaves the live list (here its box is removed): the form shows it as no longer
// available, and the make sends it, so the server's machine rule refuses it; the project is never made on This device
// instead. Its model, at both widths: the one shown (the nearest defaults the person reads) is sent, never left to the
// server's nearest defaults, which may be ones the person can't read, and Make waits while the nearest readable
// defaults are listed but not read yet.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ModelChoice, SessionDefaultsKind } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { CodingBox } from "../../../test/plugins/coding-box/contract.ts";
import { eventually } from "../../../test/until.ts";
import { gateFrames, heldFrames, pageWorld, releaseFrames } from "../../things/test/page-world.ts";
import { BY, codingWorld } from "./world.ts";

/** A model no new session's agents are offered anywhere: a make that starts with it is refused. */
const NOT_OFFERED = { provider: "no-such-provider", model: "no-such-model", thinking: "off" } as ModelChoice;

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

describe("a project's model", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`is sent as shown, also where the nearest defaults are ones the person can't read (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const { browser } = w.page;
				// Nested's own defaults start sessions with a model nobody is offered, but this Editor can't read them (a None
				// row on them): the form shows Pi's (none), and a make leaving the model to the server would be refused.
				const nested = await w.workspace("Nested", w.team);
				const defaults = { model: NOT_OFFERED, shared: true, location: null, opensWith: null };
				const unreadable = await w.store((store, ctx) =>
					store.make(
						{
							kind: SessionDefaultsKind.name,
							workspace: nested,
							name: "Managed only",
							by: BY,
							input: { defaults },
						},
						ctx,
					),
				);
				await w.role(w.party, "none", { workspace: nested, thing: unreadable });
				await w.recordFrames();
				await w.probe("add-start", { w: nested, start: "p4.coding.project" });
				await browser.wait(`document.querySelector("[data-coding-folder]") !== null`);
				await browser.type("[data-coding-folder]", "/build");
				await browser.wait(`document.querySelector("[data-coding-project-next]:not([disabled])") !== null`);
				// Team's readable defaults come while the page's read of them is held back: Make waits for what it will show.
				await gateFrames(w.page, "");
				const readable = await w.store((store, ctx) =>
					store.make(
						{
							kind: SessionDefaultsKind.name,
							workspace: w.team,
							name: "Readable",
							by: BY,
							input: { defaults: { ...defaults, model: null } },
						},
						ctx,
					),
				);
				try {
					await eventually(
						() => heldFrames(w.page),
						(frames) => frames.some((frame) => frame.kind === "hold" && frame.params.includes(readable)),
					);
					await browser.wait(`document.querySelector("[data-coding-project-next][disabled]") !== null`);
				} finally {
					await releaseFrames(w.page);
				}
				await browser.wait(`document.querySelector("[data-coding-project-next]:not([disabled])") !== null`);
				await browser.click("[data-coding-project-next]");
				await browser.wait(
					`document.querySelector("[data-added]").textContent !== "" || document.querySelector("[data-things-error]") !== null`,
				);
				assert.ok(await w.gone("[data-things-error]"), "made with the model shown (none), not refused for another");
			} finally {
				await w.close();
			}
		});
	}
});
