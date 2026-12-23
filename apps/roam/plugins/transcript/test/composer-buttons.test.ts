// The composer's buttons (`composer-buttons.tsx`, ERNDL-1430; review round 1: Astra's and Opus's should 7, musts 13),
// phone and desktop, a world per case: a press on a button in the row below leaves the focus and the caret in the
// field, and so does a pick in a phone's More, which closes it, and a press beside its buttons. In component tests
// (`composer-buttons.component.test.tsx`): the buttons in plugin order across plugins, a phone's More, and a composer
// where no session is (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { closing, fieldReads, MENTION_LOOKS, type MentionsWorld, mentionsWorld } from "../../../test/mentions-world.ts";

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
					// A press beside its buttons (the popup's padding) takes no focus either.
					const corner = await browser.evaluate<{ x: number; y: number }>(
						`(({ left, top }) => ({ x: left + 2, y: top + 2 }))(document.querySelector("[data-composer-more-popup]").getBoundingClientRect())`,
					);
					for (const type of ["mousePressed", "mouseReleased"] as const)
						await browser.call("Input.dispatchMouseEvent", { type, ...corner, button: "left", clickCount: 1 });
					assert.equal(
						await browser.evaluate<boolean>(FIELD_FOCUSED),
						true,
						"a press beside More's buttons keeps the focus",
					);
					await browser.click('[data-composer-more-popup] [data-probe-button="footer-c"]');
					await fieldReads(w.world, "hello c");
					await browser.wait(`document.querySelector("[data-composer-more-popup]") === null`);
					assert.equal(await browser.evaluate<boolean>(FIELD_FOCUSED), true, "the field keeps the focus");
					await browser.call("Input.insertText", { text: "next" });
					await fieldReads(w.world, "hello c next");
				});
		});
	}
});
