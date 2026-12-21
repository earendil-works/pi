// A person's comments in the document view in a browser (skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`), at a
// phone's and a desktop's width: a real selection gets Comment, which keeps the selection while pressed; the comment
// added is listed in a panel that is shown and fits the view, and its words are highlighted in the document (a CSS
// custom highlight over them); a send for a document living in no session is refused with its words, the comment
// kept. Its delivery to a session's agent: `send.test.ts`. Shots in `SHOTS` (`markdown-documents-comments-<width>`).

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { closeChecked, type HooksWorld, hooksWorld } from "../../../test/hooks-world.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { DocumentKind, DocumentView } from "../contract.ts";

/** A document whose first paragraph has bold the reader doesn't see. */
const PLAN = "# Q3 plan\n\nShip the **first** step.\n\nThen the rest.";

describe("a person's comments, in a browser", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const width = viewport.phone ? "phone" : "desktop";
		it(`are written on a selection, listed, highlighted; a send refused keeps them (${width})`, async () => {
			const w = await hooksWorld({ viewport, colorScheme: "light" });
			try {
				await commented(w, width);
			} finally {
				await closeChecked(w);
			}
		});
	}
});

/** The case, on world `w` at `width`. */
async function commented(w: HooksWorld, width: string): Promise<void> {
	const document = await w.page.server.host.root(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					DocumentKind,
					{ name: "Q3", workspace: w.team, input: { markdown: PLAN }, by: BY },
					ctx,
				)
			).thing,
		context,
	);
	await w.probe("view", { w: w.team, t: document, part: DocumentView });
	await w.shows("[data-markdown-documents-text] p");
	// "the first step" selected, as a drag would: across the bold.
	await w.page.browser.evaluate(`(() => {
		const p = document.querySelector("[data-markdown-documents-text] p");
		const range = document.createRange();
		range.setStart(p.firstChild, 5);
		range.setEnd(p.lastChild, p.lastChild.length - 1);
		const selection = document.getSelection();
		selection.removeAllRanges();
		selection.addRange(range);
	})()`);
	await w.shows("[data-markdown-documents-comment]");
	await w.page.browser.click("[data-markdown-documents-comment]");
	await w.shows("[data-markdown-documents-comment-text]");
	assert.equal(
		await w.value(`document.querySelector("[data-markdown-documents-quote]").textContent`),
		"the first step",
	);
	await w.page.browser.type("[data-markdown-documents-comment-text]", "Which step first?");
	await w.page.browser.click("[data-markdown-documents-comment-add]");
	await w.shows('[data-markdown-documents-comments="1"]');
	// The panel is shown and fits the view; the words are highlighted where the document shows them.
	assert.equal(
		await w.value(`(() => {
			const panel = document.querySelector("[data-markdown-documents-comments]");
			const view = document.querySelector("[data-markdown-documents-view]");
			return panel.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
				panel.getBoundingClientRect().right <= view.getBoundingClientRect().right + 1;
		})()`),
		true,
	);
	assert.deepEqual(
		await w.value(`(() => {
			const highlight = CSS.highlights.get("pi-markdown-documents-comments");
			return highlight === undefined ? null : [...highlight].map((range) => range.toString());
		})()`),
		["the first step"],
	);
	await mkdir(SHOTS, { recursive: true });
	await w.page.browser.screenshot(join(SHOTS, `markdown-documents-comments-${width}.png`));
	// Team is no session: the send is refused, the comment kept.
	await w.page.browser.click("[data-markdown-documents-comments-send]");
	await w.shows("[data-markdown-documents-comments] [data-error-line]");
	assert.equal(
		await w.value(`document.querySelector("[data-markdown-documents-comments]").dataset.markdownDocumentsComments`),
		"1",
	);
}
