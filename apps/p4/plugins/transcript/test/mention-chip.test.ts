// A mention's chip (`mention-chip.tsx`; ERNDL-1496 review round 1: the user's must 14, Astra's must 11 and should 6),
// phone and desktop, a world per case: a sent chip that opens what it names shows its whole label, a person's (`@Leo`,
// Elanor's `Mention`) and a thing's (the generic chip), never cut to `@…`; it is a button named by the said words and
// what it is; the message's text, as copied, is the said text (`@Card`, not `Card`); a mention typed after `> ` is
// drawn as its chip in the quote; on a desktop the chips' one tooltip says what a hovered chip names.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { closing, LOOKS, type MentionsWorld, mentionsWorld, pick } from "./mentions-world.ts";

const PERSON = '[data-transcript-user] [data-mention-type="p4.mentions.party"]';
const CARD = '[data-transcript-user] [data-mention-type="p4-test-mention-kind.card"]';

/** Sends "@Leo and @Card" from the composer, both picked; waits for both chips in the message. */
async function sendBoth(w: MentionsWorld): Promise<void> {
	const browser = w.world.page.browser;
	await w.show();
	await browser.type("[data-message]", "@Le");
	await pick(w.world, "Leo");
	await browser.call("Input.insertText", { text: "and @Car" });
	await pick(w.world, "Card");
	await browser.click("[data-composer-send]");
	await w.world.shows(PERSON);
	await w.world.shows(CARD);
}

/**
 * Whether every text the chip `selector` matches shows is shown whole: no text inside it reaches past an element that
 * cuts what overflows it (an ellipsis); text drawn only for copying and screen readers (clipped on purpose) aside.
 */
const shownWhole = (w: MentionsWorld, selector: string) =>
	w.world.page.browser.evaluate<{ readonly whole: boolean; readonly cut: string }>(`(() => {
		const chip = document.querySelector(${JSON.stringify(selector)});
		const cut = [];
		const walker = document.createTreeWalker(chip, NodeFilter.SHOW_TEXT);
		for (let text = walker.nextNode(); text !== null; text = walker.nextNode()) {
			if (getComputedStyle(text.parentElement).clipPath !== "none") continue;
			const range = document.createRange();
			range.selectNodeContents(text);
			const drawn = range.getBoundingClientRect();
			for (let box = text.parentElement; box !== null && box !== chip.parentElement; box = box.parentElement) {
				if (getComputedStyle(box).overflowX === "visible") continue;
				const edge = box.getBoundingClientRect();
				if (drawn.right > edge.right + 0.5) cut.push(text.data + " past " + box.className + " by " + (drawn.right - edge.right));
			}
		}
		return { whole: cut.length === 0, cut: cut.join("; ") };
	})()`);

describe("a mention's chip", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		describe(`${look.name}, ${look.scheme}`, () => {
			let w: MentionsWorld;
			beforeEach(async () => {
				w = await mentionsWorld(look);
			});
			afterEach(() => closing(w));

			// The user, ERNDL-1496 review round 1 (must 14): a sent `@Leo` drew as `@…`, its chip about 42 px wide.
			it("in a sent message shows its whole label: a person's and a thing's", async () => {
				await sendBoth(w);
				for (const chip of [PERSON, CARD]) {
					const { whole, cut } = await shownWhole(w, chip);
					assert.ok(whole, `${chip} cut: ${cut}`);
				}
				assert.equal(await w.world.page.browser.text(PERSON), "@Leo");
			});

			it("that opens what it names is a button named by the said words and what it is", async () => {
				await sendBoth(w);
				const names = await w.world.page.browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-transcript-user] [data-mention-open]")].map((button) => button.getAttribute("aria-label"))`,
				);
				assert.deepEqual(names, ["@Leo, person", "@Card, Cards"]);
			});

			// Astra, ERNDL-1496 review round 1 (must 11): Copy of a generic chip gave `Card`, not `@Card`.
			it("copies as the said text", async () => {
				await sendBoth(w);
				const copied = await w.world.page.browser.evaluate<string>(`(() => {
					const said = document.querySelector("[data-transcript-user] p");
					const range = document.createRange();
					range.selectNodeContents(said);
					getSelection().removeAllRanges();
					getSelection().addRange(range);
					return getSelection().toString();
				})()`);
				// Elanor's chips are flex boxes, which a copy sets apart with line breaks: the words are the said text's.
				assert.equal(copied.replace(/\s+/g, " ").trim(), "@Leo and @Card", "the said text's words");
			});

			// Astra, ERNDL-1496 review round 1 (must 11): `> ` and a chip stored a mention but drew plain quoted words.
			it("typed after `> ` shows as its chip in the quote", async () => {
				const browser = w.world.page.browser;
				await w.show();
				await browser.type("[data-message]", "> @Le");
				await pick(w.world, "Leo");
				await browser.click("[data-composer-send]");
				await w.world.shows(`[data-transcript-quoted] [data-mention-type="p4.mentions.party"]`);
			});

			if (!look.viewport.phone)
				it("shares the chips' one tooltip: a hovered chip says what it names", async () => {
					const browser = w.world.page.browser;
					await sendBoth(w);
					const box = await browser.box(PERSON);
					await browser.call("Input.dispatchMouseEvent", {
						type: "mouseMoved",
						x: box.x + box.width / 2,
						y: box.y + box.height / 2,
					});
					await browser.wait(
						`[...document.querySelectorAll("[role=tooltip], [data-side]")].some((element) => element.textContent === "Leo · person")`,
					);
				});
		});
	}
});
