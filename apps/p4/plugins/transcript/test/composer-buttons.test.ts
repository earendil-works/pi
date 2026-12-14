// The composer's buttons (`composer-buttons.tsx`, ERNDL-1430; review round 1: Astra's and Opus's should 7, musts 13),
// phone and desktop, a world per case: the buttons of a slot come in plugin order across plugins (two probe
// repositories); a desktop shows every one, a phone two and the rest in More, in order; a press on a button in the
// row below leaves the focus and the caret in the field, and so does a pick in a phone's More, which closes it; a
// composer where no session is takes the row below and the suggestions, not the buttons beside Send.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { closing, fieldReads, MENTION_LOOKS, type MentionsWorld, mentionsWorld } from "../../../test/mentions-world.ts";

/** The probe buttons of the row below the field, in the order the page shows them (`within`: inside that element). */
const footerButtons = (w: MentionsWorld, within = "[data-composer-footer]") =>
	w.world.page.browser.evaluate<string[]>(
		`[...document.querySelectorAll(${JSON.stringify(`${within} [data-probe-button^=footer]`)})].map((button) => button.dataset.probeButton)`,
	);

/** Whether the field has the focus. */
const FIELD_FOCUSED = `document.activeElement?.closest("[data-message]") !== null`;

describe("the composer's buttons", { skip: BROWSER_SKIP }, () => {
	for (const look of MENTION_LOOKS) {
		describe(`${look.name}, ${look.scheme}`, () => {
			let w: MentionsWorld;
			beforeEach(async () => {
				w = await mentionsWorld(look);
			});
			afterEach(() => closing(w));

			it(
				look.viewport.phone
					? "come in plugin order across plugins: two in the row, the rest in More, in order"
					: "come in plugin order across plugins, every one in the row",
				async () => {
					const browser = w.world.page.browser;
					await w.show();
					await w.world.shows('[data-probe-button="footer-a"]');
					if (!look.viewport.phone) {
						await w.world.shows('[data-probe-button="footer-z"]');
						assert.deepEqual(await footerButtons(w), ["footer-a", "footer-b", "footer-c", "footer-z"]);
						assert.equal(await w.world.gone("[data-composer-more]"), true);
						return;
					}
					assert.deepEqual(await footerButtons(w), ["footer-a", "footer-b"]);
					await browser.click("[data-composer-more]");
					await w.world.shows('[data-composer-more-popup] [data-probe-button="footer-z"]');
					assert.deepEqual(await footerButtons(w, "[data-composer-more-popup]"), ["footer-c", "footer-z"]);
					await browser.escape();
				},
			);

			it("a press on a button in the row below leaves the focus and the caret in the field", async () => {
				const browser = w.world.page.browser;
				await w.show();
				await browser.type("[data-message]", "hello");
				await browser.click('[data-probe-button="footer-a"]');
				await fieldReads(w.world, "hello a");
				assert.equal(await browser.evaluate<boolean>(FIELD_FOCUSED), true, "the field keeps the focus");
				// Typed at the caret, without a click to place it: it is where the insert left it.
				await browser.call("Input.insertText", { text: "next" });
				await fieldReads(w.world, "hello a next");
			});

			if (look.viewport.phone)
				it("a pick in More closes it and leaves the focus and the caret in the field", async () => {
					const browser = w.world.page.browser;
					await w.show();
					await browser.type("[data-message]", "hello");
					await browser.click("[data-composer-more]");
					await w.world.shows('[data-composer-more-popup] [data-probe-button="footer-c"]');
					await browser.settled('[data-composer-more-popup] [data-probe-button="footer-c"]');
					await browser.click('[data-composer-more-popup] [data-probe-button="footer-c"]');
					await fieldReads(w.world, "hello c");
					await browser.wait(`document.querySelector("[data-composer-more-popup]") === null`);
					assert.equal(await browser.evaluate<boolean>(FIELD_FOCUSED), true, "the field keeps the focus");
					await browser.call("Input.insertText", { text: "next" });
					await fieldReads(w.world, "hello c next");
				});

			it("a composer where no session is takes the row below and the suggestions, not the buttons beside Send", async () => {
				const browser = w.world.page.browser;
				await w.show("&controlled&noSession");
				await w.world.shows('[data-probe-button="footer-a"]');
				assert.equal(await w.world.gone('[data-probe-button="voice"]'), true, "no button beside Send");
				await browser.type("[data-message]", "@open");
				await w.world.shows('[data-suggestion="Open plan"]');
				await browser.escape();
			});
		});
	}
});
