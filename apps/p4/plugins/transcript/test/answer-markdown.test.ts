// An answer's Markdown (`answer-markdown.tsx`) in a browser, phone in light and desktop in dark, a world per case: the
// text of every part that holds text reads its mentions (a path the reader knows is its chip; one it doesn't, and the
// words of a link, stay as written); a label goes on past the name Elanor's Markdown reads, also into a paragraph's
// last two words; a link to a `file://` path is that path's chip, never a link; the answer's Copy gives its text as
// written, chips as their words; a table wider than the answer keeps its words whole (a path wraps only after a `/` or
// `-`) and scrolls sideways under its fade.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { answerWorld, LOOKS } from "../../../test/mentions-world.ts";
import { KnownPath } from "../../../test/plugins/answer-paths/contract.ts";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";

/** The chips of known paths in the finished answer. */
const PATHS = `[data-transcript-answer="final"] [data-mention-type="${KnownPath.name}"]`;

/** The chips of people in the finished answer. */
const PEOPLE = '[data-transcript-answer="final"] [data-mention-type="pi.mentions.party"]';

describe("an answer's Markdown", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		describe(`${look.name}, ${look.scheme}`, () => {
			let w: Awaited<ReturnType<typeof answerWorld>>;
			beforeEach(async () => {
				w = await answerWorld(look);
			});
			afterEach(async () => {
				try {
					assert.deepEqual(w.world.page.browser.errors, []);
				} finally {
					await w.world.close();
				}
			});

			/** Opens the session's transcript with answer `text`, finished. */
			async function answered(text: string): Promise<void> {
				await w.world.page.server.host.root(
					async (ctx) => (await ctx.get(TranscriptProbe, { session: w.session })).stream({ text, deltas: 1 }, ctx),
					context,
				);
				await w.world.page.open(`/probe?session=${w.session}`);
				await w.world.shows('[data-transcript-answer="final"]');
			}

			/** The text of every element `selector` matches, in order. */
			const texts = (selector: string) =>
				w.world.page.browser.evaluate<string[]>(
					`[...document.querySelectorAll(${JSON.stringify(selector)})].map((element) => element.textContent)`,
				);

			it("read the paths in every part holding text; an unknown one, a link's words stay as written", async () => {
				const parts = {
					heading: "# See /known/heading.md",
					paragraph: "In /known/paragraph.md, **/known/strong.md** *~/known/emphasis.md* ~~/known/struck.md~~",
					tags: ["sub", "sup", "u", "mark", "small"].map((tag) => `<${tag}>/known/${tag}.md</${tag}>`).join(" "),
					tight: "- /known/item.md\n- two",
					table: "| Path |\n| --- |\n| /known/cell.md |",
					quote: "> /known/quote.md",
					others: "Not /other/x.md, nor [the /known/link-words.md](https://example.com/a).",
				};
				await answered(Object.values(parts).join("\n\n"));
				const expected = [
					"heading",
					"paragraph",
					"strong",
					"emphasis",
					"struck",
					"sub",
					"sup",
					"u",
					"mark",
					"small",
					"item",
					"cell",
					"quote",
				].map((name) => `@${name === "emphasis" ? "~" : ""}/known/${name}.md`);
				await w.world.page.browser.wait(
					`document.querySelectorAll(${JSON.stringify(PATHS)}).length === ${expected.length}`,
				);
				assert.deepEqual(await texts(PATHS), expected);
				assert.match(
					await w.world.page.browser.text('[data-transcript-answer="final"]'),
					/Not \/other\/x\.md, nor the \/known\/link-words\.md\./,
				);
			});

			it("read a label past the name the Markdown reads, also into a paragraph's last two words", async () => {
				await answered("Ask @Mia Rose first.\n\nThen ask @Mia Rose today.");
				await w.world.page.browser.wait(`document.querySelectorAll(${JSON.stringify(PEOPLE)}).length === 2`);
				assert.deepEqual(await texts(PEOPLE), ["@Mia Rose", "@Mia Rose"]);
				assert.deepEqual(await texts('[data-transcript-answer="final"] p'), [
					"Ask @Mia Rose first.",
					"Then ask @Mia Rose today.",
				]);
			});

			it("keep a wide table's words whole (a path wraps at / or - only); it scrolls under its fade", async () => {
				const path = (n: number) => `apps/p4/plugins/transcript/rows/defaults-${n}.tsx`;
				const row = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
				const columns = [1, 2, 3, 4, 5, 6];
				await answered(
					[
						row(columns.map((n) => `Column ${n}`)),
						row(columns.map(() => "---")),
						row(columns.map(path)),
						row(columns.map((n) => `unbreakable${"words".repeat(n + 2)} too`)),
					].join("\n"),
				);
				const viewport = '[data-transcript-answer="final"] [data-fade]:has(table)';
				await w.world.page.browser.wait(
					`document.querySelector(${JSON.stringify(viewport)})?.hasAttribute("data-overflow-x-end") === true`,
				);
				// A word broken over two lines has two boxes. A path may wrap after a `/` or a `-` (line break
				// opportunities in Unicode's rules, as in prose), never inside a name: each of its parts up to one is one
				// box.
				const broken = await w.world.page.browser.evaluate<string[]>(
					`[...document.querySelectorAll('[data-transcript-answer="final"] :is(th, td)')].flatMap((cell) => {
						const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
						const found = [];
						for (let text = walker.nextNode(); text !== null; text = walker.nextNode()) {
							for (const part of text.data.matchAll(/[^\\s/-]+[/-]?/g)) {
								const range = document.createRange();
								range.setStart(text, part.index);
								range.setEnd(text, part.index + part[0].length);
								if (range.getClientRects().length !== 1) found.push(part[0]);
							}
						}
						return found;
					})`,
				);
				assert.deepEqual(broken, []);
				const scrolled = await w.world.page.browser.evaluate<boolean>(
					`(() => { const viewport = document.querySelector(${JSON.stringify(viewport)});
						viewport.scrollLeft = viewport.scrollWidth;
						return viewport.scrollLeft > 0; })()`,
				);
				assert.ok(scrolled, "the table scrolls sideways");
				await w.world.page.browser.wait(
					`document.querySelector(${JSON.stringify(viewport)}).hasAttribute("data-overflow-x-start")`,
				);
			});

			it("copy, by the answer's Copy, its text as written: chips as their words", async () => {
				// The text names the look: the clipboard is Chromium's, shared by every page of the test process.
				const text =
					"Ask @Mia Rose about /known/notes.md, `/known/code.md` and [the plan](file:///known/plan.md) " +
					`(${look.name}).`;
				await answered(text);
				await w.world.page.browser.wait(`document.querySelectorAll(${JSON.stringify(PATHS)}).length === 3`);
				await w.world.shows(PEOPLE);
				const b = w.world.page.browser;
				// Browser-wide: it names the page's context, else the grant goes to Chromium's default one.
				await b.call("Browser.grantPermissions", {
					browserContextId: b.context,
					origin: new URL(await b.evaluate<string>("location.href")).origin,
					permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
				});
				const copy = '[data-transcript-answer="final"] [aria-label="Copy answer"]';
				await w.world.shows(copy);
				if (look.viewport.phone) {
					// A touch screen's tap: the phone's foot answers touches.
					const { x, y, width, height } = await b.box(copy);
					const touchPoints = [{ x: x + width / 2, y: y + height / 2 }];
					await b.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints });
					await b.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
				} else await b.click(copy);
				await w.world.shows('[data-transcript-answer="final"] [data-copy-state="copied"]');
				assert.equal(await b.evaluate<string>("navigator.clipboard.readText()"), text);
			});

			it("draw a link to a file:// path as the path's chip, never as a link", async () => {
				await answered("See [the notes](file:///known/notes.md) and [that](file:///other/x.md).");
				await w.world.shows(PATHS);
				assert.deepEqual(await texts(PATHS), ["@the notes"]);
				assert.equal(
					await w.world.page.browser.evaluate(
						`document.querySelectorAll('[data-transcript-answer="final"] a').length`,
					),
					0,
				);
				assert.match(await w.world.page.browser.text('[data-transcript-answer="final"] p'), /and that\.$/);
			});
		});
	}
});
