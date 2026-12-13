// The project's make form (`project-make.tsx`), its Folder row the folder picker. Its machine (Astra's round-1 case of
// ERNDL-1537): a folder the reader picked on another machine (the box, one of their recent folders there) stays picked
// when that machine's row leaves the live list (here its box is removed): the row says the machine is no longer here,
// and the make sends it, so the server's machine rule refuses it; the project is never made on This device instead.
// Its model, at both widths: the one shown (the nearest defaults the person reads) is sent, never left to the server's
// nearest defaults, which may be ones the person can't read, and Make waits while the nearest readable defaults are
// listed but not read yet.

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { ModelChoice } from "@earendil-works/p4/v1/harness";
import { SessionDefaultsKind, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE, pageWorld, SHOTS } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { gateFrames, heldFrames, releaseFrames, THINGS_PROBE } from "../../../test/page-tools.ts";
import { CodingBox } from "../../../test/plugins/coding-box/contract.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";

/** A model no new session's agents are offered anywhere: a make that starts with it is refused. */
const NOT_OFFERED = { provider: "no-such-provider", model: "no-such-model", thinking: "off" } as ModelChoice;

/** The box test plugin (paths from `apps/p4`). */
const CODING_BOX = "test/plugins/coding-box";

/** The Folder row's picker. */
const FOLDER = "[data-coding-folder] [data-sessions-location]";

/** The make step's Make. */
const MAKE = "[data-things-make-go]";

/** Picks the home of This device in the make form's Folder row, once the home is known. */
async function pickHome(page: OpenedPage): Promise<void> {
	await page.browser.wait(`document.querySelector(${JSON.stringify(FOLDER)}) !== null`);
	await page.browser.click(FOLDER);
	await page.browser.wait(`document.querySelector("[data-sessions-location-home]:not([disabled])") !== null`);
	await page.browser.click("[data-sessions-location-home]");
	await page.browser.wait(`document.querySelector(${JSON.stringify(FOLDER)})?.textContent.startsWith("~ · ")`);
}

describe("a project's machine", { skip: BROWSER_SKIP }, () => {
	it("keeps a picked machine whose row went: shown gone, sent, refused, never This device (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [CODING_BOX]);
		try {
			const { browser } = w.page;
			const box = await w.store((store, ctx) =>
				store.make({ kind: CodingBox.name, workspace: w.pi, name: "Build box", input: {}, by: BY }, ctx),
			);
			// Anna's session at /build on the box: the box's /build is among her recent folders there.
			const location = { machine: box, folder: "/build" };
			await w.store((store, ctx) =>
				store.makeWorkspace(
					{
						kind: SessionWorkspace.name,
						workspace: w.pi,
						name: "Build",
						input: { location },
						by: { kind: "person", person: w.page.as.person },
					},
					ctx,
				),
			);
			await w.page.open(w.at([w.pi]));
			await browser.wait(`document.querySelector("[data-coding-new]") !== null`);
			await browser.click("[data-coding-new]");
			await browser.click('[data-things-make="pi.coding.project"]');
			await browser.wait(`document.querySelector(${JSON.stringify(FOLDER)})?.textContent === "Choose"`);
			await browser.click(FOLDER);
			await browser.click(`[data-sessions-location-machine="${box}"]`);
			await browser.wait(`document.querySelector('[data-sessions-location-recent="/build"]') !== null`);
			await browser.click('[data-sessions-location-recent="/build"]');
			await browser.wait(`document.querySelector(${JSON.stringify(FOLDER)})?.textContent === "/build · Build box"`);
			await w.store((store, ctx) => store.remove({ workspace: w.pi, thing: box }, ctx));
			await browser.wait(
				`document.querySelector(${JSON.stringify(FOLDER)})?.textContent === "/build · a machine no longer here"`,
			);
			await browser.wait(`document.querySelector("${MAKE}:not([disabled])") !== null`);
			await browser.click(MAKE);
			// The make's end: its refusal in the sheet, or (wrongly) the project made and opened.
			const refusal = `document.querySelector("[data-things-add-thing] [data-error-line]")`;
			await browser.wait(`${refusal} !== null || document.querySelector("[data-coding-project]") !== null`);
			const made = await w.store(async (store, ctx) =>
				(await store.children(w.pi, ctx)).filter((row) => row.name === "Project"),
			);
			assert.deepEqual(made, [], "a gone machine's project was made on This device");
			assert.ok(await browser.evaluate<boolean>(`${refusal} !== null`), "the make was refused");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("a project's folder", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`is made with a folder browsed to and with Home, each pressed with the mouse (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				// Folders enough in home and in the one browsed to that each listing fills the popover: it grows as one is
				// drawn after a short filtered list or its loading line.
				const home = w.page.server.home;
				for (let at = 0; at < 30; at++) {
					await mkdir(join(home, `folder-${String(at).padStart(2, "0")}`), { recursive: true });
					await mkdir(join(home, "work", `part-${String(at).padStart(2, "0")}`), { recursive: true });
				}
				/** Makes a project from the rail's + New, its folder picked by `pick`, the Folder row then reading `shown`. */
				const project = async (pick: () => Promise<void>, shown: string) => {
					await w.page.open(w.at([w.pi]));
					if (viewport.phone) {
						await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
						await browser.click("[data-coding-rail-open]");
						// The drawer slides in: a tap aimed while it moves lands elsewhere.
						await browser.settled("[data-coding-drawer]");
					}
					await browser.wait(`document.querySelector("[data-coding-new]") !== null`);
					await browser.click("[data-coding-new]");
					await browser.click('[data-things-make="pi.coding.project"]');
					await browser.wait(`document.querySelector(${JSON.stringify(FOLDER)})?.textContent === "Choose"`);
					await pick();
					await browser.wait(
						`document.querySelector(${JSON.stringify(FOLDER)})?.textContent === ${JSON.stringify(shown)}`,
					);
					await browser.wait(`document.querySelector("${MAKE}:not([disabled])") !== null`);
					await browser.click(MAKE);
					await browser.wait(`document.querySelector("[data-coding-project]") !== null`);
				};
				// Browse…, a folder found by the filter and gone into, then its Use: a press as a person's, at its box.
				await project(async () => {
					await browser.click(FOLDER);
					await browser.wait(`document.querySelector("[data-sessions-location-browse]") !== null`);
					await browser.click("[data-sessions-location-browse]");
					await browser.wait(`document.querySelector("[data-files-filter]") !== null`);
					await browser.type("[data-files-filter]", "work");
					await browser.wait(`document.querySelector('[data-files-entry="work"]') !== null`);
					await browser.click('[data-files-entry="work"]');
					await browser.wait(
						`document.querySelector('[data-files-picker-at$="/work"] [data-files-use]') !== null`,
					);
					await browser.click("[data-files-use]");
				}, "~/work · This device");
				await project(() => pickHome(w.page), "~ · This device");
				const made = await w.store(async (store, ctx) =>
					(await store.children(w.pi, ctx)).filter(
						(row) => row.kind === "pi.coding.project" && row.name === "Project",
					),
				);
				assert.equal(made.length, 2, "both made");
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

describe("a project's model", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`is sent as shown, also where the nearest defaults are ones the person can't read (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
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
				await pickHome(w.page);
				await browser.screenshot(join(SHOTS, `project-make-${viewport.phone ? "phone" : "desktop"}.png`));
				await browser.wait(`document.querySelector("${MAKE}:not([disabled])") !== null`);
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
					await browser.wait(`document.querySelector("${MAKE}[disabled]") !== null`);
				} finally {
					await releaseFrames(w.page);
				}
				await browser.wait(`document.querySelector("${MAKE}:not([disabled])") !== null`);
				await browser.click(MAKE);
				await browser.wait(
					`document.querySelector("[data-added]").textContent !== "" || document.querySelector("[data-error-line]") !== null`,
				);
				assert.ok(await w.gone("[data-error-line]"), "made with the model shown (none), not refused for another");
			} finally {
				await w.close();
			}
		});
	}
});
