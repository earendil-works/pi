// A source's search that answers late (`mention-search.ts`, `useMentionSearch`; ERNDL-710 path completion review),
// phone and desktop, on the mention probe's slow source: a refused search says why in the list (the refusal's words),
// never "Nothing found". Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import { afterEach, beforeEach, describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { closing, MENTION_LOOKS, type MentionsWorld, mentionsWorld } from "../../../test/mentions-world.ts";

describe("a source's search", { skip: BROWSER_SKIP }, () => {
	for (const look of MENTION_LOOKS) {
		describe(`${look.name}, ${look.scheme}`, () => {
			let w: MentionsWorld;
			beforeEach(async () => {
				w = await mentionsWorld(look);
			});
			afterEach(() => closing(w));

			// Opus: a failed search read as "Nothing found".
			it("refused, says why in the list, not Nothing found", async () => {
				const browser = w.world.page.browser;
				await w.show();
				await browser.type("[data-message]", "@yy");
				await browser.wait(`window.probeSearches?.yy !== undefined`);
				await browser.evaluate(`window.probeSearches.yy.refuse("the plans are away")`);
				await browser.wait(
					`document.querySelector("[data-suggestions]")?.textContent.includes("the plans are away") === true`,
				);
				await browser.escape();
			});
		});
	}
});
