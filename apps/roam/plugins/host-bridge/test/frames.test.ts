// When a page is on screen for its `ready` (`frames.ts`) in Chromium (only when asked: `PI_ROAM_BROWSER_TESTS=1` with
// `CHROMIUM_BIN`), on the shared stand-ins in an app (`fixture-pages.ts`): where the browser reports no paints (WebKit
// as Playwright ships it), and a page whose content comes after the host answered.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BROWSER_SKIP, type Browser } from "@earendil-works/pi-roam/v1/testing";
import { appBrowser, hostSays, NO_PAINTS, type Served, serveFixture } from "./fixture-pages.ts";
import { HELLO, hostHello as hello, ready, signedOut } from "./page-messages.ts";

describe("a page on screen", { skip: BROWSER_SKIP }, () => {
	let fixture: Served;
	let browser: Browser;

	before(async () => {
		fixture = await serveFixture();
		browser = await appBrowser();
	});

	after(async () => {
		await browser?.close();
		await fixture?.close();
	});

	/** Opens the stand-in `page` with the app's `query`. */
	const open = (page: string, query: string) => browser.open(`${fixture.origin}/${page}?${query}`);
	const sent = () => browser.evaluate<object[]>("window.__sent");
	/** Three frames painted and a task after them: what an answer waiting for a frame would have had (events, no time). */
	const frames = () =>
		browser.evaluate(
			"new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 0)))))",
		);

	/** Runs `fn` with paint timing hidden in the tab. */
	async function withoutPaints(fn: () => Promise<void>): Promise<void> {
		const { identifier } = (await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: NO_PAINTS })) as {
			identifier: string;
		};
		try {
			await fn();
		} finally {
			await browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier });
		}
	}

	describe("where the browser reports no paints", () => {
		it("the signed-in page answers ready once it rendered", async () => {
			await withoutPaints(async () => {
				await open("stand-in.html", "capabilities=pointer");
				await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
				assert.deepEqual(await sent(), [HELLO, ready(1)]);
			});
		});

		it("the signed-out page, started in the head before the root is parsed, answers ready once it rendered", async () => {
			// In the head the root is not parsed yet: the fallback without paint timing waits for the parse.
			await withoutPaints(async () => {
				await open("stand-in-signed-out.html", "capabilities=signIn");
				await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
				assert.deepEqual(await sent(), [HELLO, signedOut(1), ready(1)]);
				assert.equal(await browser.evaluate(`document.getElementById("root").firstElementChild !== null`), true);
			});
		});
	});

	describe("content after the host answered", () => {
		it("on its first visit answers ready only once its content is on screen, though the host answered first", async () => {
			await open("stand-in-signed-out.html", "capabilities=signIn&render=held");
			await browser.wait(`window.__sent.some((m) => m.kind === "signedOut")`);
			await frames();
			assert.deepEqual(await sent(), [HELLO, signedOut(1)], "no ready over an empty page");
			await browser.evaluate("window.__render()");
			await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
			assert.deepEqual(await sent(), [HELLO, signedOut(1), ready(1)]);
		});

		it("restored before it ever rendered, answers ready only once its content is on screen", async () => {
			await open("stand-in-signed-out.html", "host=manual&render=held");
			await browser.wait(`window.__sent.length === 1`);
			await browser.evaluate(`(() => {
				dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
				dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
				${hostSays(hello(1, ["signIn"]))};
			})()`);
			await frames();
			assert.deepEqual(
				await sent(),
				[HELLO, { kind: "bye", version: 1 }, HELLO, signedOut(1)],
				"no ready over an empty page",
			);
			await browser.evaluate("window.__render()");
			await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
			assert.deepEqual((await sent()).at(-1), ready(1));
		});
	});
});
