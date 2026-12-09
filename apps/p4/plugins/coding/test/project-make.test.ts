// The project's make form (`project-make.tsx`). Its machine (Astra's round-1 case of ERNDL-1537): a machine the reader
// picked stays picked when its row leaves the live list (here its box is removed): the form shows it as no longer
// available, and the make sends it, so the server's machine rule refuses it; the project is never made on This device
// instead. Its model, at both widths: the one shown (the nearest defaults the person reads) is sent, never left to the
// server's nearest defaults, which may be ones the person can't read, and Make waits while the nearest readable
// defaults are listed but not read yet. Its folder (ERNDL-1438), at both widths: Browse opens Files' folder picker at
// the folder typed, a pick fills the field and returns to the form, the picker's close returns to the form, and Back
// closes the picker with the sheet under it; a project made with a picked folder works there, This device left out of
// the input as before; without the files plugin there is no Browse. The machine's choices list This device once.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type ModelChoice, SessionDefaultsKind } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { CodingBox } from "../../../test/plugins/coding-box/contract.ts";
import { eventually } from "../../../test/until.ts";
import { gateFrames, heldFrames, pageWorld, recordFrames, releaseFrames } from "../../things/test/page-world.ts";
import { BY, type CodingWorld, codingWorld } from "./world.ts";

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
				store.make({ kind: CodingBox.name, workspace: w.pi, name: "Build box", input: {}, by: BY }, ctx),
			);
			await w.page.open(w.at([w.pi]));
			const open = "[data-coding-start] [data-things-new]";
			await browser.wait(`document.querySelector(${JSON.stringify(open)}) !== null`);
			await browser.click(open);
			await browser.click('[data-things-new-pick="pi.coding.project"]');
			await browser.wait(`document.querySelector("[data-coding-folder]") !== null`);
			await browser.type("[data-coding-folder]", "/build");
			await browser.click("[data-coding-machine]");
			await browser.wait(`document.querySelector('[data-coding-machine-item="${box}"]') !== null`);
			await browser.click(`[data-coding-machine-item="${box}"]`);
			await browser.wait(`document.querySelector("[data-coding-machine]").textContent.includes("Build box")`);
			await w.store((store, ctx) => store.remove({ workspace: w.pi, thing: box }, ctx));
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
				(await store.workspaces.children.page({ parent: w.pi }, 20, ctx)).items.filter(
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

describe("a project's machine choices", { skip: BROWSER_SKIP }, () => {
	it("list This device once: its own row is the fixed first choice (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await projectForm(w, DESKTOP);
			await browser.click("[data-coding-machine]");
			await browser.wait(`document.querySelector("[data-coding-machine-item]") !== null`);
			const labels = await browser.evaluate<readonly string[]>(
				`[...document.querySelectorAll("[data-coding-machine-item]")].map((item) => item.textContent)`,
			);
			assert.deepEqual(
				labels.filter((label) => label === "This device"),
				["This device"],
				"This device is listed once",
			);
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
				await w.probe("add-start", { w: nested, start: "pi.coding.project" });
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

/** The folder picker's own sheet's close button (the add sheet has one too). */
const PICKER_CLOSE = "[data-sheet-frame]:has([data-files-picker]) [data-sheet-close]";

/** Opens the New project form from Pi's start in `w`'s coding app at `viewport` and waits until it is drawn whole. */
async function projectForm(w: CodingWorld, viewport: Viewport): Promise<void> {
	const { browser } = w.page;
	await w.page.open(w.at([w.pi]));
	// On a phone the start is the rail: its first New is Pi's, as the desktop's start screen's.
	const open = viewport.phone ? "[data-things-new]" : "[data-coding-start] [data-things-new]";
	await browser.wait(`document.querySelector(${JSON.stringify(open)}) !== null`);
	await browser.click(open);
	// On a desktop the menu's Project opens its form; on a phone the sheet lists it among the recommended.
	await browser.click(
		viewport.phone
			? '[data-things-recommended] [data-things-make="pi.coding.project"]'
			: '[data-things-new-pick="pi.coding.project"]',
	);
	// The model line past loading: its final text moves the controls below it on a phone.
	await browser.wait(
		`(document.querySelector("[data-coding-project-make] [data-providers-picker]")?.getAttribute("data-providers-picker") ?? "loading") !== "loading"`,
	);
}

/** Picks `folder` in the open picker: opens its entry `name` from where it is, then Use this folder. */
async function pickIn(w: CodingWorld, from: string, name: string): Promise<void> {
	const { browser } = w.page;
	const entry = `[data-files-picker-at=${JSON.stringify(from)}] [data-files-entry=${JSON.stringify(name)}]`;
	await browser.wait(`document.querySelector(${JSON.stringify(entry)}) !== null`);
	await browser.click(entry);
	const shown = `[data-files-picker-at=${JSON.stringify(join(from, name))}] [data-files-rows]`;
	await browser.wait(`document.querySelector(${JSON.stringify(shown)}) !== null`);
	await browser.click("[data-files-use]");
	await browser.wait(`document.querySelector("[data-files-picker]") === null`);
}

describe("a project's folder picked", { skip: BROWSER_SKIP }, () => {
	let root = "";
	beforeEach(async () => {
		// Resolved: the picker answers resolved paths (macOS's temp folder is a link).
		root = await realpath(await mkdtemp(join(tmpdir(), "p4-project-folder-")));
		await mkdir(join(root, "webshop"));
	});
	afterEach(async () => {
		await rm(root, { recursive: true, force: true });
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`Browse picks into the field; its close returns to the form; Back closes both (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await projectForm(w, viewport);
				await browser.type("[data-coding-folder]", root);
				await browser.click("[data-files-browse]");
				await pickIn(w, root, "webshop");
				assert.equal(
					await browser.evaluate<string>(`document.querySelector("[data-coding-folder]").value`),
					join(root, "webshop"),
					"the folder picked fills the field",
				);
				assert.ok(await browser.evaluate<boolean>(`document.querySelector("[data-coding-project-make]") !== null`));
				await browser.click("[data-files-browse]");
				// Drawn whole first: the listing's arrival grows the centred sheet, moving its close button.
				await browser.wait(`document.querySelector("[data-files-rows]") !== null`);
				await browser.click(PICKER_CLOSE);
				await browser.wait(`document.querySelector("[data-files-picker]") === null`);
				assert.ok(
					await browser.evaluate<boolean>(`document.querySelector("[data-coding-project-make]") !== null`),
					"the picker's close returns to the form",
				);
				await browser.click("[data-files-browse]");
				await browser.wait(`document.querySelector("[data-files-picker]") !== null`);
				await browser.back();
				await browser.wait(
					`document.querySelector("[data-files-picker]") === null && document.querySelector("[data-coding-project-make]") === null`,
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`a project made with a picked folder works there, This device left out of the input (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await recordFrames(w.page);
				await projectForm(w, viewport);
				await browser.type("[data-coding-folder]", root);
				await browser.click("[data-files-browse]");
				await pickIn(w, root, "webshop");
				await browser.wait(`document.querySelector("[data-coding-project-next]:not([disabled])") !== null`);
				await browser.click("[data-coding-project-next]");
				await browser.wait(`document.querySelector("[data-coding-project]") !== null`);
				// The make's call, as the page sent it: the input names the folder and no machine.
				const sent = await browser.evaluate<readonly string[]>(
					`(window.sentFrames ?? []).map((bytes) => new TextDecoder().decode(new Uint8Array(bytes))).filter((text) => text.includes("pi.coding.project") && text.includes(${JSON.stringify(join(root, "webshop"))}))`,
				);
				assert.equal(sent.length, 1, "one make call with the folder picked");
				assert.ok(!sent[0]!.includes('"machine"'), "no machine in the make's input");
				// The project screen shows the folder its Defaults start sessions in.
				await browser.wait(
					`document.querySelector("[data-coding-project-folder]")?.textContent.includes(${JSON.stringify(join(root, "webshop"))}) === true`,
				);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("offers no Browse without the files plugin", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [], ["files"]);
		try {
			const { browser } = w.page;
			await projectForm(w, DESKTOP);
			await browser.wait(`document.querySelector("[data-coding-folder]") !== null`);
			assert.ok(
				await browser.evaluate<boolean>(`document.querySelector("[data-files-browse]") === null`),
				"no Browse without the files plugin",
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
