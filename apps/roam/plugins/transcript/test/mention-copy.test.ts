// A copy of a selection with sent chips in it (`mention-copy.ts`) in a browser, on a desktop, copied as a person copies
// (the editing command a Ctrl+C sends): in an answer, each chip as its copy text (a path's in full, a person's
// `@<label>`), paragraphs and list items on lines of their own, also items and paragraphs holding a chip alone, and a
// chip ending the selection's last block kept; a paste into the composer gives the words and the chips again; text
// that looks like a chip's marker copies as written; the transcript's scroll position stays as it was; a closed
// `<details>`'s chips are left out as the rest of it; a triple-click on an item copies that item alone, not the chip
// starting the next one; a backward selection starting inside a chip stays as it was; and a chip in the steps view (a
// read's file, on the session's machine) copies as its full path. A chip in a user's message copies as its copy text
// too: `mention-chip.test.ts`, "copies as the said text". The paste's reading of the data, in component tests
// (`mention-copy.component.test.tsx`).

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage } from "@earendil-works/pi-roam/v1/testing";
import { areaWorld, noErrors } from "../../../test/coding-area.ts";
import { homeFolder } from "../../../test/home-folder.ts";
import { answerWorld, MENTION_LOOKS } from "../../../test/mentions-world.ts";
import { KnownPath } from "../../../test/plugins/answer-paths/contract.ts";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";
import { openStep, showSteps, step, write } from "../../../test/steps-page.ts";

const FINAL = '[data-transcript-answer="final"]';

const PATHS = `${FINAL} [data-mention-type="${KnownPath.name}"]`;

/** The clipboard's text after a copy of the page's selection, as a person copies; emptied first. */
async function copied(page: OpenedPage): Promise<string> {
	const b = page.browser;
	// Browser-wide: it names the page's context, else the grant goes to Chromium's default one.
	await b.call("Browser.grantPermissions", {
		browserContextId: b.context,
		origin: new URL(await b.evaluate<string>("location.href")).origin,
		permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
	});
	// The clipboard is Chromium's, shared by every page of the test process: emptied, so another case's copy can't pass.
	await b.evaluate(`navigator.clipboard.writeText("")`);
	const key = { key: "c", code: "KeyC", windowsVirtualKeyCode: 67, modifiers: 2, commands: ["copy"] };
	await b.call("Input.dispatchKeyEvent", { type: "keyDown", ...key });
	await b.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
	return b.evaluate<string>("navigator.clipboard.readText()");
}

describe("a copy with sent chips, on a desktop", { skip: BROWSER_SKIP }, () => {
	describe("in an answer", () => {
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

		/** Answers `text`, waits for its `chips` chips, and selects the answer's `selector` (its whole, by default). */
		async function answered(text: string, chips: number): Promise<OpenedPage> {
			await w.world.page.server.host.root(
				async (ctx) => (await ctx.get(TranscriptProbe, { session: w.session })).stream({ text, deltas: 1 }, ctx),
				context,
			);
			await w.world.page.open(`/probe?session=${w.session}`);
			await w.world.shows(FINAL);
			// A path's chip is drawn anew once its path was looked up (it has its type then): a selection made before is lost.
			await w.world.page.browser.wait(`(() => {
				const chips = [...document.querySelectorAll('${FINAL} [data-mention-copy]')];
				const typed = (chip) => chip.closest("[data-mention-type]") ?? chip.querySelector("[data-mention-type]");
				return chips.length === ${chips} && chips.every((chip) => typed(chip) !== null);
			})()`);
			return w.world.page;
		}

		/** Selects the answer's Markdown, from its first block to its last. */
		const selectAnswer = (page: OpenedPage) =>
			page.browser.evaluate(`(() => {
				const blocks = [...document.querySelectorAll('${FINAL}')];
				const range = document.createRange();
				range.setStartBefore(blocks.at(0).firstElementChild);
				// As a person's selection ends: in the last words, the foot below them left out.
				const last = blocks.at(-1).firstElementChild;
				range.setEnd(last, last.childNodes.length);
				getSelection().removeAllRanges();
				getSelection().addRange(range);
			})()`);

		// A copy gave `The generator (\n) sets`: the chip a flex box, its full path nowhere in the text.
		it("gives each chip as its copy text, paragraphs and items on lines of their own", async () => {
			const page = await answered("First.\n\n- The generator (`known/plan.md`) sets it.\n- Ask @Mia Rose.", 2);
			await page.browser.wait(`document.querySelectorAll(${JSON.stringify(PATHS)}).length === 1`);
			await selectAnswer(page);
			assert.equal(
				(await copied(page)).trim(),
				"First.\n\nThe generator (/home/me/known/plan.md) sets it.\nAsk @Mia Rose.",
			);
		});

		it("pastes into the composer as its words and the chips again", async () => {
			const page = await answered("See `known/plan.md` and ask @Mia Rose.", 2);
			await selectAnswer(page);
			await copied(page);
			await w.world.shows("[data-composer] [data-message]");
			await page.browser.click("[data-composer] [data-message]");
			const key = { key: "v", code: "KeyV", windowsVirtualKeyCode: 86, modifiers: 2, commands: ["paste"] };
			await page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...key });
			await page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
			await page.browser.wait(`document.querySelectorAll("[data-message] [data-chip-kind=mention]").length === 2`);
			const chips = await page.browser.evaluate<string[]>(
				`[...document.querySelectorAll("[data-message] [data-mention-type]")].map((chip) => chip.dataset.mentionType)`,
			);
			assert.deepEqual(chips, [KnownPath.name, "pi.mentions.party"]);
			assert.match(await page.browser.text("[data-message]"), /^See .+ and ask .+\.$/);
		});

		it("keeps the line breaks between items and paragraphs holding a chip alone", async () => {
			const page = await answered("- `known/a.md`\n- `known/b.md`\n\n`known/c.md`\n\nEnd.", 3);
			await selectAnswer(page);
			assert.equal(
				(await copied(page)).trim(),
				// Chrome sets a list and the paragraph after it apart with one line break, as it does with words alone.
				"/home/me/known/a.md\n/home/me/known/b.md\n/home/me/known/c.md\n\nEnd.",
			);
		});

		// Astra, round 2: Select All over a list ending in a chip lost that chip, and an answer of one chip copied "".
		it("keeps a chip ending the selection's last block, also an answer of one chip", async () => {
			const page = await answered("- `known/a.md`\n- `known/b.md`", 2);
			await selectAnswer(page);
			assert.equal((await copied(page)).trim(), "/home/me/known/a.md\n/home/me/known/b.md");
		});

		// Astra, round 2: text holding a marker's characters copied a hidden chip's path.
		it("copies text that looks like a chip's marker as written", async () => {
			const page = await answered("Odd \uE0000\uE001 text and `known/plan.md`.", 1);
			await selectAnswer(page);
			assert.equal((await copied(page)).trim(), "Odd \uE0000\uE001 text and /home/me/known/plan.md.");
		});

		// Astra, round 2: the chips hidden for the read shortened the content, and the transcript's scroller stayed clamped.
		it("keeps the transcript's scroll position", async () => {
			// Each item's chips wrap over lines of their own; their markers take one.
			const item = (at: number) =>
				`- ${[1, 2, 3, 4, 5].map((n) => `\`known/folder-${at}/file-number-${n}.md\``).join(" ")}`;
			const page = await answered(Array.from({ length: 40 }, (_, at) => item(at)).join("\n"), 200);
			await page.browser.evaluate(`(() => {
				const answer = document.querySelector('${FINAL}');
				window.copyScroller = [...document.querySelectorAll("*")].find((e) => e.contains(answer) && e.scrollHeight > e.clientHeight + 10 && ["auto", "scroll"].includes(getComputedStyle(e).overflowY));
				window.copyScroller.scrollTop = window.copyScroller.scrollHeight - window.copyScroller.clientHeight - 200;
			})()`);
			await selectAnswer(page);
			const before = await page.browser.evaluate<number>("window.copyScroller.scrollTop");
			// Read right after the copy (the document hears it after the transcript): the list puts a clamped position back
			// later itself, a frame or more after the jump.
			await page.browser.evaluate(
				`document.addEventListener("copy", () => { window.copiedAt = window.copyScroller.scrollTop; }, { once: true })`,
			);
			await copied(page);
			assert.equal(await page.browser.evaluate<number>("window.copiedAt"), before);
		});

		it("leaves out a closed <details>'s chips, as the rest of it", async () => {
			const page = await answered(
				"Steps:\n\n<details><summary>More</summary>\n\nSee `known/hidden.md`.\n\n</details>\n\nNext `known/shown.md`.",
				2,
			);
			await page.browser.evaluate(`(() => {
				const blocks = [...document.querySelectorAll('${FINAL}')];
				getSelection().setBaseAndExtent(blocks.at(0), 0, blocks.at(-1), blocks.at(-1).childNodes.length);
			})()`);
			const text = await copied(page);
			assert.ok(!text.includes("hidden.md"), JSON.stringify(text));
			assert.ok(text.includes("Next /home/me/known/shown.md."), JSON.stringify(text));
		});

		it("copies an item a triple-click selects alone, not the chip starting the next one", async () => {
			const page = await answered("- First item here.\n- `known/plan.md` is the plan.", 1);
			const { x, y } = await page.browser.box(`${FINAL} li`);
			for (const clickCount of [1, 2, 3]) {
				const at = { x: x + 5, y: y + 5, button: "left" as const, clickCount };
				await page.browser.call("Input.dispatchMouseEvent", { type: "mousePressed", ...at, buttons: 1 });
				await page.browser.call("Input.dispatchMouseEvent", { type: "mouseReleased", ...at, buttons: 0 });
			}
			assert.equal((await copied(page)).trim(), "First item here.");
		});

		it("puts a backward selection starting inside a chip back as it was", async () => {
			const page = await answered("See `known/plan.md` now.\n\nThen go.", 1);
			const before = await page.browser.evaluate<string>(`(() => {
				const chip = document.querySelector('${FINAL} [data-mention-copy]');
				const words = document.createTreeWalker(chip, NodeFilter.SHOW_TEXT).nextNode();
				const last = document.querySelectorAll('${FINAL} p')[1].firstChild;
				getSelection().setBaseAndExtent(last, 4, words, 1);
				return getSelection().direction;
			})()`);
			assert.equal(before, "backward");
			assert.match(await copied(page), /^\/home\/me\/known\/plan\.md now\.\s+Then$/);
			const after = await page.browser.evaluate<{ direction: string; anchor: number; focus: number }>(
				`({ direction: getSelection().direction, anchor: getSelection().anchorOffset, focus: getSelection().focusOffset })`,
			);
			assert.deepEqual(after, { direction: "backward", anchor: 4, focus: 1 });
		});
	});

	it("in the steps view gives a read's file chip as its full path", async () => {
		const { w } = await areaWorld(DESKTOP);
		try {
			const folder = await homeFolder(w.page.server, "p3");
			await writeFile(join(folder, "notes.md"), "hello\n");
			await write(w, [{ tool: "read", args: { path: "notes.md" }, result: "hello\n", durationMs: 20 }], "Read it.");
			await showSteps(w.page, 1);
			await openStep(w.page, 0);
			const chip = `${step(0)} [data-step-file] [data-mention-copy]`;
			await w.page.browser.wait(`document.querySelector(${JSON.stringify(chip)}) !== null`);
			await w.page.browser.evaluate(
				`getSelection().selectAllChildren(document.querySelector(${JSON.stringify(step(0))}))`,
			);
			const text = await copied(w.page);
			assert.ok(text.includes(join(folder, "notes.md")), JSON.stringify(text));
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
