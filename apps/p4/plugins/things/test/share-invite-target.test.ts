// A thing's Invite in Share (`invite-dialog.tsx`; ERNDL-1503 step 3), in a browser at both widths: a thing shared
// without being let in on is its own Invite's target, by name; its preview is asked for that thing alone, none while
// the targets load; a chosen target that leaves the list is never the whole place in its stead. A file of its own
// beside `share-adding.test.ts`, so each stays within the mutation check's limit per file. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { BROWSER_SKIP, DESKTOP, ids, type PageWorld, PHONE, pageWorld } from "@earendil-works/p4/v1/testing";
import { press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { holder } from "./share-page.ts";

/** The invite sheet's To choices (`PickSheet`). */
const TARGETS = `[data-things-pick-sheet="target"]`;

/** Chooses `thing` (`""`: this place) as the invite's To, in its sheet, and waits until that sheet is gone. */
async function chooseTarget(w: PageWorld, thing: string): Promise<void> {
	await press(w, "[data-things-invite-target]");
	await press(w, `${TARGETS} [data-things-pick="${thing}"]`);
	await w.page.browser.wait(`document.querySelector(${JSON.stringify(TARGETS)}) === null`);
}

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`a thing's Invite in Share (${form})`, { skip: BROWSER_SKIP }, () => {
		// Astra, step 3 round 2 (item 29): a thing shared without being let in on is its own Invite's target, named.
		it("offers a Share-only thing as the target of its own Invite, by name", async () => {
			const w = await pageWorld({
				as: "owner",
				viewport,
				plugins: ["test/plugins/things-probe", "test/plugins/agent-kit"],
			});
			try {
				const kit = await w.thing("Kit", { workspace: w.pi, kind: ids.kind("p4-test-agent-kit.kit") });
				await w.probe("share-thing", { t: kit });
				await holder(w);
				await press(w, "[data-things-invite-open]");
				await w.page.browser.settled("[data-things-invite]");
				const to = `document.querySelector("[data-things-invite-target]")?.lastElementChild.textContent`;
				// Once the targets are in: Kit, by name (never "Not available any more").
				await w.page.browser.wait(`![undefined, "Loading…"].includes(${to})`);
				assert.equal(await w.page.browser.evaluate(to), "Kit", "the Share-only thing is its own target, by name");
				await press(w, "[data-things-invite-target]");
				await w.shows(`${TARGETS} [data-things-pick="${kit}"]`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Astra, step 3 round 3: a thing's Invite asks no preview while its target is loading (it would be this place's).
		it("asks a thing's Invite preview for that thing alone, none while the targets load", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const one = await w.thing("One", { kind: NotesKind.name });
				await w.thing("Other", { kind: NotesKind.name });
				await w.recordFrames();
				await w.probe("share-thing", { t: one });
				await holder(w);
				await press(w, "[data-things-invite-open]");
				await w.page.browser.wait(
					`document.querySelector("[data-things-invite-target]")?.lastElementChild.textContent === "One" && document.querySelectorAll("[data-things-invite-preview-line]").length === 1`,
				);
				// The calls the page sent naming the sheet's first rung: the previews (frame type 3, a call).
				const previews = await w.page.browser.evaluate<string[]>(
					`window.sentFrames.filter((b) => (b[0] & 31) === 3).map((b) => new TextDecoder().decode(new Uint8Array(b))).filter((s) => s.includes("participant"))`,
				);
				assert.deepEqual(
					previews.map((call) => (call.includes(one) ? "One" : "this place")),
					["One"],
					"previews asked: One's alone",
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Astra, step 3 round 3 (item 34): a link without a target goes to the whole place, so a target that leaves the
		// list (here removed) holds the link until the person chooses again.
		it("holds the invite when its chosen thing leaves the list, until the person chooses again", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const one = await w.thing("One", { kind: NotesKind.name });
				const other = await w.thing("Other", { kind: NotesKind.name });
				await w.probe("share");
				await holder(w);
				await press(w, "[data-things-invite-open]");
				// This place's preview first: a line for each of its things.
				await w.shows(`[data-things-invite-preview-line="${one}"]`);
				await w.shows(`[data-things-invite-preview-line="${other}"]`);
				await chooseTarget(w, one);
				await w.page.browser.wait(
					`document.querySelector("[data-things-invite-target]").lastElementChild.textContent === "One" && document.querySelectorAll("[data-things-invite-preview-line]").length === 1`,
				);
				await w.store((s, ctx) => s.remove({ workspace: w.team, thing: one }, ctx));
				await w.shows(`[data-things-invite-target-gone="${one}"]`);
				const sheet = () =>
					w.page.browser.evaluate<{ to: string; canMake: boolean; lines: number }>(
						`({ to: document.querySelector("[data-things-invite-target]").lastElementChild.textContent, canMake: !document.querySelector("[data-things-invite-go]").disabled, lines: document.querySelectorAll("[data-things-invite-preview-line]").length })`,
					);
				const held = await sheet();
				assert.deepEqual(
					held,
					{ to: "Not available any more", canMake: false, lines: 0 },
					"the gone target holds the link and its preview",
				);
				await chooseTarget(w, "");
				await w.shows(`[data-things-invite-preview-line="${other}"]`);
				await w.page.browser.wait(`!document.querySelector("[data-things-invite-go]").disabled`);
				assert.equal((await sheet()).to, "This place", "chosen again: this place, by the person");
				assert.equal(
					await w.page.browser.evaluate<boolean>(
						`document.querySelector("[data-things-invite-target-gone]") === null`,
					),
					true,
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
