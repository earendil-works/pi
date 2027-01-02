// An answer's Markdown (`answer-markdown.tsx`) in a browser, both looks: a wide table's words kept whole (a path wraps at
// `/` or `-` only) as it scrolls under its fade, and the answer's Copy giving its text as written, chips as their words;
// on a desktop, a code block scrolled sideways while the answer is written keeps its scroll as the answer finishes (its
// colors arriving then). In component tests (`answer-markdown.component.test.tsx`): the paths read in every part holding
// text, a label read past the name the Markdown reads, a `file://` link as its path's chip (ERNDL-1768), GitHub's HTML,
// no picture loading, the answer's elements kept as it finishes.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, ids } from "@earendil-works/pi-roam/v1/testing";
import { answerWorld, MENTION_LOOKS } from "../../../test/mentions-world.ts";
import { KnownPath } from "../../../test/plugins/answer-paths/contract.ts";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";

const PATHS = `[data-transcript-answer="final"] [data-mention-type="${KnownPath.name}"]`;

const PEOPLE = '[data-transcript-answer="final"] [data-mention-type="pi.mentions.party"]';

describe("an answer's Markdown", { skip: BROWSER_SKIP }, () => {
	for (const look of MENTION_LOOKS) {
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

			async function answered(text: string): Promise<void> {
				await w.world.page.server.host.root(
					async (ctx) => (await ctx.get(TranscriptProbe, { session: w.session })).stream({ text, deltas: 1 }, ctx),
					context,
				);
				await w.world.page.open(`/probe?session=${w.session}`);
				await w.world.shows('[data-transcript-answer="final"]');
			}

			it("keep a wide table's words whole (a path wraps at / or - only); it scrolls under its fade, the transcript not", async () => {
				const path = (n: number) => `apps/roam/plugins/transcript/rows/defaults-${n}.tsx`;
				const row = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
				const columns = [1, 2, 3, 4, 5, 6];
				await answered(
					[
						row(columns.map((n) => `Column ${n}`)),
						row(columns.map(() => "---")),
						row(columns.map(path)),
						row(columns.map((n) => `unbreakable${"words".repeat(n + 2)} too`)),
						// A person's chip says what it is in a hidden pseudo-element, past the table's visible part.
						row(columns.map((n) => (n === columns.length ? "Ask @Mia Rose" : "-"))),
					].join("\n"),
				);
				await w.world.shows(PEOPLE);
				const viewport = `document.querySelector('[data-transcript-answer="final"] [data-fade]:has(table)')`;
				await w.world.page.browser.wait(`(() => {
					const box = ${viewport};
					return box !== null && box.scrollWidth > box.clientWidth;
				})()`);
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
				// The native scroller moves the fade to the opposite edge as the table scrolls.
				const fade = `getComputedStyle(${viewport}).maskSize`;
				const start = await w.world.page.browser.evaluate<string>(fade);
				const scrolled = await w.world.page.browser.evaluate<boolean>(
					`(() => { const box = ${viewport};
						box.scrollLeft = box.scrollWidth;
						return box.scrollLeft > 0; })()`,
				);
				assert.ok(scrolled, "the table scrolls sideways");
				await w.world.page.browser.wait(`${fade} !== ${JSON.stringify(start)}`);
				// Nothing in the table reaches past its own scroller: the transcript never scrolls sideways.
				const sideways = await w.world.page.browser.evaluate<boolean>(
					`(() => { const s = document.querySelector("[data-transcript-scroller]"); return s.scrollWidth > s.clientWidth; })()`,
				);
				assert.equal(sideways, false);
			});

			it("copy, by the answer's Copy, its text as written: chips as their words", async () => {
				// The text names the look: the clipboard is Chromium's, shared by every page of the test process.
				const text =
					"Ask @Mia Rose about /known/notes.md, `/known/code.md` and [the plan](file:///known/plan.md) " +
					`(${look.name}).`;
				await answered(text);
				// The code span's path a chip; the path in prose and the link to a file their words.
				await w.world.page.browser.wait(`document.querySelectorAll(${JSON.stringify(PATHS)}).length === 1`);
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
		});
	}

	describe("finishing, on a desktop", () => {
		let w: Awaited<ReturnType<typeof answerWorld>>;
		beforeEach(async () => {
			w = await answerWorld(MENTION_LOOKS.find((look) => !look.viewport.phone)!);
		});
		afterEach(async () => {
			try {
				assert.deepEqual(w.world.page.browser.errors, []);
			} finally {
				await w.world.close();
			}
		});

		it("keeps a code block's scroll as the answer finishes", async () => {
			const code = Array.from({ length: 12 }, (_, n) => `const line${n} = "${"x".repeat(160)}";`).join("\n");
			// The code block ends the answer: it grows while the answer is written, and takes its colors as it finishes.
			const answer = { text: `The code:\n\n\`\`\`ts\n${code}\n\`\`\``, deltas: 1, startedAt: ids.epochMs(777) };
			const stream = (commit: boolean) =>
				w.world.page.server.host.root(
					async (ctx) =>
						(await ctx.get(TranscriptProbe, { session: w.session })).stream({ ...answer, commit }, ctx),
					context,
				);
			await w.world.page.open(`/probe?session=${w.session}`);
			await stream(false);
			await w.world.shows('[data-transcript-answer="note"] pre');
			const b = w.world.page.browser;
			// The code's scroller: the nearest box around its lines that scrolls sideways.
			const scrolled = await b.evaluate<number>(
				`(() => {
					let box = document.querySelector('[data-transcript-answer="note"] pre');
					while (box !== null && !(box.scrollWidth > box.clientWidth && getComputedStyle(box).overflowX !== "visible"))
						box = box.parentElement;
					window.codeScroller = box;
					box.scrollLeft = 300;
					return box.scrollLeft;
				})()`,
			);
			assert.equal(scrolled, 300, "scrolled sideways while written");
			await stream(true);
			await w.world.shows('[data-transcript-answer="final"] pre [data-code-piece] > span');
			const kept = await b.evaluate<{ readonly same: boolean; readonly left: number }>(
				`({ same: window.codeScroller.contains(document.querySelector('[data-transcript-answer="final"] pre')),
					left: window.codeScroller.scrollLeft })`,
			);
			assert.deepEqual(kept, { same: true, left: 300 }, "the same scroller, still scrolled");
		});
	});
});
