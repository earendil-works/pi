// The subagents on the page (target §9 "Subagents"; ERNDL-1428), at both widths, in the session's own view and in the
// coding app's frame: the bar above the main conversation's composer with how many subagents there are; its list (a
// popover on a desktop, a sheet on a phone) with Main and the subagent; a row opens the subagent's transcript in place
// of the main one (`~c/<conversation>`, one history step: Back returns to the main one) under its header (‹, the
// session › the subagent); its report in the main transcript folded to one line that a press unfolds, the main agent's
// message to it unfolded in its own transcript; its composer names it; the frame keeps it in the transcript pane beside
// another view, and its Files opens the area's Files pane at its folder (one step, Back returns); only the main
// conversation's answers mark the session read. What a subagent's row and header say in its states: `states.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	type ConversationKey,
	BACKGROUND_CONTEXT as context,
	ReadAt,
	type SessionId,
	until,
	Workspace,
} from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS, type Viewport } from "@earendil-works/p4/v1/testing";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { within } from "../../../test/until.ts";
import { type CodingWorld, codingWorld } from "../../coding/test/world.ts";
import { ANSWER, HOSTS, shown, subagent } from "./page-world.ts";

/** Waits until the signed-in person's stored read mark on Deploy fix is `value` (their row in p3's children). */
function readMarkIs(w: CodingWorld, value: number): Promise<void> {
	return w.page.server.host.root(
		async (ctx) => {
			const p3 = await ctx.get(Workspace, { workspace: w.p3 });
			await until(
				p3.children,
				(list) =>
					list?.rows.some(
						(row) =>
							row.workspace === w.deployFix &&
							row.presence.kind === "present" &&
							row.presence.marks[ReadAt.name] === value,
					) === true,
				within(`the read mark at ${value}`, ctx),
			);
		},
		context,
		{ principal: { kind: "person", person: w.page.as.person, name: w.page.as.name } },
	);
}

/** Appends an answer at `at` to `conversation` of `session` (the main one without). */
function answer(w: CodingWorld, session: SessionId, at: number, conversation?: ConversationKey): Promise<void> {
	return w.page.server.host.root(async (ctx) => {
		await (await ctx.get(TranscriptAnswer, { session })).answer(
			{ text: `An answer at ${at}.`, at, ...(conversation === undefined ? {} : { conversation }) },
			ctx,
		);
	}, context);
}

describe("subagents on the page", { skip: BROWSER_SKIP }, () => {
	for (const host of HOSTS)
		for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
			it(`lists them, opens one in place and back, folds their reports (${host.name}, ${viewport.phone ? "phone" : "desktop"})`, async () => {
				const w = await codingWorld(viewport, viewport.phone ? "dark" : "light", "owner", [ANSWER]);
				try {
					const { browser } = w.page;
					await w.page.open(host.address(w, ""));
					await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
					const reviewer = await subagent(w, w.deployFix, "reviewer");
					// The bar: one subagent, none running.
					await browser.wait(shown(`${host.root} [data-subagents-bar]`));
					assert.equal(
						await browser.evaluate(`document.querySelector("[data-subagents-count]").dataset.subagentsCount`),
						"1",
					);
					// The report, folded to one line: its sender, what it is, its first line; a press unfolds it.
					await browser.wait(shown(`${host.root} [data-transcript-folded="answered"] [data-transcript-fold]`));
					assert.match(
						await browser.evaluate<string>(
							`document.querySelector("${host.root} [data-transcript-folded] [data-transcript-fold]").textContent`,
						),
						/reviewer.*answered.*Found 3 issues in auth\.ts\./,
					);
					assert.equal(
						await browser.evaluate(`document.body.textContent.includes("The token refresh races.")`),
						false,
					);
					await browser.screenshot(
						`${SHOTS}/subagents-folded-${host.root === HOSTS[0]!.root ? "view" : "frame"}-${viewport.phone ? "phone" : "desktop"}.png`,
					);
					await browser.click(`${host.root} [data-transcript-folded] [data-transcript-fold]`);
					await browser.wait(
						`[...document.querySelectorAll("${host.root} [data-transcript-folded] [data-transcript-user]")].some((e) => e.textContent.includes("The token refresh races."))`,
					);
					// The list: Main and the subagent; its row opens its transcript in place, one step.
					const before = (await browser.history()).index;
					await browser.click(`${host.root} [data-subagents-bar]`);
					await browser.wait(shown(`[data-subagents-list] [data-subagents-row="main"]`));
					await browser.wait(shown(`[data-subagents-list] [data-subagents-row="reviewer"]`));
					await browser.wait(
						`document.querySelector('[data-subagents-list] [data-subagents-row="reviewer"]').textContent.includes("answered")`,
					);
					const look = `${host.root === HOSTS[0]!.root ? "view" : "frame"}-${viewport.phone ? "phone" : "desktop"}`;
					await browser.screenshot(`${SHOTS}/subagents-list-${look}.png`);
					await browser.click(`[data-subagents-list] [data-subagents-row="reviewer"] button`);
					await browser.wait(shown(`${host.root} [data-subagent-header="${reviewer}"]`));
					await browser.wait(`location.pathname.endsWith("/-/~c/${reviewer}")`);
					assert.equal(
						await browser.evaluate(`document.querySelector("[data-subagent-name]").textContent`),
						"reviewer",
					);
					await browser.wait(
						`document.querySelector("${host.root} [data-transcript]")?.textContent.includes("Found 3 issues in auth.ts.")`,
					);
					await browser.screenshot(`${SHOTS}/subagents-transcript-${look}.png`);
					assert.ok(
						await browser.evaluate(
							`document.querySelector("${host.root} [data-composer]").outerHTML.includes("Message reviewer…")`,
						),
						"its composer names it",
					);
					// The main agent's message to it: its instructions, unfolded (its words there first, folded or not).
					await browser.wait(
						`document.querySelector("${host.root} [data-transcript]")?.textContent.includes("Review the diff in auth.ts")`,
					);
					assert.equal(
						await browser.evaluate(`document.querySelector("${host.root} [data-transcript-folded]") === null`),
						true,
						"its instructions, unfolded",
					);
					assert.equal(
						await browser.evaluate(`document.querySelector("${host.root} [data-subagents-bar]") === null`),
						true,
					);
					assert.equal((await browser.history()).index, before + 1);
					// Back: the main conversation again.
					await browser.back();
					await browser.wait(`document.querySelector("${host.root} [data-subagent-header]") === null`);
					await browser.wait(shown(`${host.root} [data-subagents-bar]`));
					// ‹ in its header goes back the same way.
					await w.page.open(host.address(w, `/-/~c/${reviewer}`));
					await browser.wait(shown(`${host.root} [data-subagent-back]`));
					await browser.click(`${host.root} [data-subagent-back]`);
					await browser.wait(`document.querySelector("${host.root} [data-subagent-header]") === null`);
					await browser.wait(`!location.pathname.includes("~c")`);
					assert.deepEqual(browser.errors, []);
					assert.deepEqual(w.page.server.errors, []);
				} finally {
					await w.close();
				}
			});

	it("keeps a subagent in the transcript pane beside another view (the coding app's frame, desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
		try {
			const { browser } = w.page;
			await w.page.open(HOSTS[1]!.address(w, ""));
			await browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
			const reviewer = await subagent(w, w.deployFix, "reviewer");
			await w.page.open(HOSTS[1]!.address(w, `/-/~c/${reviewer}`));
			await browser.wait(shown(`[data-coding-session] [data-subagent-header="${reviewer}"]`));
			// Another view takes the focus (a side entry's toggle): the transcript pane keeps the subagent.
			await browser.click(`[data-coding-side-toggle]`);
			await browser.wait(`location.pathname.includes("/-/~side/")`);
			await browser.wait(shown(`[data-coding-session] [data-subagent-header="${reviewer}"]`));
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
		it(`a subagent's Files opens the area's Files pane, one step (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", [ANSWER]);
			try {
				const { browser } = w.page;
				const host = HOSTS[1]!;
				await w.page.open(host.address(w, ""));
				await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
				const reviewer = await subagent(w, w.deployFix, "reviewer");
				await w.page.open(host.address(w, `/-/~c/${reviewer}`));
				await browser.wait(shown(`${host.root} [data-subagent-files]`));
				const before = (await browser.history()).index;
				await browser.click(`${host.root} [data-subagent-files]`);
				await browser.wait(`location.pathname.includes("/-/~side/pi.files.pane/")`);
				assert.equal((await browser.history()).index, before + 1, "one step");
				await browser.screenshot(`${SHOTS}/subagents-files-${viewport.phone ? "phone" : "desktop"}.png`);
				// Back: the subagent's transcript again.
				await browser.back();
				await browser.wait(`location.pathname.endsWith("/-/~c/${reviewer}")`);
				await browser.wait(shown(`${host.root} [data-subagent-header="${reviewer}"]`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

	for (const host of HOSTS)
		it(`only the main conversation's answers mark the session read, never a subagent's (${host.name})`, async () => {
			const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
			try {
				const { browser } = w.page;
				await w.page.open(host.address(w, ""));
				await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
				await answer(w, w.deployFix, 1000);
				await readMarkIs(w, 1000);
				const reviewer = await subagent(w, w.deployFix, "reviewer");
				// The subagent's newer answer, shown in its transcript.
				await answer(w, w.deployFix, 5000, reviewer);
				await w.page.open(host.address(w, `/-/~c/${reviewer}`));
				await browser.wait(
					`document.querySelector("${host.root} [data-transcript]")?.textContent.includes("An answer at 5000.")`,
				);
				// Back on the main conversation, its next answer is the mark: had the subagent's been written, the mark
				// (which only rises) would have stayed at 5000.
				await browser.back();
				await browser.wait(`document.querySelector("${host.root} [data-subagent-header]") === null`);
				await answer(w, w.deployFix, 2000);
				await readMarkIs(w, 2000);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
});
