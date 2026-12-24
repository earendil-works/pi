// The page mounted anew at a plugin apply's end, end to end (`src/web/page.tsx`, `src/api/v1/web/remount.ts`): a real
// server applying the owner's plugin, the page's client applying it, the page's root keyed by the applies
// that ended. In a session of the coding app (Deploy fix, 20 questions answered, the transcript scrolled up, a draft in
// the composer): the page is drawn anew (the composer is another node), the transcript, the rail and the composer drawn
// in every frame of the apply (no loading between: the held references are taken again in the remount's commit), the
// draft and focus back, the row at the transcript's top back at its offset; after a second apply generation 0 is gone,
// though the plugin's attacher reports to the composer, which without the remount keeps it for the page's life. On a
// tall workspace view: the main area's position back after the apply, its rows drawn in every frame. Each generation's
// script carries a token in its scope held by a weak reference (`window.remountTokens`). Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (the page remounting at an update)

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { BROWSER_SKIP, type Browser, DESKTOP, type OpenedPage } from "@earendil-works/pi-roam/v1/testing";
import { type CodingWorld, codingWorld } from "./coding-world.ts";
import { pathTo } from "./page-tools.ts";
import { TranscriptAnswer } from "./plugins/transcript-answer/contract.ts";
import { pluginFile } from "./support.ts";
import { paging } from "./test-app-page.ts";
import { frames, leaveTheEnd, rest } from "./transcript-page.ts";

/**
 * The owner's plugin, generation `GEN`: an attacher of the composer reporting it attaches nothing (the composer keeps
 * the report), its token in the script's scope (the closure handed to `__hsKeep`, never called, puts it there).
 */
const REMOUNT_PLUGIN = `import { defineFacet } from "@earendil-works/pi-roam/v1";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
const token = { hsTokenName: "remount-GEN" };
(globalThis as { __hsKeep?: (keep: () => unknown) => void }).__hsKeep?.(() => token);
((globalThis as { remountTokens?: WeakRef<object>[] }).remountTokens ??= [])[GEN] = new WeakRef(token);
export default defineFacet((_host, self) => {
	composerPart(self, {
		slot: "attach",
		part: "remount.attach",
		component: function Attach({ report }) {
			useEffect(() => report({ kind: "none", why: "GEN" }), [report]);
			return null;
		},
	});
});
`;

/** Writes generation `gen` of the owner's plugin and applies it. */
async function install(page: OpenedPage, gen: number): Promise<void> {
	await writeFile(
		await pluginFile(page.server.userRoot, "remount", "web.tsx"),
		REMOUNT_PLUGIN.replaceAll("GEN", String(gen)),
	);
	await page.server.apply(context);
}

/** Whether the page runs generation `gen` of the owner's plugin. */
const runs = (gen: number) => `window.remountTokens?.[${gen}] !== undefined`;

/** Applies generation `gen` of the owner's plugin to an open page; waits until the page runs it. */
async function apply(page: OpenedPage, gen: number): Promise<void> {
	await install(page, gen);
	await page.browser.wait(runs(gen));
}

/**
 * Starts reading, at every frame until `stopFrames`, whether each of `selectors` is drawn; `FRAMES_MISSING` answers the
 * frames in which one was not.
 */
const sampleFrames = (selectors: readonly string[]) => `void (() => {
	window.__missing = [];
	window.__sampling = true;
	const frame = () => {
		const missing = ${JSON.stringify(selectors)}.filter((selector) => document.querySelector(selector) === null);
		if (missing.length > 0) window.__missing.push(missing);
		if (window.__sampling) requestAnimationFrame(frame);
	};
	requestAnimationFrame(frame);
})()`;

/** The frames since `sampleFrames` in which a selector was not drawn; stops the sampling. */
async function framesMissing(browser: Browser): Promise<readonly string[][]> {
	await frames(browser, 2);
	return browser.evaluate<string[][]>("(window.__sampling = false, window.__missing)");
}

/** Marks the node `selector` names now; `REMOUNTED` tells whether it was drawn anew since. */
const markNode = (selector: string) => `void (window.__marked = document.querySelector(${JSON.stringify(selector)}))`;
const remounted = (selector: string) =>
	`window.__marked.isConnected === false && document.querySelector(${JSON.stringify(selector)}) !== null`;

/** Collects the page's garbage until the tokens below `gen` are gone, at most 20 rounds a task apart; which are. */
async function retiredGone(browser: Browser, gen: number): Promise<boolean[]> {
	const gone = `window.remountTokens.slice(0, ${gen}).map((token) => token.deref() === undefined)`;
	let states: boolean[] = [];
	for (let round = 0; round < 20; round++) {
		await browser.evaluate("new Promise((done) => setTimeout(done, 0))");
		await browser.call("HeapProfiler.collectGarbage");
		states = await browser.evaluate<boolean[]>(gone);
		if (states.every((state) => state)) break;
	}
	return states;
}

/** The chrome's main area, which scrolls a workspace view (`test/plugins/tall-view`'s rows). */
const MAIN = `document.querySelector("[data-frame] > main")`;

/** Deploy fix's transcript scroller, the composer, and its field. */
const TRANSCRIPT = "[data-transcript-scroller]";
const COMPOSER = "[data-composer]";
const FIELD = "[data-message]";

/** The row at the transcript's top: its key and how far its top is above the scroller's (rounded). */
type TopRow = { readonly key: string; readonly offset: number };

/** A page expression: the transcript's top row (`TopRow`). */
const TOP_ROW = `(() => {
	const s = document.querySelector("${TRANSCRIPT}");
	const top = s.getBoundingClientRect().top;
	const row = [...s.querySelectorAll("[data-row-key]")].find((e) => e.getBoundingClientRect().bottom > top + 1);
	return { key: row.dataset.rowKey, offset: Math.round(top - row.getBoundingClientRect().top) };
})()`;

/** Writes `count` questions with answers into Deploy fix's main conversation. */
async function converse(w: CodingWorld, count: number): Promise<void> {
	await w.page.server.host.root(async (ctx) => {
		const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
		const anna: InputAuthor = { kind: "person", person: w.page.as.person, name: "Anna" };
		for (let at = 0; at < count; at++) {
			await writer.input({ text: `Question ${at}`, author: anna }, ctx);
			await writer.answer({ text: `Answer ${at}.\n\n${"Some words of the answer. ".repeat(30)}` }, ctx);
		}
	}, context);
}

describe("the page mounted anew at a plugin apply's end", { skip: BROWSER_SKIP }, () => {
	it("in a session: drawn in every frame, the draft and the transcript's place back, the first generation gone", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", ["test/plugins/transcript-answer"]);
		try {
			const { browser } = w.page;
			const row = `[data-coding-row='${w.p3}']`;
			await install(w.page, 0);
			await w.page.open(pathTo([w.pi, w.p3, w.deployFix], "?app=pi.coding.app"));
			await browser.wait(runs(0));
			await browser.wait(`document.querySelector("${COMPOSER} ${FIELD}") !== null`);
			await converse(w, 20);
			await browser.wait(`document.querySelectorAll("[data-transcript-answer]").length > 2`);
			// The draft first: the composer it grows takes its height off the transcript.
			await browser.type(FIELD, "half a thought");
			await browser.wait(`document.querySelector("${FIELD}")?.textContent.includes("half a thought")`);
			await leaveTheEnd(browser);
			await browser.evaluate(`void (document.querySelector("${TRANSCRIPT}").scrollTop = 600)`);
			await frames(browser, 3);
			await rest(browser);
			const left = await browser.evaluate<TopRow>(TOP_ROW);
			await browser.evaluate(markNode(COMPOSER));
			await browser.evaluate(sampleFrames([TRANSCRIPT, COMPOSER, row]));
			await apply(w.page, 1);
			await browser.wait(remounted(COMPOSER));
			// The row at the top is put back (the chrome's scrollers, by the row). Not to the pixel: an apply re-renders the
			// transcript's rows, and the list's estimate of the rows above it changes then (by some 36 px here), with or
			// without the remount, which the list doesn't make up for at its top.
			await frames(browser, 3);
			await rest(browser);
			assert.equal((await browser.evaluate<TopRow>(TOP_ROW)).key, left.key, "the row at the transcript's top back");
			assert.deepEqual(await framesMissing(browser), [], "the session drawn in every frame of the apply");
			assert.equal(
				await browser.evaluate(`document.querySelector("${FIELD}").textContent.includes("half a thought")`),
				true,
				"the draft back",
			);
			assert.equal(
				await browser.evaluate(`document.activeElement === document.querySelector("${FIELD}")`),
				true,
				"the new composer takes focus after the apply",
			);
			await apply(w.page, 2);
			await browser.wait(`document.querySelector("${COMPOSER} ${FIELD}") !== null`);
			assert.deepEqual(await retiredGone(browser, 1), [true], "generation 0 collected after two applies");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("on a tall workspace view: the main area's place back, its rows drawn in every frame", async () => {
		await paging(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await install(page, 0);
				await page.open(pathTo([pi, A], "?view=roam-test-tall-view.tall"));
				await browser.wait(runs(0));
				await browser.wait(`document.querySelector("[data-tall-row='99']") !== null`);
				await browser.evaluate(`void (${MAIN}.scrollTop = 1000)`);
				await frames(browser, 3);
				const top = await browser.evaluate<number>(`${MAIN}.scrollTop`);
				assert.equal(top, 1000);
				await browser.evaluate(markNode("[data-tall-row='0']"));
				await browser.evaluate(sampleFrames(["[data-tall-row='99']"]));
				await apply(page, 1);
				await browser.wait(remounted("[data-tall-row='0']"));
				await browser.wait(`${MAIN}.scrollTop === ${top}`);
				assert.deepEqual(await framesMissing(browser), [], "the view drawn in every frame of the apply");
				assert.deepEqual(browser.errors, []);
			},
			{ viewport: DESKTOP, plugins: ["test/plugins/tall-view"], chrome: true },
		);
	});
});
