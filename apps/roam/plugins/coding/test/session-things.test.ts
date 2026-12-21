// The agents' `open` on a session's page (ERNDL-1314), on the coding world through the real World's grants: a script
// calling `open` (written as Durable writes it, step by step, by `test/plugins/transcript-answer`) of a thing made above
// the session (coming down to it) is shown to a guest of the session, and Open shows it in the session's area; one
// hidden in the session opens for the owner from its home, where they read it (a hidden row is no way in), both at the
// phone's width (400 px) and a desktop's (1300 px); a guest not let in on a document made in another session sees
// "Showed something", "Not available" and no Open (one run, a desktop's). The card's rows live and settled, Things · N
// and Settings' fixed parts on page stand-ins: `session-things.stand-ins.test.tsx` (ERNDL-1768).
// In the + menu only unopened things appear. Long names fit on one line at both widths.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { BROWSER_SKIP, DESKTOP, owner as machineOwner, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { address, thingPane } from "../../../test/coding-area.ts";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { press } from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { BY } from "../../../test/things/kind-server.ts";

/** Writes a script's `open` call into the session's conversation. */
const ANSWER = "test/plugins/transcript-answer";

/** The looks: a phone's width and a desktop's. */
const LOOKS: readonly { readonly name: string; readonly viewport: Viewport }[] = [
	{ name: "400", viewport: PHONE },
	{ name: "1300", viewport: DESKTOP },
];

/** A document named `name` living in `workspace`, made by the test (empty). */
function madeDocument(w: CodingWorld, workspace: WorkspaceId, name: string): Promise<ThingId> {
	return w.store(
		(store, ctx) =>
			store.make({ kind: DocumentKind.name, workspace, name, input: {}, by: BY }, ctx) as Promise<ThingId>,
	);
}

/** Writes step `step` of script `call`'s `open` of `thing` for `to` into Deploy fix. */
function shown(
	w: CodingWorld,
	call: string,
	thing: ThingId,
	to: InputAuthor,
	step: "start" | "end" | "settle",
): Promise<unknown> {
	return w.page.server.host.root(
		async (ctx) =>
			(await ctx.get(TranscriptAnswer, { session: w.deployFix })).shown({ call, things: [thing], to, step }, ctx),
		context,
	);
}

for (const { name, viewport } of LOOKS) {
	describe(`open on a session's page at ${name} px`, { skip: BROWSER_SKIP }, () => {
		it("keeps the kind icon and fits long names in the + menu, leaving out things open in any pane", async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				const title = `Release-${"abcdefghij".repeat(18)}`;
				const long = await madeDocument(w, w.deployFix, title);
				const short = await madeDocument(w, w.deployFix, "Plan");
				const open = await madeDocument(w, w.deployFix, "Notes");
				await w.page.open(address([w.pi, w.p3, w.deployFix], ["~thing", open]));
				await browser.settled(`[data-coding-view='${thingPane(open)}']`);
				await press(w, "[data-coding-add]");
				const row = `[data-coding-add-thing='${long}']`;
				// The opening animation runs on the popup or sheet, not the row we measure.
				const popup = viewport.phone ? "[role=dialog]" : "[data-coding-add-menu]";
				await browser.settled(`${popup}:has(${row})`);
				assert.ok(await browser.evaluate(`document.querySelector("[data-coding-add-thing='${open}']") === null`));
				const menu = await browser.box("[data-coding-add-menu]");
				if (!viewport.phone) assert.ok(menu.width < viewport.width / 2, "the menu stays compact");
				const item = await browser.box(row);
				const entry = await browser.box("[data-coding-add-menu] [data-coding-add-item]");
				assert.ok(entry.y + entry.height <= item.y, "things follow side entries in the same menu");
				if (viewport.phone) assert.equal(item.height, 48, "a phone choice row");
				const other = `[data-coding-add-thing='${short}']`;
				const otherItem = await browser.box(other);
				assert.equal(item.height, otherItem.height);
				assert.ok(
					await browser.evaluate(`(() => {
						const menu = document.querySelector("[data-coding-add-menu]");
						return menu.scrollWidth <= menu.clientWidth;
					})()`),
					"the long name does not widen the scroll area",
				);
				assert.ok(
					await browser.evaluate(
						`document.querySelector("${row} svg").isEqualNode(document.querySelector("${other} svg"))`,
					),
					"both documents keep their leading icon",
				);
				const icon = await browser.box(`${row} svg`);
				const otherIcon = await browser.box(`${other} svg`);
				assert.equal(icon.x, otherIcon.x);
				assert.equal(icon.y - item.y, otherIcon.y - otherItem.y);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("shows a guest of the session a thing coming down from above, and Open shows it in the session's area", async () => {
			const w = await codingWorld(viewport, "light", "guest", [ANSWER]);
			try {
				const { browser } = w.page;
				// Made in p3, Deploy fix's parent: Kim, a guest of Deploy fix only, has no role there, and sees it come down.
				const plan = await madeDocument(w, w.p3, "Plan");
				await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
				await browser.wait(`document.querySelector("[data-transcript]") !== null`);
				const owner = await machineOwner(w.page.server, context).then(({ person }) => person);
				const anna = { kind: "person", person: owner, name: "Anna" } as const;
				for (const step of ["start", "end", "settle"] as const) await shown(w, "s3", plan, anna, step);
				const card = `document.querySelector("[data-things-shown='${plan}']")`;
				await browser.wait(`${card}?.textContent.startsWith("Plan") === true`);
				await browser.click(`[data-things-shown='${plan}'] [data-things-shown-open]`);
				// The document's own view (Kim reads it), drawn in the area, not "Not available".
				await browser.wait(
					`[...document.querySelectorAll("[data-coding-view]")].some((view) => view.textContent.includes("This document is empty.") && view.checkVisibility())`,
				);
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-things-not-available]") === null`),
					true,
				);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("opens a thing hidden in the session from its home, where the owner reads it", async () => {
			const w = await codingWorld(viewport, "light", "owner", [ANSWER]);
			try {
				const { browser } = w.page;
				// Plan lives in p3 and is hidden in Deploy fix: Anna holds Hide there, so her row there is no way in.
				const plan = await madeDocument(w, w.p3, "Plan");
				await w.store((store, ctx) =>
					store.setSwitch({ workspace: w.deployFix, item: { kind: "thing", thing: plan }, shown: false }, ctx),
				);
				await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
				await browser.wait(`document.querySelector("[data-transcript]") !== null`);
				const anna = { kind: "person", person: w.page.as.person, name: "Anna" } as const;
				for (const step of ["start", "end", "settle"] as const) await shown(w, "s4", plan, anna, step);
				const card = `document.querySelector("[data-things-shown='${plan}']")`;
				await browser.wait(`${card}?.textContent.startsWith("Plan") === true`);
				await browser.click(`[data-things-shown='${plan}'] [data-things-shown-open]`);
				await browser.wait(
					`[...document.querySelectorAll("[data-coding-view]")].some((view) => view.textContent.includes("This document is empty.") && view.checkVisibility())`,
				);
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-things-not-available]") === null`),
					true,
				);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}

// One run, under the real grants (a reader not let in is told nothing): at a desktop's width.
describe("open on a session's page, for a reader not let in", { skip: BROWSER_SKIP }, () => {
	it("names nothing to a reader not let in on the thing", async () => {
		const w = await codingWorld(DESKTOP, "light", "guest", [ANSWER]);
		try {
			const { browser } = w.page;
			// Made in Loose ends, beside p3: Kim is a guest of Deploy fix only.
			const secret = await madeDocument(w, w.loose, "Secret");
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("[data-transcript]") !== null`);
			const owner = await machineOwner(w.page.server, context).then(({ person }) => person);
			const anna = { kind: "person", person: owner, name: "Anna" } as const;
			for (const step of ["start", "end", "settle"] as const) await shown(w, "s2", secret, anna, step);
			await browser.wait(`document.querySelector("[data-things-shown-unavailable]") !== null`);
			const unavailable = await browser.evaluate<string>(
				`document.querySelector("[data-things-shown-unavailable]").textContent`,
			);
			assert.ok(unavailable.includes("Showed something") && unavailable.includes("Not available"), unavailable);
			assert.equal(await browser.evaluate(`document.querySelector("[data-things-shown-open]") === null`), true);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
