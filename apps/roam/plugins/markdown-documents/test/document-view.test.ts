// The document view (`document-view.tsx`, `reading-place.ts`) in a browser (skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`): at both widths, the live text rendered (a heading, a table), Edit opening the live editor shown and
// as wide as the view, typing there kept as it is typed, Done back to the rendered text showing it; at one look, the
// reader's place kept when text written above it arrives (the block at the top stays where it was, not the pixel),
// and when that block itself changed, the heading above it stays. Shots in `SHOTS` (`markdown-documents-view-<look>`,
// `markdown-documents-edit-<look>`).

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { closeChecked, type HooksWorld, hooksWorld } from "../../../test/hooks-world.ts";
import type { Look } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { type DocumentId, DocumentKind, DocumentView } from "../contract.ts";

/** A document with a heading, a paragraph and a table. */
const PLAN = "# Q3 plan\n\nShip the **first** step.\n\n| Step | Owner |\n| --- | --- |\n| Draft | Ann |\n";

describe("the document view, in a browser", { skip: BROWSER_SKIP }, () => {
	// Phone and desktop: the layout differs by width; nothing asserted differs by colour scheme.
	for (const look of [
		{ viewport: DESKTOP, colorScheme: "light" },
		{ viewport: PHONE, colorScheme: "light" },
	] satisfies Look[]) {
		const at = `${look.viewport.phone ? "phone" : "desktop"}, ${look.colorScheme}`;
		it(`renders the live text, edits it in the live editor, reads it again on Done (${at})`, async () => {
			const w = await hooksWorld(look);
			try {
				await edited(w, look);
			} finally {
				await closeChecked(w);
			}
		});
	}

	it("keeps the block at the top in place when text written above it arrives", async () => {
		const w = await hooksWorld({ viewport: DESKTOP, colorScheme: "light" });
		try {
			await keptPlace(w);
		} finally {
			await closeChecked(w);
		}
	});

	it("keeps the heading above in place when the block at the top changed too", async () => {
		const w = await hooksWorld({ viewport: DESKTOP, colorScheme: "light" });
		try {
			await keptHeading(w);
		} finally {
			await closeChecked(w);
		}
	});
});

/** A document made in Team by the test, with `markdown` as its first text. */
function documentIn(w: HooksWorld, markdown: string): Promise<DocumentId> {
	return w.page.server.host.root(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					DocumentKind,
					{ name: "Q3", workspace: w.team, input: { markdown }, by: BY },
					ctx,
				)
			).thing,
		context,
	);
}

/** Writes `markdown` as `document`'s whole text, as the server. */
function written(w: HooksWorld, document: DocumentId, markdown: string): Promise<unknown> {
	return w.page.server.host.root(async (ctx) => {
		const ref = await ctx.get(DocumentKind.contract, { workspace: w.team, thing: document });
		return ref.writeText!({ markdown }, ctx);
	}, context);
}

/** The live editor's editable content, inside its shadow root. */
const CONTENT = `document.querySelector("[data-text-editor]")?.shadowRoot?.querySelector(".cm-content")`;

/** The edit case, on world `w` at `look`. */
async function edited(w: HooksWorld, look: Look): Promise<void> {
	const document = await documentIn(w, PLAN);
	await w.probe("view", { w: w.team, t: document, part: DocumentView });
	await w.shows("[data-markdown-documents-text] h1");
	assert.equal(
		await w.value(`document.querySelectorAll("[data-markdown-documents-text] table :is(th, td)").length`),
		4,
	);
	const shot = `${look.viewport.phone ? "phone" : "desktop"}-${look.colorScheme}`;
	await mkdir(SHOTS, { recursive: true });
	await w.page.browser.screenshot(join(SHOTS, `markdown-documents-view-${shot}.png`));
	await w.page.browser.click("[data-markdown-documents-edit]");
	await w.page.browser.wait(`${CONTENT} != null`);
	// Shown, and as wide as the view: an editor squeezed beside the bar would be no editor on a phone.
	assert.equal(
		await w.value(`(() => {
			const editor = document.querySelector("[data-text-editor]");
			const view = document.querySelector("[data-markdown-documents-editing]");
			return editor.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
				editor.getBoundingClientRect().height > 100 &&
				editor.getBoundingClientRect().width >= view.getBoundingClientRect().width - 2;
		})()`),
		true,
	);
	await w.page.browser.screenshot(join(SHOTS, `markdown-documents-edit-${shot}.png`));
	// The caret to the end (Ctrl+End), then typing: kept as typed, no Save.
	await w.page.browser.evaluate(`${CONTENT}.focus()`);
	for (const type of ["keyDown", "keyUp"])
		await w.page.browser.call("Input.dispatchKeyEvent", {
			type,
			key: "End",
			code: "End",
			windowsVirtualKeyCode: 35,
			modifiers: 2,
		});
	await w.page.browser.call("Input.insertText", { text: "\nAdded in the browser.\n" });
	await eventually(
		() => textOf(w, document),
		(text) => text.includes("Added in the browser."),
	);
	await w.page.browser.click("[data-markdown-documents-done]");
	await w.shows("[data-markdown-documents-text]");
	assert.equal(await w.gone("[data-text-editor]"), true, "the editor closed");
	assert.match(
		String(await w.value(`document.querySelector("[data-markdown-documents-text]").textContent`)),
		/Added in the browser\./,
	);
}

/** `document`'s text now, read as the server. */
function textOf(w: HooksWorld, document: DocumentId): Promise<string> {
	return w.page.server.host.root(
		async (ctx) =>
			(await (await ctx.get(DocumentKind.contract, { workspace: w.team, thing: document })).readText!({}, ctx))
				.markdown,
		context,
	);
}

/** The kept-place case, on world `w`. */
async function keptPlace(w: HooksWorld): Promise<void> {
	const paragraphs = Array.from({ length: 60 }, (_, i) => `Paragraph ${i}.`);
	const document = await documentIn(w, paragraphs.join("\n\n"));
	await w.probe("view", { w: w.team, t: document, part: DocumentView });
	await w.shows("[data-markdown-documents-text] p");
	// The probe draws the view with no scroller of its own: its host is made one, as a pane's body is.
	await w.page.browser.evaluate(`(() => {
		const host = document.querySelector("[data-host]");
		host.style.height = "300px";
		host.style.overflowY = "auto";
		const target = [...document.querySelectorAll("[data-markdown-documents-text] p")].find((p) => p.textContent === "Paragraph 30.");
		host.scrollTop += target.getBoundingClientRect().top - host.getBoundingClientRect().top;
	})()`);
	const offset = `(() => {
		const host = document.querySelector("[data-host]");
		const target = [...document.querySelectorAll("[data-markdown-documents-text] p")].find((p) => p.textContent === "Paragraph 30.");
		return Math.round(target.getBoundingClientRect().top - host.getBoundingClientRect().top);
	})()`;
	const before = Number(await w.value(offset));
	const above = Array.from({ length: 10 }, (_, i) => `New ${i}.`);
	await written(w, document, [...above, ...paragraphs].join("\n\n"));
	await w.page.browser.wait(`document.querySelector("[data-markdown-documents-text]").textContent.includes("New 9.")`);
	assert.ok(Math.abs(Number(await w.value(offset)) - before) <= 1, "Paragraph 30 stays where the reader had it");
}

/** Where `selector`'s first element whose text is `text` lies below the probe's scroller's top, in whole pixels. */
function offsetOf(selector: string, text: string): string {
	return `(() => {
		const host = document.querySelector("[data-host]");
		const block = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent === ${JSON.stringify(text)});
		return block === undefined ? null : Math.round(block.getBoundingClientRect().top - host.getBoundingClientRect().top);
	})()`;
}

/**
 * The kept-heading case, on world `w`: three sections; the reader at a paragraph of the third, just below its heading.
 */
async function keptHeading(w: HooksWorld): Promise<void> {
	const section = (n: number, mark = "") => [
		`## Part ${n}`,
		...Array.from({ length: 12 }, (_, i) => `Part ${n}, paragraph ${i}.${i === 1 ? mark : ""}`),
	];
	const document = await documentIn(w, [1, 2, 3].flatMap((n) => section(n)).join("\n\n"));
	await w.probe("view", { w: w.team, t: document, part: DocumentView });
	await w.shows("[data-markdown-documents-text] h2");
	await w.page.browser.evaluate(`(() => {
		const host = document.querySelector("[data-host]");
		host.style.height = "300px";
		host.style.overflowY = "auto";
		const target = [...document.querySelectorAll("[data-markdown-documents-text] p")].find((p) => p.textContent === "Part 3, paragraph 1.");
		host.scrollTop += target.getBoundingClientRect().top - host.getBoundingClientRect().top;
	})()`);
	const heading = offsetOf("[data-markdown-documents-text] h2", "Part 3");
	const before = Number(await w.value(heading));
	// Text written above, and the paragraph at the top changed: it can't be found, its heading can.
	const above = Array.from({ length: 10 }, (_, i) => `New ${i}.`);
	const next = [...above, ...[1, 2].flatMap((n) => section(n)), ...section(3, " Changed.")];
	await written(w, document, next.join("\n\n"));
	await w.page.browser.wait(
		`document.querySelector("[data-markdown-documents-text]").textContent.includes("Changed.")`,
	);
	assert.ok(Math.abs(Number(await w.value(heading)) - before) <= 1, "Part 3's heading stays where it was");
}
