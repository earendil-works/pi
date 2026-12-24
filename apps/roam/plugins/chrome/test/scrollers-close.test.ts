// The scrollers' code is let go once their owner closes, with frames held as a background tab holds them
// (`scrollers.ts`, `restore.ts`; hot swap): a restore that reached its position at once takes its mark off at the next
// frame, and a frame closed before that frame comes (an apply of the chrome in a hidden tab) cancels it, so nothing of
// that generation of the code stays for it. The real `scrollers.ts` and `restore.ts` run in an owner's plugin
// of the test's (`scrollersPlugin`), with a token of each generation in the same script scope held by a weak reference,
// and nothing else of the chrome: no other holder of a generation is in play. Each generation runs one case (no
// restore, a waiting one, a reached one twice, no restore), then closes its `Scrollers` and removes its main area. A
// waiting restore whose pane moves inside the main area goes on. Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.
// roam-test: service worker (releasing the old code after an update)

import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { pluginFile } from "../../../test/support.ts";

/** The chrome's files the plugin runs. */
const CHROME = fileURLToPath(new URL("..", import.meta.url));

/** What a generation runs: no restore, a waiting one, one whose pane moves while it waits, one reached at once. */
type Mode = "none" | "waiting" | "move" | "reached";

/**
 * The plugin, generation `gen`: `restore.ts` and `scrollers.ts` as they are (their imports and exports dropped: one
 * script scope with the token), and `window.run(mode)`, which scrolls a pane in a main area of its own, takes its
 * position, restores it as `mode` says, then removes the pane, closes the `Scrollers` and removes the main area.
 */
async function scrollersPlugin(gen: number): Promise<string> {
	const code = (await Promise.all(["restore.ts", "scrollers.ts"].map((name) => readFile(join(CHROME, name), "utf8"))))
		.map((source) => source.replace(/^import .*$/gm, "").replace(/^export /gm, ""))
		.join("\n");
	return `import { defineFacet, plugin } from "@earendil-works/pi-roam/v1";
const chromePlugin = plugin("hs-scrollers");
const token = { gen: ${gen} };
(globalThis as { __hsKeep?: (keep: () => unknown) => void }).__hsKeep?.(() => token);
((window as unknown as { tokens?: WeakRef<object>[] }).tokens ??= []).push(new WeakRef(token));
${code}
export default defineFacet(() => {
	Object.assign(window, {
		generation: ${gen},
		run: async (mode: string) => {
			const main = document.createElement("main");
			document.body.append(main);
			const pane = document.createElement("div");
			pane.style.cssText = "height: 100px; overflow: auto";
			main.append(pane);
			const rows = document.createElement("div");
			rows.style.height = "1000px";
			pane.append(rows);
			const scrollers = new Scrollers(main);
			pane.scrollTop = 100;
			pane.dispatchEvent(new Event("scroll"));
			const taken = scrollers.take();
			if (taken[0]?.[1] !== 100) throw new Error("the pane's position not taken");
			pane.scrollTop = 0;
			if (mode === "waiting" || mode === "move") rows.style.height = "10px";
			if (mode !== "none") scrollers.restore(taken);
			if (mode === "move") {
				pane.remove();
				main.append(pane);
				await Promise.resolve();
				if (pane.dataset.restoring === undefined) throw new Error("the restore ended at a move inside the main area");
				rows.style.height = "1000px";
				await Promise.resolve();
				if (pane.scrollTop !== 100) throw new Error("the moved pane not restored");
			}
			pane.remove();
			await Promise.resolve();
			scrollers.close();
			main.remove();
		},
	});
});
`;
}

/**
 * Holds the page's animation frames as a background tab does: none drawn, a cancelled one dropped.
 */
function holdFramesAsHidden(page: OpenedPage): Promise<void> {
	return page.browser.evaluate(`void (() => {
		const frames = new Map();
		let next = 0;
		window.requestAnimationFrame = (frame) => {
			next += 1;
			frames.set(next, frame);
			return next;
		};
		window.cancelAnimationFrame = (id) => void frames.delete(id);
	})()`);
}

/** Collects the page's garbage; answers which generations' tokens are gone. */
async function gone(page: OpenedPage): Promise<boolean[]> {
	for (let round = 0; round < 4; round++) {
		await page.browser.call("HeapProfiler.collectGarbage");
		await page.browser.evaluate("new Promise((done) => setTimeout(done, 0))");
	}
	return page.browser.evaluate<boolean[]>("window.tokens.map((token) => token.deref() === undefined)");
}

describe("the scrollers' code once their owner closes", { skip: BROWSER_SKIP }, () => {
	it("is let go with frames held, also where a reached restore's mark was still due", async () => {
		const page = await openPage({ plugins: [], leaveOut: ["chrome"], as: owner, viewport: DESKTOP }, context);
		try {
			const { server, browser } = page;
			const modes: readonly Mode[] = ["none", "waiting", "move", "reached", "reached", "none"];
			for (const [gen, mode] of modes.entries()) {
				await writeFile(await pluginFile(server.userRoot, "hs-scrollers", "web.ts"), await scrollersPlugin(gen));
				await server.apply(context);
				if (gen === 0) {
					await page.open("/");
					await holdFramesAsHidden(page);
				}
				await browser.wait(`window.generation === ${gen}`);
				await browser.evaluate(`window.run(${JSON.stringify(mode)})`);
			}
			assert.deepEqual(await gone(page), [true, true, true, true, true, false], "every closed generation collected");
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
