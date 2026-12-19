// The agents' `open` on a session's page (ERNDL-1314), on the coding world through the real World's grants: a script
// calling `open` (written as Durable writes it, step by step, by `test/plugins/transcript-answer`) of a thing made above
// the session (coming down to it) is shown to a guest of the session, and Open shows it in the session's area; one
// hidden in the session opens for the owner from its home, where they read it (a hidden row is no way in), both at the
// phone's width (400 px) and a desktop's (1300 px); a guest not let in on a document made in another session sees
// "Showed something", "Not available" and no Open (one run, a desktop's). The card's rows live and settled, Things · N
// and Settings' fixed parts on page stand-ins: `session-things.stand-ins.test.tsx` (ERNDL-1768).
// In Things here open things keep their icon and get a trailing checkmark. Long names fit on one line at both widths.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, type WorkspaceId } from "@earendil-works/p4/v1";
import type { InputAuthor } from "@earendil-works/p4/v1/harness";
import { DocumentKind } from "@earendil-works/p4/v1/markdown-documents";
import { BROWSER_SKIP, DESKTOP, owner as machineOwner, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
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
		it("keeps the kind icon and fits a trailing checkmark after long names in Things here", async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				const title = `Release-${"abcdefghij".repeat(18)}`;
				const long = await madeDocument(w, w.deployFix, title);
				const short = await madeDocument(w, w.deployFix, "Plan");
				await w.page.open(address([w.pi, w.p3, w.deployFix], ["~thing", long]));
				await browser.settled(`[data-coding-view='${thingPane(long)}']`);
				await press(w, "[data-coding-add]");
				if (viewport.phone) {
					await browser.settled("[role=dialog]:has([data-coding-things-here])");
					assert.equal((await browser.box("[data-coding-things-here]")).height, 48, "a phone choice row");
				}
				await press(w, "[data-coding-things-here]");
				const row = `[data-coding-add-thing='${long}']`;
				await browser.settled(row);
				const menu = await browser.box("[data-coding-add-menu]");
				if (!viewport.phone) assert.ok(menu.width < viewport.width / 2, "the menu stays compact");
				const item = await browser.box(row);
				if (viewport.phone) assert.equal(item.height, 48, "the same target inside Things here");
				const other = `[data-coding-add-thing='${short}']`;
				const closed = await browser.box(other);
				assert.equal(item.height, closed.height);
				const look = (selector: string, name: string) =>
					browser.evaluate<{
						label: { weight: string; color: string; start: number };
						trailing: boolean;
					}>(`(() => {
						const row = document.querySelector("${selector}");
						const label = [...row.querySelectorAll("span")].findLast(el => el.textContent === ${JSON.stringify(name)});
						const text = getComputedStyle(label);
						const box = label.getBoundingClientRect();
						const check = row.querySelector("[data-coding-open-thing]")?.getBoundingClientRect();
						return {
							label: { weight: text.fontWeight, color: text.color, start: box.x },
							trailing: !!check && check.width > 0 && check.left >= box.right && check.right <= row.getBoundingClientRect().right,
						};
					})()`);
				const openLook = await look(row, title);
				const closedLook = await look(other, "Plan");
				assert.deepEqual(openLook.label, closedLook.label, "same label position and styling");
				assert.ok(openLook.trailing && !closedLook.trailing, "only the open name has a trailing checkmark");
				assert.ok(
					await browser.evaluate(
						`document.querySelector("${row} svg").isEqualNode(document.querySelector("${other} svg"))`,
					),
					"both documents keep their leading icon",
				);
				const icon = await browser.box(`${row} svg`);
				const otherIcon = await browser.box(`${other} svg`);
				assert.equal(icon.x, otherIcon.x);
				assert.equal(icon.y - item.y, otherIcon.y - closed.y);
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
