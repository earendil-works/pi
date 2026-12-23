// The scrollers inside the main area keep no element the main area lost (`scrollers.ts`, `restore.ts`; hot swap): a
// view drawn anew at the same address by an apply of its plugin, three times over, its pane scrolled each time, leaves
// no old pane behind; a pane scrolled and then left by a step is let go at once, and still put back at Back; a restore
// still waiting for its pane's content ends as the pane leaves, with no frame drawn (a background tab's), and a pane put
// back at once is let go though the frame that takes off its mark never comes. Each pane held by a weak reference, read
// after the page's garbage is collected. The view is the owner's plugin `swap-pane` (`SWAP_PANE`): a pane
// of its own, 200 px high, scrolling 50 lines (the root's `data-swap-lines` at its mount), named by its generation
// (`data-swap-pane`), dropped at a `swap-pane.drop` event. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (scrollers across a live update)

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, type Browser, type OpenedPage } from "@earendil-works/pi-roam/v1/testing";
import { pluginFile } from "../../../test/support.ts";
import { at, chromePage, pathTo } from "./chrome-page.ts";
import { go, PLUGINS } from "./tall-page.ts";

/** The view's plugin, generation `GEN`. */
const SWAP_PANE = `import { defineFacet, plugin, Translations } from "@earendil-works/pi-roam/v1";
import { workspaceView } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
const swapPane = plugin("swap-pane");
const messages = swapPane.messages({ en: { pane: "Pane" } });
export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	workspaceView(self, { id: swapPane.view("pane"), title: messages.message("pane"), component: Pane });
});
function Pane() {
	const [lines] = useState(() => Number(document.documentElement.dataset.swapLines ?? 50));
	const [shown, setShown] = useState(true);
	useEffect(() => {
		const drop = () => setShown(false);
		window.addEventListener("swap-pane.drop", drop);
		return () => window.removeEventListener("swap-pane.drop", drop);
	}, []);
	if (!shown) return <p data-swap-dropped="" />;
	return (
		<div data-swap-pane="GEN" style={{ blockSize: "200px", overflow: "auto" }}>
			{Array.from({ length: lines }, (_, line) => <p key={line} style={{ margin: 0 }}>line {line}</p>)}
		</div>
	);
}
`;

/** The pane drawn. */
const PANE = `document.querySelector("[data-swap-pane]")`;

/** Writes generation `gen` of the view's plugin into the owner's plugins and applies it. */
async function install(page: OpenedPage, gen: number): Promise<void> {
	await writeFile(await pluginFile(page.server.userRoot, "swap-pane", "web.tsx"), SWAP_PANE.replace("GEN", `g${gen}`));
	await page.server.apply(context);
}

/** Scrolls the pane to `top` and waits until its scroll's event went through the page (the chrome heard it). */
async function scrollPane(browser: Browser, top: number): Promise<void> {
	await browser.evaluate(`void (() => {
		window.paneScrolls = 0;
		document.addEventListener("scroll", () => { window.paneScrolls += 1; }, { capture: true, once: true });
		${PANE}.scrollTop = ${top};
	})()`);
	await browser.wait("window.paneScrolls === 1");
}

/** Keeps the pane drawn now by a weak reference, in `window.panes`. */
function watchPane(browser: Browser): Promise<void> {
	return browser.evaluate(`void (window.panes ??= []).push(new WeakRef(${PANE}))`);
}

/** Collects the page's garbage; answers which of the panes watched are gone. */
async function panesGone(browser: Browser): Promise<boolean[]> {
	// A turn of the page between rounds: a weak reference read in one keeps its target to the turn's end.
	for (let round = 0; round < 3; round++) {
		await browser.call("HeapProfiler.collectGarbage");
		await browser.evaluate("new Promise((done) => setTimeout(done, 0))");
	}
	return browser.evaluate<boolean[]>("window.panes.map((pane) => pane.deref() === undefined)");
}

/**
 * Holds the page's animation frames as a background tab does: none drawn, a cancelled one dropped (`releaseFrames`
 * draws the rest and lets them run again).
 */
function holdFramesAsHidden(browser: Browser): Promise<void> {
	return browser.evaluate(`void (() => {
		const frames = new Map();
		let next = 0;
		const [request, cancel] = [requestAnimationFrame.bind(window), cancelAnimationFrame.bind(window)];
		window.requestAnimationFrame = (frame) => {
			next -= 1;
			frames.set(next, frame);
			return next;
		};
		window.cancelAnimationFrame = (id) => {
			if (!frames.delete(id)) cancel(id);
		};
		window.releaseFrames = () => {
			[window.requestAnimationFrame, window.cancelAnimationFrame] = [request, cancel];
			for (const frame of frames.values()) request(frame);
			frames.clear();
		};
	})()`);
}

/** A page of the chrome with the view's plugin (generation 0) and the tall view's steps, open at the view on A. */
function swapPage(fn: (page: OpenedPage, view: string) => Promise<void>): Promise<void> {
	return chromePage(
		"anna",
		async (page, { pi, A }) => {
			await install(page, 0);
			const view = pathTo([pi, A], "?view=swap-pane.pane");
			await page.open(view);
			await page.browser.wait(`${PANE}?.dataset.swapPane === "g0"`);
			// The page's font loaded first: a pane scrolled while it loads is moved by Chromium's scroll anchoring as the
			// text is drawn again in it (100 px became 98), so its position kept at a step would not be the one set.
			await page.browser.wait(`document.fonts.status === "loaded"`);
			await fn(page, view);
		},
		{ plugins: PLUGINS },
	);
}

describe("the scrollers keep no element the main area lost", { skip: BROWSER_SKIP }, () => {
	it("lets go of the panes applies drew anew at the same address", async () => {
		await swapPage(async (page) => {
			const { browser } = page;
			for (let gen = 0; gen < 3; gen++) {
				await scrollPane(browser, 100);
				await watchPane(browser);
				await install(page, gen + 1);
				await browser.wait(`${PANE}?.dataset.swapPane === "g${gen + 1}"`);
			}
			assert.deepEqual(await panesGone(browser), [true, true, true], "every pane replaced collected");
		});
	});

	it("lets go of a pane scrolled and left by a step, and puts it back at Back", async () => {
		await swapPage(async (page, view) => {
			const { browser } = page;
			await scrollPane(browser, 100);
			await watchPane(browser);
			await go(page, "/me");
			assert.deepEqual(await panesGone(browser), [true], "the pane left collected");
			await browser.back();
			await at(page, view);
			await browser.wait(`${PANE}?.scrollTop === 100`);
		});
	});

	it("ends a restore waiting for its pane's content as the pane leaves, and lets go of it, with no frame drawn", async () => {
		await swapPage(async (page, view) => {
			const { browser } = page;
			await scrollPane(browser, 300);
			await go(page, "/me");
			// Five lines at its next mount: too few to scroll, so the restore waits for content.
			await browser.evaluate(`void (document.documentElement.dataset.swapLines = "5")`);
			await holdFramesAsHidden(browser);
			await browser.back();
			await at(page, view);
			await browser.wait(`${PANE}?.dataset.restoring !== undefined`);
			await watchPane(browser);
			await browser.evaluate(`dispatchEvent(new CustomEvent("swap-pane.drop"))`);
			await browser.wait(`document.querySelector("[data-swap-dropped]") !== null`);
			assert.deepEqual(await panesGone(browser), [true], "the pane left collected while its restore waited");
			await browser.evaluate("window.releaseFrames()");
		});
	});

	it("lets go of a pane put back at once whose mark's frame never comes", async () => {
		await swapPage(async (page, view) => {
			const { browser } = page;
			await scrollPane(browser, 100);
			await go(page, "/me");
			await holdFramesAsHidden(browser);
			await browser.back();
			await at(page, view);
			await browser.wait(`${PANE}?.scrollTop === 100`);
			await watchPane(browser);
			await browser.evaluate(`dispatchEvent(new CustomEvent("swap-pane.drop"))`);
			await browser.wait(`document.querySelector("[data-swap-dropped]") !== null`);
			assert.deepEqual(await panesGone(browser), [true], "the pane left collected, its frame still waiting");
			await browser.evaluate("window.releaseFrames()");
		});
	});
});
