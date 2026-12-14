// The agents' `open` on a session's page (ERNDL-1314), on the coding world at the phone's width (400 px) and a
// desktop's (1300 px): a script calling `open` for the reader (written as Durable writes it, step by step, by
// `test/plugins/transcript-answer`) shows its card as a row of its own after the script's, while it runs and once it
// settled (a file card: "Plan", "shown to Anna", Open), at the same row; a guest of the session, not let in on a
// notebook made in another session, sees "Showed something", "Not available" and no Open; one made above the session
// (coming down to it) is shown to them, and Open shows it in the session's area; one hidden in the session opens for
// the owner from its home, where they read it (a hidden row is no way in). Things · N in the session's
// header counts the session's things but its fixed parts (its agent thing; `session-things-rows.test.ts` for another
// kind's) and lists them as Settings does, a popover on a desktop and a sheet on a phone; Settings, its own
// path, lists a place's fixed part of another kind (a crew's badge, `test/plugins/fixed-probe`). Shots of each, looked
// at.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type KindName, type ThingId, type WorkspaceId } from "@earendil-works/p4/v1";
import type { InputAuthor } from "@earendil-works/p4/v1/harness";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import {
	BROWSER_SKIP,
	DESKTOP,
	owner as machineOwner,
	PHONE,
	SHOTS,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { BY } from "../../../test/things/kind-server.ts";

/** Writes a script's `open` call into the session's conversation. */
const ANSWER = "test/plugins/transcript-answer";

/** The looks: a phone's width and a desktop's. */
const LOOKS: readonly { readonly name: string; readonly viewport: Viewport }[] = [
	{ name: "400", viewport: PHONE },
	{ name: "1300", viewport: DESKTOP },
];

/** A notebook named `name` living in `workspace`, made by the test. */
function notebook(w: CodingWorld, workspace: WorkspaceId, name: string): Promise<ThingId> {
	return w.store(
		(store, ctx) => store.make({ kind: NotesKind.name, workspace, name, input: {}, by: BY }, ctx) as Promise<ThingId>,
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
		it("shows the card after the script, live and settled at the same row, with Open", async () => {
			const w = await codingWorld(viewport, "light", "owner", [ANSWER]);
			try {
				const { browser } = w.page;
				const plan = await notebook(w, w.deployFix, "Plan");
				await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
				await browser.wait(`document.querySelector("[data-transcript]") !== null`);
				const anna = { kind: "person", person: w.page.as.person, name: "Anna" } as const;
				await shown(w, "s1", plan, anna, "start");
				// Running: the live row, its card not drawn until the call is done.
				await browser.wait(`document.querySelector("[data-transcript-shown]") !== null`);
				await shown(w, "s1", plan, anna, "end");
				const card = `document.querySelector("[data-things-shown='${plan}']")`;
				await browser.wait(
					`${card}?.textContent.includes("shown to Anna") === true && ${card}.textContent.startsWith("Plan")`,
				);
				await browser.wait(`${card}.querySelector("[data-things-shown-open]") !== null`);
				const row = await browser.evaluate(`${card}.closest("[data-row-key]")?.dataset.rowKey ?? ""`);
				await shown(w, "s1", plan, anna, "settle");
				// Settled: the same row, named from its arguments and its turn's author.
				await browser.wait(
					`document.querySelector("[data-transcript-shown]")?.closest("[data-row-key]")?.dataset.rowKey === ${JSON.stringify(row)} && ${card}?.textContent.includes("shown to Anna") === true && ${card}.textContent.startsWith("Plan")`,
				);
				await browser.screenshot(join(SHOTS, `open-card-${name}.png`));
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("names nothing to a reader not let in on the thing", async () => {
			const w = await codingWorld(viewport, "light", "guest", [ANSWER]);
			try {
				const { browser } = w.page;
				// Made in Loose ends, beside p3: Kim is a guest of Deploy fix only.
				const secret = await notebook(w, w.loose, "Secret");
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

		it("shows a guest of the session a thing coming down from above, and Open shows it in the session's area", async () => {
			const w = await codingWorld(viewport, "light", "guest", [ANSWER]);
			try {
				const { browser } = w.page;
				// Made in p3, Deploy fix's parent: Kim, a guest of Deploy fix only, has no role there, and sees it come down.
				const plan = await notebook(w, w.p3, "Plan");
				await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
				await browser.wait(`document.querySelector("[data-transcript]") !== null`);
				const owner = await machineOwner(w.page.server, context).then(({ person }) => person);
				const anna = { kind: "person", person: owner, name: "Anna" } as const;
				for (const step of ["start", "end", "settle"] as const) await shown(w, "s3", plan, anna, step);
				const card = `document.querySelector("[data-things-shown='${plan}']")`;
				await browser.wait(`${card}?.textContent.startsWith("Plan") === true`);
				await browser.click(`[data-things-shown='${plan}'] [data-things-shown-open]`);
				// The notebook's own view (Kim reads it: no add box), drawn in the area, not "Not available".
				await browser.wait(
					`[...document.querySelectorAll("[data-coding-view]")].some((view) => view.textContent.includes("No notes yet.") && view.checkVisibility())`,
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
				const plan = await notebook(w, w.p3, "Plan");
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
					`[...document.querySelectorAll("[data-coding-view]")].some((view) => view.textContent.includes("No notes yet.") && view.checkVisibility())`,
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

		it("lists a place's fixed part of another kind in Settings (Things · N leaves fixed parts out)", async () => {
			const w = await codingWorld(viewport, "light", "owner", ["test/plugins/fixed-probe"]);
			try {
				const { browser } = w.page;
				// A crew starts with its fixed badge (`test/plugins/fixed-probe`).
				const crew = await w.store((store, ctx) =>
					store.makeWorkspace(
						{ kind: "p4-test-fixed-probe.crew" as KindName, workspace: w.pi, name: "Crew", input: {}, by: BY },
						ctx,
					),
				);
				await w.page.open(pathTo([w.pi, crew], "/-/~settings?app=pi.coding.app"));
				await browser.wait(
					`[...document.querySelectorAll("[data-things-list] [data-things-row]")].some((row) => row.textContent.includes("Badge"))`,
				);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("counts and lists the session's things in Things · N", async () => {
			const w = await codingWorld(viewport, "light", "owner", [ANSWER]);
			try {
				const { browser } = w.page;
				await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
				await browser.wait(`document.querySelector("[data-coding-session-header]") !== null`);
				// None yet (the session's agent thing doesn't count): no button.
				assert.equal(await browser.evaluate(`document.querySelector("[data-coding-things]") === null`), true);
				const plan = await notebook(w, w.deployFix, "Plan");
				await notebook(w, w.deployFix, "Notes two");
				await browser.wait(`document.querySelector("[data-coding-things]")?.textContent === "Things · 2"`);
				await browser.click("[data-coding-things]");
				// Two notebooks: one row "Notebooks 2" as Settings groups them, folding open in place to both.
				await browser.wait(`document.querySelector("[data-coding-things-list] [data-things-kind-group]") !== null`);
				await browser.settled("[data-coding-things-popup], [data-coding-things-list]");
				await browser.screenshot(join(SHOTS, `open-things-${name}.png`));
				await browser.click("[data-coding-things-list] [data-things-kind-group]");
				await browser.wait(
					`document.querySelector("[data-coding-things-list] [data-things-kind-item='${plan}']") !== null`,
				);
				await browser.settled("[data-coding-things-list]");
				await browser.screenshot(join(SHOTS, `open-things-kind-${name}.png`));
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
