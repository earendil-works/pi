// Back keeps a screen's scroll position in the coding app, at both widths (the chrome's scrollers per history entry,
// `plugins/chrome/scrollers.ts`): the screens scroll in the app's own panes, not the main area, and the screen Back
// returns to is drawn anew. Global Settings scrolled, then its Plugins row, then Back: Settings shows where it was left
// from its first frame on, by `history.back()` and by the browser's Back. A session's transcript scrolled up, then the
// session's ⚙, then Back: the row at the transcript's top is there again at its offset from its first frame on and
// stays there (it no longer snaps to its end), also where the rows above it lay out otherwise than before (varied
// heights, estimated where never drawn: put back by the row, not the pixel); a transcript left at its end is at its end
// again, with what arrived meanwhile.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { InputAuthor } from "@earendil-works/p4/v1/harness";
import { BROWSER_SKIP, type Browser, DESKTOP, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { frames, leaveTheEnd, loadAll, rest } from "../../../test/transcript-page.ts";

const ANSWER = "test/plugins/transcript-answer";

/** Global Settings' scroller in the main area, its Plugins row; a session's transcript scroller. */
const SETTINGS = '[data-global-overview="this-pi"]';
const PLUGINS_ROW = "[data-chrome-plugins-row]";
const TRANSCRIPT = "[data-transcript-scroller]";

/** The page opener (`test/plugins/page-opener`): it opens p3's screen, leaving the session. */
const OPENER = "test/plugins/page-opener";

/**
 * Leaves session `w.deployFix` for p3's screen, through the page's host: the way out is no matter here, Back is (a
 * session's header has no ⚙ to leave by).
 */
async function leaveSession(w: CodingWorld): Promise<void> {
	await w.page.browser.wait(`document.documentElement.dataset.pageOpener !== undefined`);
	await w.page.browser.evaluate(
		`window.dispatchEvent(new CustomEvent("page-opener.open", { detail: ${JSON.stringify(w.p3)} }))`,
	);
}

/** One frame's look at the scroller: what `look` read of it (null: not drawn), whether it is the node first drawn. */
type Sample<T> = readonly [look: T | null, same: boolean];

/**
 * Starts reading `look` (an expression of `element`, the scroller `selector` names) at every frame for a second once
 * the page's current entry changes (the traversal); `SAMPLES` reads them once done.
 */
const sampleAfterStep = (selector: string, look: string) => `void (() => {
	window.__samples = undefined;
	navigation.addEventListener("currententrychange", () => {
		const samples = [];
		let first;
		const start = performance.now();
		const frame = () => {
			const element = document.querySelector(${JSON.stringify(selector)});
			if (element !== null && first === undefined) first = element;
			samples.push([element === null ? null : ${look}, element === null || element === first]);
			if (performance.now() - start < 1000) requestAnimationFrame(frame);
			else window.__samples = samples;
		};
		frame();
	}, { once: true });
})()`;

/** The samples, once the second is over. */
const SAMPLES = "window.__samples";

/** Scrolls `selector` to `top` by script, no press; where it is three frames later. */
async function scrollTo(browser: Browser, selector: string, top: number): Promise<number> {
	await browser.evaluate(`void (document.querySelector(${JSON.stringify(selector)}).scrollTop = ${top})`);
	await frames(browser, 3);
	return browser.evaluate<number>(`document.querySelector(${JSON.stringify(selector)}).scrollTop`);
}

/** Goes Back the way `how` says, and answers what `look` read of `selector` at each frame after it. */
async function back<T>(
	browser: Browser,
	selector: string,
	look: string,
	how: "history.back" | "browser",
): Promise<readonly Sample<T>[]> {
	await browser.evaluate(sampleAfterStep(selector, look));
	if (how === "history.back") await browser.evaluate("void history.back()");
	else await browser.back();
	await browser.wait(`${SAMPLES} !== undefined`);
	return browser.evaluate<Sample<T>[]>(SAMPLES);
}

/** Asserts the scroller was drawn, as one node, and `held` holds of what was read in every frame it was drawn in. */
function heldEvery<T>(samples: readonly Sample<T>[], held: (look: T) => boolean, what: string): void {
	const drawn = samples.filter(([look]) => look !== null);
	assert.ok(drawn.length > 0, "the scroller is drawn after Back");
	assert.deepEqual(
		drawn.filter(([look, same]) => !held(look!) || !same),
		[],
		`${what} in every frame, one node`,
	);
}

/** A scroller's position, read at each frame. */
const SCROLL_TOP = "element.scrollTop";

/** Asserts the scroller showed at `top` in every frame it was drawn in, as one node. */
function heldAt(samples: readonly Sample<number>[], top: number): void {
	heldEvery(samples, (at) => Math.abs(at - top) <= 1, `at ${top}`);
}

/** Asserts the transcript showed `row` at its top, at its offset, in every frame it was drawn in, as one node. */
function heldRow(samples: readonly Sample<TopRow>[], row: TopRow): void {
	heldEvery(
		samples,
		(at) => at.key === row.key && Math.abs(at.offset - row.offset) <= 1,
		`${row.key} ${row.offset} px above the top`,
	);
}

/** A page expression: whether `selector` matches a drawn element. */
const drawn = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

/** An answer of about the same length each time. */
const even = (at: number) => `Answer ${at}.\n\n${"Some words of the answer. ".repeat(30)}`;

/** Answers of lengths and shapes that differ (lists, code), so their estimates miss their heights. */
const varied = (at: number) =>
	at % 3 === 0
		? `Answer ${at}.\n\n${Array.from({ length: 2 + (at % 7) }, (_, item) => `- item ${item} of the list`).join("\n")}`
		: at % 3 === 1
			? `Answer ${at}.\n\n\`\`\`ts\n${Array.from({ length: 3 + (at % 5) }, (_, line) => `const line${line} = ${line};`).join("\n")}\n\`\`\``
			: `Answer ${at}.\n\n${"Words. ".repeat(5 + ((at * 37) % 90))}`;

/** Writes `count` questions with answers (`answer` by their number) into Deploy fix's main conversation. */
async function converse(w: CodingWorld, count: number, from = 0, answer = even): Promise<void> {
	await w.page.server.host.root(async (ctx) => {
		const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
		const anna: InputAuthor = { kind: "person", person: w.page.as.person, name: "Anna" };
		for (let at = from; at < from + count; at++) {
			await writer.input({ text: `Question ${at}`, author: anna }, ctx);
			await writer.answer({ text: answer(at) }, ctx);
		}
	}, context);
}

/** The row at the transcript's top: its key and how far its top is above the scroller's (rounded). */
type TopRow = { readonly key: string; readonly offset: number };

/** An expression of `element`, the transcript's scroller: its top row (`TopRow`). */
const TOP_ROW_OF = `(() => {
	const s = element;
	const top = s.getBoundingClientRect().top;
	const row = [...s.querySelectorAll("[data-row-key]")].find((e) => e.getBoundingClientRect().bottom > top + 1);
	return { key: row.dataset.rowKey, offset: Math.round(top - row.getBoundingClientRect().top) };
})()`;

/** A page expression: the transcript's top row (`TopRow`). */
const TOP_ROW = `(() => { const element = document.querySelector("${TRANSCRIPT}"); return ${TOP_ROW_OF}; })()`;

describe("Back keeps a screen's scroll position in the coding app", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [PHONE, DESKTOP] as const satisfies readonly Viewport[])
		for (const how of ["history.back", "browser"] as const)
			it(`global Settings, Plugins, Back (${how}, ${viewport.phone ? "phone" : "desktop"})`, async () => {
				const w = await codingWorld({ ...viewport, height: 400 });
				try {
					const { browser } = w.page;
					await w.page.open("/-/~settings/this-pi?app=pi.coding.app");
					await browser.wait(drawn(PLUGINS_ROW));
					await browser.wait(
						`(() => { const s = document.querySelector('${SETTINGS}'); return s.scrollHeight - s.clientHeight > 80; })()`,
					);
					const top = await scrollTo(browser, SETTINGS, 60);
					assert.equal(top, 60);
					// Pressed by script: a driven click would scroll the row into view first.
					await browser.evaluate(`document.querySelector("${PLUGINS_ROW}").click()`);
					await browser.wait(drawn('[data-global-detail="plugins"] [data-chrome-plugins-list]'));
					heldAt(await back(browser, SETTINGS, `element.checkVisibility() ? ${SCROLL_TOP} : null`, how), top);
					assert.deepEqual(browser.errors, []);
				} finally {
					await w.close();
				}
			});

	for (const viewport of [PHONE, DESKTOP] as const satisfies readonly Viewport[])
		it(`a session's transcript scrolled up, another screen, Back (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", [ANSWER, OPENER]);
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix], "?app=pi.coding.app"));
				await browser.wait(drawn("[data-composer]"));
				await converse(w, 20);
				await browser.wait(`document.querySelectorAll("[data-transcript-answer]").length > 2`);
				await leaveTheEnd(browser);
				assert.equal(await scrollTo(browser, TRANSCRIPT, 600), 600);
				const left = await browser.evaluate<TopRow>(TOP_ROW);
				await leaveSession(w);
				await browser.wait(`!(${drawn(TRANSCRIPT)})`);
				heldRow(await back(browser, TRANSCRIPT, TOP_ROW_OF, "history.back"), left);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

	// Live on a 400 px phone: the rows above the reader laid out anew after Back (measured, or estimated where they never
	// were) put the same pixel offset a message away. The row at the top stays where it was, whatever the rows above it
	// measure.
	for (const viewport of [{ ...PHONE, height: 400 }, DESKTOP] as const satisfies readonly Viewport[])
		it(`the row at the transcript's top stays there after Back, the rows above laid out anew (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", [ANSWER, OPENER]);
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix], "?app=pi.coding.app"));
				await browser.wait(drawn("[data-composer]"));
				await converse(w, 40, 0, varied);
				await browser.wait(`document.querySelector("${TRANSCRIPT}")?.textContent.includes("Answer 39.")`);
				await leaveTheEnd(browser);
				// Up to a third of the way: the rows far above were never drawn, so never measured.
				await browser.evaluate(
					`void (() => { const s = document.querySelector("${TRANSCRIPT}"); s.scrollTop = Math.round(s.scrollHeight / 3); })()`,
				);
				await frames(browser, 5);
				await rest(browser);
				const left = await browser.evaluate<TopRow>(TOP_ROW);
				await leaveSession(w);
				await browser.wait(`!(${drawn(TRANSCRIPT)})`);
				heldRow(await back(browser, TRANSCRIPT, TOP_ROW_OF, "history.back"), left);
				// And once the rows above settled.
				await rest(browser);
				const settled = await browser.evaluate<TopRow>(TOP_ROW);
				assert.equal(settled.key, left.key, "the same row at the top");
				assert.ok(
					Math.abs(settled.offset - left.offset) <= 1,
					`at its place: ${settled.offset} for ${left.offset}`,
				);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

	// Back after a reload on another screen (or once the conversation's hold let go, 30 s after the
	// transcript went): the transcript loads its last page only, so the row the reader saw is not among its rows. The
	// chrome asks for it (`data-scroll-wanted`), the list loads earlier pages until it is in and answers where it lies
	// (`data-scroll-wanted-at`), and the row is put back at its offset.
	for (const viewport of [{ ...PHONE, height: 400 }, DESKTOP] as const satisfies readonly Viewport[])
		it(`the row at the transcript's top is loaded and put back after a reload and Back (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", [ANSWER, OPENER]);
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix], "?app=pi.coding.app"));
				await browser.wait(drawn("[data-composer]"));
				await converse(w, 40, 0, varied);
				await browser.wait(`document.querySelector("${TRANSCRIPT}")?.textContent.includes("Answer 39.")`);
				await loadAll(browser);
				// A tenth of the way down: rows of an earlier page than the last.
				await browser.evaluate(
					`void (() => { const s = document.querySelector("${TRANSCRIPT}"); s.scrollTop = Math.round(s.scrollHeight / 10); })()`,
				);
				await frames(browser, 5);
				await rest(browser);
				const left = await browser.evaluate<TopRow>(TOP_ROW);
				await leaveSession(w);
				await browser.wait(`!(${drawn(TRANSCRIPT)})`);
				await browser.reload();
				await browser.wait(drawn("[data-coding-start-composer]"));
				await browser.evaluate("void history.back()");
				await browser.wait(drawn(TRANSCRIPT));
				await browser.wait(
					`(() => { const row = ${TOP_ROW}; return row.key === ${JSON.stringify(left.key)} && Math.abs(row.offset - ${left.offset}) <= 1; })()`,
				);
				await rest(browser);
				const settled = await browser.evaluate<TopRow>(TOP_ROW);
				assert.equal(settled.key, left.key, "the same row at the top");
				assert.ok(
					Math.abs(settled.offset - left.offset) <= 1,
					`at its place: ${settled.offset} for ${left.offset}`,
				);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

	for (const viewport of [PHONE, DESKTOP] as const satisfies readonly Viewport[])
		it(`a transcript left at its end is at its new end after Back (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", [ANSWER, OPENER]);
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix], "?app=pi.coding.app"));
				await browser.wait(drawn("[data-composer]"));
				await converse(w, 10);
				await browser.wait(`document.querySelectorAll("[data-transcript-answer]").length > 2`);
				await rest(browser);
				await leaveSession(w);
				await browser.wait(`!(${drawn(TRANSCRIPT)})`);
				await converse(w, 3, 10);
				await browser.evaluate("void history.back()");
				await browser.wait(
					`[...document.querySelectorAll("[data-transcript-answer]")].some((e) => e.textContent.includes("Answer 12."))`,
				);
				await browser.wait(
					`(() => { const s = document.querySelector("${TRANSCRIPT}"); return s.scrollHeight - s.clientHeight - s.scrollTop <= 4; })()`,
				);
				await rest(browser);
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-transcript-to-end][data-shown]") === null`),
					true,
					"following the end, no to-end button",
				);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
});
