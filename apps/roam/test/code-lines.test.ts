// The page's code colors in Chromium (`src/api/v1/web/code-lines.ts`, `code-colors.ts`), on the code probe
// (`test/plugins/code-probe/`): a block scrolled away keeps no colors of the windows shown before it (only the last
// two windows' tokens live after a GC); a selection in a block scrolled away and back stays, and one in a line past
// Shiki's length limit; and a view warming the code colors (`useWarmCodeColors`) loads Shiki and its grammars at an idle
// moment, so code mounted then is colored on its first paint, where code mounted on a cold page paints plain first. The warm-up's bytes and the cold page's plain
// time are printed. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, openPage, owner } from "@earendil-works/pi-roam/v1/testing";

const CODE_PROBE = fileURLToPath(new URL("plugins/code-probe/", import.meta.url));

/** An expression: block `index` of the scrolling probe. */
const block = (index: number) => `document.querySelector('[data-code-probe="scroll"] [data-code-block="${index}"]')`;

/** An expression: whether block `index` is colored. */
const colored = (index: number) =>
	`${block(index)}.querySelector("span[style*='--semantic-color-text-code-']") !== null`;

async function probe(path: string) {
	const page = await openPage(
		{ plugins: [CODE_PROBE], leaveOut: ["chrome", "home", "onboarding"], as: owner, viewport: DESKTOP },
		context,
	);
	await page.open(path);
	return page;
}

describe("the page's code colors in a browser", { skip: BROWSER_SKIP }, () => {
	it("a block scrolled away keeps no colors of the windows shown before it", async () => {
		const page = await probe("/probe?probe=scroll");
		const { browser } = page;
		try {
			await browser.wait(colored(0));
			await browser.evaluate("window.tokens = []; true");
			const box = `document.querySelector('[data-code-probe="scroll"]')`;
			for (let index = 0; index < 24; index++) {
				await browser.evaluate(
					`${box}.scrollTop += ${block(index)}.getBoundingClientRect().top - ${box}.getBoundingClientRect().top; true`,
				);
				await browser.wait(colored(index));
				await browser.evaluate("window.tokens.push(new WeakRef(window.currentToken)); true");
			}
			await browser.call("HeapProfiler.collectGarbage");
			const alive = await browser.evaluate<number[]>(
				"window.tokens.flatMap((token, index) => (token.deref() === undefined ? [] : [index]))",
			);
			assert.ok(
				alive.every((index) => index >= 22),
				`the windows shown last only: ${alive.join(", ")}`,
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("a selection in a block scrolled away and back stays", async () => {
		const page = await probe("/probe?probe=scroll");
		const { browser } = page;
		try {
			await browser.wait(colored(0));
			const selected = await browser.evaluate<string>(`(() => {
				const span = [...${block(0)}.querySelectorAll("span[style]")].find((each) => each.textContent === "v4");
				getSelection().setBaseAndExtent(span.firstChild, 0, span.firstChild, 2);
				const box = document.querySelector('[data-code-probe="scroll"]');
				box.scrollTop = box.scrollHeight;
				return String(getSelection());
			})()`);
			assert.equal(selected, "v4");
			await browser.wait(colored(23));
			assert.equal(await browser.evaluate("String(getSelection())"), "v4", "the selection kept past its block");
			await browser.evaluate(`document.querySelector('[data-code-probe="scroll"]').scrollTop = 0; true`);
			await browser.wait(colored(0));
			assert.equal(await browser.evaluate("String(getSelection())"), "v4", "and back");
		} finally {
			await page.close(context);
		}
	});

	// Astra, round 2: a line past Shiki's length limit is one token without a color, so a block read as plain from its
	// spans was drawn again and the selection in it dropped.
	it("a selection in short JSON and in one line past Shiki's length limit stays", async () => {
		const page = await probe("/probe?probe=json");
		const { browser } = page;
		try {
			await browser.wait(
				`document.querySelector('[data-code-probe="short"] span[style]') !== null && document.querySelector('[data-code-probe="long"] [data-code-look="colored"]') !== null`,
			);
			for (const which of ["short", "long"]) {
				const selected = await browser.evaluate<string>(`(() => {
					const span = [...document.querySelectorAll('[data-code-probe="${which}"] [data-code-block] span span')]
						.find((each) => each.textContent.includes("name"));
					const word = span.firstChild;
					const at = word.textContent.indexOf("name");
					getSelection().setBaseAndExtent(word, at, word, at + 4);
					return String(getSelection());
				})()`);
				assert.equal(selected, "name");
				const after = await browser.evaluate<string>(
					"new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done(String(getSelection()))))))",
				);
				assert.equal(after, "name", `the selection kept in the ${which} JSON`);
			}
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	});

	for (const warm of [true, false]) {
		it(`code mounted ${warm ? "after the warm-up is colored on its first paint" : "on a cold page paints plain first"}`, async () => {
			const page = await probe(`/probe?probe=mount${warm ? "&warm" : ""}`);
			const { browser } = page;
			try {
				await browser.wait(`document.querySelector('[data-code-probe="mount"]') !== null`);
				if (warm) {
					await browser.wait(
						`performance.getEntriesByType("resource").some((entry) => entry.name.includes("/lazy/json."))`,
					);
					// The warm-up's last grammar fetched: two idle moments later its work is done.
					await browser.evaluate(
						"new Promise((resolve) => requestIdleCallback(() => requestIdleCallback(resolve)))",
					);
					// What it fetched, and how much that is gzipped (a server compressing its answers).
					const bytes = await browser.evaluate<{ name: string; bytes: number; gzipped: number }[]>(`Promise.all(
						performance.getEntriesByType("resource").filter((entry) => entry.name.includes("/lazy/")).map(async (entry) => {
							const body = await (await fetch(entry.name)).blob();
							const gzipped = await new Response(body.stream().pipeThrough(new CompressionStream("gzip"))).blob();
							return { name: entry.name.split("/").at(-1), bytes: body.size, gzipped: gzipped.size };
						}))`);
					const sum = (key: "bytes" | "gzipped") => bytes.reduce((total, each) => total + each[key], 0);
					console.log("warm-up chunks", JSON.stringify(bytes), "total", sum("bytes"), "gzipped", sum("gzipped"));
				}
				// At the frame after the code is inserted, before the browser paints it: colored or not.
				await browser.evaluate(`(() => {
					window.firstPaint = undefined;
					new MutationObserver((records, observer) => {
						const code = document.querySelector('[data-code-probe="mounted"]');
						if (code === null) return;
						observer.disconnect();
						const inserted = performance.now();
						requestAnimationFrame(() => {
							window.firstPaint = code.querySelector("span[style]") !== null;
							const poll = () => code.querySelector("span[style]") !== null ? (window.plainMs = performance.now() - inserted) : requestAnimationFrame(poll);
							poll();
						});
					}).observe(document.body, { childList: true, subtree: true });
					return true;
				})()`);
				await browser.click('[data-code-probe="mount"]');
				await browser.wait("window.plainMs !== undefined");
				const first = await browser.evaluate<boolean>("window.firstPaint");
				console.log(
					warm ? "warm" : "cold",
					"first paint colored",
					first,
					"colored after ms",
					Math.round(await browser.evaluate<number>("window.plainMs")),
				);
				assert.equal(first, warm, warm ? "colored on its first paint" : "plain until Shiki loads");
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
