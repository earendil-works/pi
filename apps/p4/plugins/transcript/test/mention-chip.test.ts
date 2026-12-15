// A mention's chip (`mention-chip.tsx`; ERNDL-1496 review round 1: the user's must 14, Astra's must 11 and should 6),
// phone and desktop, a world per case: a sent chip that opens what it names shows its whole label, a person's (`@Leo`,
// Elanor's `Mention`) and a thing's (the generic chip), never cut to `@…`; the message's text, as copied, is the said
// text (`@Card`, not `Card`); on a desktop a sent chip drags as its mention, its address the text for other targets,
// and the chips' one tooltip says what a hovered chip names. In the composer, phone and desktop in both schemes, a
// person's or an agent's chip, short (`pi`) or long, shows its whole label and fills its place in the field, no gap
// after it, and still does once sent. On a desktop, as Chromium's accessibility tree names them, a sent person's chip
// is named by its words, then what it is, and a thing's by its label and what it is. On page stand-ins
// (`mention-chip.stand-ins.test.tsx`): the generic chip's name, what a person's chip is no part of the message's text,
// and a mention typed after `> ` drawn as its chip in the quote (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import {
	closing,
	MENTION_LOOKS,
	type MentionLook,
	type MentionsWorld,
	mentionsWorld,
	pick,
} from "../../../test/mentions-world.ts";

const PERSON = '[data-transcript-user] [data-mention-type="pi.mentions.party"]';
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

/** The accessible names of the page's links, as Chromium's accessibility tree has them. */
async function linkNames(w: MentionsWorld): Promise<readonly (string | undefined)[]> {
	// DevTools' answer, its shape as the protocol documents it.
	const tree = (await w.world.page.browser.call("Accessibility.getFullAXTree")) as {
		readonly nodes: readonly {
			readonly role?: { readonly value: string };
			readonly name?: { readonly value: string };
		}[];
	};
	return tree.nodes.filter((node) => node.role?.value === "link").map((node) => node.name?.value);
}

describe("a mention's chip", { skip: BROWSER_SKIP }, () => {
	for (const look of MENTION_LOOKS) {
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

			// Astra, ERNDL-1496 review round 1 (must 11): Copy of a generic chip gave `Card`, not `@Card`.
			it("copies as the said text", async () => {
				await sendBoth(w);
				const b = w.world.page.browser;
				// Browser-wide: it names the page's context, else the grant goes to Chromium's default one.
				await b.call("Browser.grantPermissions", {
					browserContextId: b.context,
					origin: new URL(await b.evaluate<string>("location.href")).origin,
					permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
				});
				// The clipboard is Chromium's, shared by every page of the test process: emptied first, so another look's
				// copy left there can't pass for this one's.
				await b.evaluate(`navigator.clipboard.writeText("")`);
				await b.evaluate(`(() => {
					const range = document.createRange();
					range.selectNodeContents(document.querySelector("[data-transcript-user] p"));
					getSelection().removeAllRanges();
					getSelection().addRange(range);
				})()`);
				// Copied as a person copies (the editing command a Ctrl+C sends): what the copy leaves out, Selection's
				// text keeps (the words said after a chip for screen readers, not selectable).
				const key = { key: "c", code: "KeyC", windowsVirtualKeyCode: 67, modifiers: 2, commands: ["copy"] };
				await b.call("Input.dispatchKeyEvent", { type: "keyDown", ...key });
				await b.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
				const copied = await b.evaluate<string>("navigator.clipboard.readText()");
				// Elanor's chips are flex boxes, which a copy sets apart with line breaks: the words are the said text's.
				assert.equal(copied.replace(/\s+/g, " ").trim(), "@Leo and @Card", "the said text's words");
				// Chips stay selectable: a copy leaves out what can't be selected.
				const selects = await w.world.page.browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-transcript-user] [data-mention-open]")].map((chip) => getComputedStyle(chip).userSelect)`,
				);
				assert.deepEqual(selects, ["text", "text"]);
			});

			if (!look.viewport.phone)
				it("drags as its mention, the address it opens as the text for other targets", async () => {
					await sendBoth(w);
					const dragged = await w.world.page.browser.evaluate<{
						readonly mentions: string;
						readonly text: string;
						readonly href: string;
					}>(`(() => {
						const data = new DataTransfer();
						const chip = document.querySelector(${JSON.stringify(CARD)}).closest("[data-mention-open]");
						chip.dispatchEvent(new DragEvent("dragstart", { dataTransfer: data, bubbles: true, cancelable: true }));
						return { mentions: data.getData("application/x-pi-mentions+json"), text: data.getData("text/plain"), href: chip.href };
					})()`);
					const { origin, mentions } = JSON.parse(dragged.mentions) as {
						readonly origin: string;
						readonly mentions: readonly { readonly type: string; readonly label: string }[];
					};
					assert.equal(origin, new URL(dragged.href).origin);
					assert.deepEqual(
						mentions.map(({ type, label }) => ({ type, label })),
						[{ type: "p4-test-mention-kind.card", label: "Card" }],
					);
					assert.equal(dragged.text, dragged.href, "the chip's address");
				});

			if (!look.viewport.phone)
				it("is named by its words, then what it is, as a screen reader hears it", async () => {
					await sendBoth(w);
					// A person's chip (the party type's own): what it is is generated text, which Chromium sets off with a
					// space, a box of its own. The generic chip's name is set whole.
					const names = (await linkNames(w)).map((name) => name?.replaceAll(" ,", ","));
					assert.ok(names.includes("@Leo, person"), JSON.stringify(names));
					assert.ok(names.includes("@Card, Cards"), JSON.stringify(names));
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

/** Every width in every scheme. */
const EVERY_LOOK: readonly MentionLook[] = [
	{ name: "phone", viewport: PHONE, scheme: "light" },
	{ name: "phone", viewport: PHONE, scheme: "dark" },
	{ name: "desktop", viewport: DESKTOP, scheme: "light" },
	{ name: "desktop", viewport: DESKTOP, scheme: "dark" },
];

/** A long person's name: past a short chip's width, short of the field's. */
const LONG = "Mitsuhiko Ronacher";

/**
 * How each mention chip in the composer's field draws: its label, whether it shows whole (no ellipsis), and the gap
 * between the chip and the end of the place the field keeps for it (Elanor's chip content).
 */
const composerChips = (w: MentionsWorld) =>
	w.world.page.browser.evaluate<{ readonly label: string; readonly whole: boolean; readonly gap: number }[]>(`(() =>
		[...document.querySelectorAll("[data-message] [data-chip-content]")].map((place) => {
			const chip = place.querySelector("[data-mention]");
			const text = chip.querySelector("*") ?? chip;
			return {
				label: chip.textContent,
				whole: text.scrollWidth <= text.clientWidth,
				gap: place.getBoundingClientRect().right - chip.getBoundingClientRect().right,
			};
		}))()`);

// The owner, live: in the composer `@pi` drew as `@.` and `@mitsuhiko` as `@Mits…`, with space after the chip.
describe("a person's or an agent's chip in the composer", { skip: BROWSER_SKIP }, () => {
	for (const look of EVERY_LOOK) {
		describe(`${look.name}, ${look.scheme}`, () => {
			let w: MentionsWorld;
			beforeEach(async () => {
				w = await mentionsWorld(look);
				await w.world.person(LONG, w.world.team);
			});
			afterEach(() => closing(w));

			it("shows its whole label, short or long, with no gap after it, and still does once sent", async () => {
				const browser = w.world.page.browser;
				await w.show();
				await browser.type("[data-message]", "@p");
				await pick(w.world, "pi");
				await browser.call("Input.insertText", { text: "@Mits" });
				await pick(w.world, LONG);
				await browser.wait(
					`document.querySelectorAll("[data-message] [data-chip-content] [data-mention]").length === 2`,
				);
				const chips = await composerChips(w);
				assert.deepEqual(
					chips.map(({ label }) => label),
					["@pi", `@${LONG}`],
				);
				for (const { label, whole, gap } of chips) {
					assert.ok(whole, `${label} shows whole in the composer`);
					assert.ok(gap < 1, `${label} fills its place: a gap of ${gap} px after it`);
				}
				await browser.click("[data-composer-send]");
				await browser.wait(`document.querySelectorAll('${PERSON}').length === 2`);
				const sent = await browser.evaluate<boolean[]>(
					`[...document.querySelectorAll('${PERSON}')].map((chip) => { const text = chip.querySelector("*") ?? chip; return text.scrollWidth <= text.clientWidth; })`,
				);
				assert.deepEqual(sent, [true, true], "whole once sent");
			});
		});
	}
});
