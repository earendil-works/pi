// An answer's mentions drawn (`answer-chips.tsx`), phone and desktop, a world per case (`mentions-world.ts`):
// `@` and a person's name of the session is that person's chip; a code span holding a
// mention the conversation's input carries is that mention's chip; words naming nobody stay words; while an answer
// streams, its block still being written shows its mentions as written, and a settled block as chips; two chips in
// one line of a tight list's item stand on that line (Prose's flow spacing spares no button).
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { closing, MENTION_LOOKS, type MentionsWorld, mentionsWorld, pick } from "../../../test/mentions-world.ts";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";

/** A person's chip in a finished answer. */
const PERSON = '[data-transcript-answer="final"] [data-mention-type="pi.mentions.party"]';

/** The card's chip in a finished answer. */
const CARD = '[data-transcript-answer="final"] [data-mention-type="p4-test-mention-kind.card"]';

/** An answer still being written. */
const NOTE = '[data-transcript-answer="note"]';

/** Writes an answer of `text` in one piece through the probe, committed unless `commit` says otherwise. */
async function answer(w: MentionsWorld, text: string, options: { readonly commit?: boolean } = {}): Promise<void> {
	await w.world.page.server.host.root(
		async (ctx) =>
			(await ctx.get(TranscriptProbe, { session: w.session })).stream(
				{ text, deltas: 1, commit: options.commit ?? true },
				ctx,
			),
		context,
	);
}

/** The text of every element `selector` matches, in order. */
function texts(w: MentionsWorld, selector: string): Promise<string[]> {
	return w.world.page.browser.evaluate<string[]>(
		`[...document.querySelectorAll(${JSON.stringify(selector)})].map((element) => element.textContent)`,
	);
}

describe("an answer's mentions", { skip: BROWSER_SKIP }, () => {
	for (const look of MENTION_LOOKS) {
		describe(`${look.name}, ${look.scheme}`, () => {
			let w: MentionsWorld;
			beforeEach(async () => {
				w = await mentionsWorld(look);
			});
			afterEach(() => closing(w));

			it("show a person of the session named with @ as their chip; words naming nobody stay words", async () => {
				await w.show();
				await answer(w, "Ask @Leo about it, not @Nobody.");
				await w.world.shows(PERSON);
				assert.deepEqual(await texts(w, PERSON), ["@Leo"]);
				assert.match(
					await w.world.page.browser.text('[data-transcript-answer="final"]'),
					/not @Nobody\./,
					"an unknown name stays words",
				);
			});

			it("show a code span holding a mention the conversation's input carries as its chip", async () => {
				await w.show();
				await w.world.page.browser.type("[data-message]", "@Car");
				await pick(w.world, "Card");
				await w.world.page.browser.click("[data-composer-send]");
				await w.world.shows('[data-transcript-user] [data-mention-type="p4-test-mention-kind.card"]');
				await answer(w, "`@Card` is done.");
				await w.world.shows(CARD);
				assert.deepEqual(await texts(w, CARD), ["@Card"]);
			});

			it("stand two to a line in a tight list's item", async () => {
				await w.show();
				await answer(w, "- Ask @Leo, then @Anna.\n- Done.");
				await w.world.shows(PERSON);
				const tops = await w.world.page.browser.evaluate<number[]>(
					`[...document.querySelectorAll(${JSON.stringify(`${PERSON}`)})].map((chip) => chip.getBoundingClientRect().top)`,
				);
				assert.equal(tops.length, 2);
				assert.equal(tops[0], tops[1], "both chips on the item's one line");
			});

			it("show the block still being written as written, a settled one's as chips", async () => {
				await w.show();
				// The open block goes on past the mention: Elanor's Markdown holds back a mention still being typed at the
				// very end of a text being written (`@Leo`, `@Leo.`), so it shows, as written, once a word follows.
				await answer(w, "Ask @Leo.\n\nThen @Leo now", { commit: false });
				const settled = `${NOTE} [data-mention-type="pi.mentions.party"]`;
				await w.world.shows(settled);
				assert.deepEqual(await texts(w, settled), ["@Leo"], "only the settled block's");
				assert.match(await w.world.page.browser.text(NOTE), /Then @Leo now$/);
			});
		});
	}
});
