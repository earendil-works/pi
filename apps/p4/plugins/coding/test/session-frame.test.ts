// The session frame (ERNDL-1278 tests 1-4): the header (status mark, name, model chip, gear) above the transcript and
// composer; the registry's rule drawn: a contributed transcript replaces the default, a second plugin's is unused,
// header items from both in plugin order; marking read: the frame writes the reader's ReadAt with the answer time the
// transcript reports, the rail's row turning read, a lower one refused by the mark's rise rule taken as done (no
// error); the chip read-only for a guest without Configure; a refused model choice said beside the chip.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	MyMarks,
	ReadAt,
	SessionWorkspace,
	until,
	Workspace,
} from "@earendil-works/p4/v1";
import { setRowFacts, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, testModelProvider } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { gatedFrames, gateFrames, recordFrames, releaseFrames } from "../../things/test/page-world.ts";
import { frames } from "../../transcript/test/page-tools.ts";
import { codingWorld } from "./world.ts";

const PARTS = ["test/plugins/coding-parts", "test/plugins/coding-parts-second"];

describe("the session frame", { skip: BROWSER_SKIP }, () => {
	it("draws the header, and the registry's parts by its rule (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", PARTS);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("[data-test-transcript='${w.deployFix}']") !== null`);
			assert.equal(await browser.evaluate(`document.querySelector("[data-test-transcript-second]") === null`), true);
			assert.deepEqual(
				await browser.evaluate(
					`[...document.querySelectorAll("[data-coding-session-header] [data-test-header]")].map((e) => e.dataset.testHeader)`,
				),
				["first", "second"],
			);
			// The default composer: the registry has none.
			await browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
			await browser.wait(`document.querySelector("[data-coding-model-chip]") !== null`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("marks the session read with what the transcript showed; a lower time is taken as done (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", PARTS);
		try {
			const { browser } = w.page;
			const person = { kind: "person", id: w.page.as.id, name: w.page.as.name } as const;
			/** Waits until Anna's stored read mark on Deploy fix is `value` (her row in p3's children, as the server has it). */
			const readMark = (value: number) =>
				w.page.server.host.root(
					async (ctx) => {
						const p3 = await ctx.get(Workspace, { workspace: w.p3 });
						await until(
							p3.children,
							(list) =>
								list?.rows.some(
									(row) =>
										row.id === w.deployFix &&
										row.presence.kind === "present" &&
										row.presence.marks[ReadAt.name] === value,
								) === true,
							within(`the read mark at ${value}`, ctx),
						);
					},
					context,
					{ principal: person },
				);
			// Anna read up to 1; the session answered at 1000: unread.
			await w.page.server.host.root(
				async (ctx) =>
					(await ctx.get(MyMarks, {})).set(
						{ workspace: w.deployFix, row: w.deployFix, mark: ReadAt.name, value: 1 },
						ctx,
					),
				context,
				{ principal: person },
			);
			await w.page.server.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				await setRowFacts(
					things,
					SessionWorkspace,
					{
						row: w.deployFix,
						touchedAt: 1000,
						attention: "none",
						summary: { run: "idle", busy: 0, answeredAt: 1000 },
					},
					ctx,
				);
			}, context);
			await w.page.open(w.at([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(
				`document.querySelector("[data-coding-session-row='${w.deployFix}'] [data-session-mark='unread']") !== null`,
			);
			const shown = async (at: number) => {
				await browser.evaluate(`document.querySelector("[data-test-shown]").dataset.at = "${at}"`);
				await browser.click("[data-test-shown]");
			};
			await shown(1000);
			await readMark(1000);
			// A lower time (a stale report) is refused by the rise rule and taken as done; the next one still lands.
			await shown(500);
			await shown(2000);
			await readMark(2000);
			// The page has had the answers (the refusal came first on the link) and drawn after them.
			await frames(browser);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("shows a guest the chip read-only (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "guest");
		try {
			const { browser } = w.page;
			const owner = await w.store(async (store, ctx) => (await store.machineOwner({}, ctx)).person);
			await testModelProvider(
				w.page.server,
				{ workspace: w.coding, by: { kind: "person", id: owner, name: "Anna" } },
				context,
			);
			await w.page.open(w.at([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(
				`document.querySelector("[data-coding-model-chip] [data-providers-picker='read']") !== null`,
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("the model chip's refusal", { skip: BROWSER_SKIP }, () => {
	it("says why beside the chip when a chosen model is refused (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const person = { kind: "person", id: w.page.as.id, name: w.page.as.name } as const;
			const provider = await testModelProvider(w.page.server, { workspace: w.coding, by: person }, context);
			await recordFrames(w.page);
			await w.page.open(w.at([w.pi, w.coding, w.p3, w.deployFix]));
			const chip = `[data-coding-model-chip] [data-providers-picker="chip"]`;
			await browser.wait(`document.querySelector(${JSON.stringify(chip)}) !== null`);
			await browser.click(chip);
			const model = `[data-providers-model="faux-1"]`;
			await browser.wait(`document.querySelector(${JSON.stringify(model)}) !== null`);
			// The choice goes out, the provider is taken away meanwhile, then the choice arrives: refused.
			await gateFrames(w.page, "");
			await browser.click(model);
			await gatedFrames(w.page);
			await w.store((store, ctx) => store.unlink({ workspace: w.coding, thing: provider }, ctx));
			await browser.wait(
				`document.querySelector('[data-coding-model-chip] [data-providers-picker="none"]') !== null`,
			);
			await releaseFrames(w.page);
			await browser.wait(
				`document.querySelector("[data-coding-model-error][role=alert]")?.textContent.includes("This model is not offered to this session.")`,
			);
		} finally {
			await w.close();
		}
	});
});
