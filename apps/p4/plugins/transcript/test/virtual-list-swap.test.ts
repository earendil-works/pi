// The transcript's queued scroll frame over applies of a plugin that gives a tool card (`list/virtual-list.tsx`; hot
// swap): the owner's single-file plugin `swap-card` gives the card of tool `swap_card`, one generation token per
// apply. Deploy fix's transcript is scrolled once (a real scroll) while the frame it asks for is held back, as a
// suspended frame queue holds it (cancelling it still works); the plugin is applied three more times, the page
// remounting at each. The remount cancels the held frame, and every generation up to the last but one is collected
// (testing.md "Hot swap": at most the current and the previous). Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/p4/v1/testing";
import { address, noErrors } from "../../../test/coding-area.ts";
import { codingWorld } from "../../../test/coding-world.ts";

/** The tool card, generation `GEN`: its token in `window.cardGenerations`, held weakly. */
const SWAP_CARD = `import { defineFacet } from "@earendil-works/p4/v1";
import { toolCard } from "@earendil-works/p4/v1/web/transcript";
const token = { generation: GEN };
((window as { cardGenerations?: WeakRef<object>[] }).cardGenerations ??= [])[GEN] = new WeakRef(token);
export default defineFacet((_host, self) => {
	toolCard(self, "swap_card", { hasResult: () => (token.generation === 0 ? "inline" : "after") });
});
`;

/** Once the page drew and ran its effects (two frames, then idle). */
const SETTLED =
	"new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestIdleCallback(() => done(true)))))";

/**
 * Scrolls the transcript (a real scroll: the content made taller first), holding back the frames asked for while its
 * scroll event is dispatched in `window.heldFrames` (cancelling takes one out); answers whether the scroll was the
 * browser's own and how many frames it held.
 */
const SCROLL_HOLDING_ITS_FRAME = `new Promise((done) => {
	const held = (window.heldFrames = new Map());
	let next = 0;
	const request = requestAnimationFrame.bind(window);
	const cancel = cancelAnimationFrame.bind(window);
	window.cancelAnimationFrame = (id) => {
		if (!held.delete(id)) cancel(id);
	};
	const scroller = document.querySelector("[data-transcript-scroller]");
	scroller.firstElementChild.style.minHeight = "2500px";
	scroller.addEventListener(
		"scroll",
		(event) => {
			window.requestAnimationFrame = (callback) => {
				next -= 1;
				held.set(next, callback);
				return next;
			};
			request(() => {
				window.requestAnimationFrame = request;
				done({ trusted: event.isTrusted, held: held.size });
			});
		},
		{ capture: true, once: true },
	);
	scroller.scrollTop = 100;
})`;

describe(
	"the transcript's queued scroll frame over applies of a plugin giving a tool card",
	{ skip: BROWSER_SKIP },
	() => {
		it("is cancelled by the remount: no retired card generation kept past the previous one", async () => {
			const w = await codingWorld(DESKTOP);
			try {
				const { browser } = w.page;
				const file = join(w.page.server.userRoot, "swap-card.web.ts");
				await mkdir(w.page.server.userRoot, { recursive: true });
				for (const gen of [0, 1, 2, 3]) {
					await writeFile(file, SWAP_CARD.replaceAll("GEN", String(gen)));
					await w.page.server.apply(context);
					if (gen === 0) await w.page.open(address([w.pi, w.p3, w.deployFix]));
					await browser.wait(
						`window.cardGenerations?.length === ${gen + 1} && document.querySelector("[data-transcript-scroller]") !== null`,
					);
					await browser.evaluate(SETTLED);
					if (gen === 0)
						assert.deepEqual(
							await browser.evaluate(SCROLL_HOLDING_ITS_FRAME),
							{ trusted: true, held: 1 },
							"the reader's scroll asked for one frame, held",
						);
				}
				await browser.call("Runtime.discardConsoleEntries");
				for (let round = 0; round < 8; round += 1) {
					await browser.evaluate("new Promise((done) => setTimeout(done, 0))");
					await browser.call("HeapProfiler.collectGarbage");
				}
				assert.deepEqual(
					await browser.evaluate("window.cardGenerations.slice(0, 2).map((token) => token.deref() !== undefined)"),
					[false, false],
					"generations 0 and 1 collected after apply 3",
				);
				assert.equal(await browser.evaluate("window.heldFrames.size"), 0, "the remount cancelled the held frame");
				noErrors(w);
			} finally {
				await w.close();
			}
		});
	},
);
