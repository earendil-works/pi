// An answer's mentions drawn (`answer-chips.tsx`) in a browser, phone and desktop, a world per case
// (`mentions-world.ts`): two chips in one line of a tight list's item stand on that line (Prose's flow spacing spares
// no button). In component tests (`answer-chips.component.test.tsx`): a person's chip, words naming nobody, a code
// span's chip from the input's mention, the block still being written (ERNDL-1768).
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { closing, MENTION_LOOKS, type MentionsWorld, mentionsWorld } from "../../../test/mentions-world.ts";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";

/** A person's chip in a finished answer. */
const PERSON = '[data-transcript-answer="final"] [data-mention-type="pi.mentions.party"]';

/** Writes an answer of `text` in one piece through the probe. */
async function answer(w: MentionsWorld, text: string): Promise<void> {
	await w.world.page.server.host.root(
		async (ctx) => (await ctx.get(TranscriptProbe, { session: w.session })).stream({ text, deltas: 1 }, ctx),
		context,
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
		});
	}
});
