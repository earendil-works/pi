// The browser driver (`src/api/v1/browser.ts`) and a page test's start (`src/api/v1/open-page.ts`), on the test page
// probe (`test/plugins/page-probe/`): `openPage` signs the page in (the page shows its root, not "Signed out"); size
// and colour scheme reach the page; click and type are real input; Back, Forward and reload step through the history
// as the browser's buttons do; a screenshot is written; the page's errors are kept; the close ends browser and server.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, type OpenedPage, openPage, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { eventually } from "./until.ts";

const PROBE = "test/plugins/page-probe";
const ANNA = { kind: "person", person: ids.person("anna"), name: "Anna" } as const;

/** A page test on the probe as Anna, closed however `fn` ends. */
async function probing(options: Partial<Parameters<typeof openPage>[0]>, fn: (page: OpenedPage) => Promise<void>) {
	const page = await openPage(
		{ plugins: [PROBE], leaveOut: ["chrome"], as: ANNA, viewport: DESKTOP, ...options },
		context,
	);
	try {
		await fn(page);
	} finally {
		await page.close(context);
	}
}

describe("the browser driver", { skip: BROWSER_SKIP }, () => {
	it("opens a page signed in, at the viewport and colour scheme asked for", async () => {
		await probing({ viewport: PHONE, colorScheme: "dark" }, async ({ browser, open }) => {
			await open("/w/pi");
			await browser.wait(`document.querySelector("[data-probe-path]")?.textContent === "/w/pi"`);
			assert.equal(await browser.evaluate("document.querySelector('.p4-signed-out') === null"), true);
			assert.equal(await browser.evaluate("innerWidth"), PHONE.width);
			assert.equal(await browser.evaluate("matchMedia('(pointer: coarse)').matches"), true, "touch emulated");
			assert.equal(await browser.evaluate("matchMedia('(prefers-color-scheme: dark)').matches"), true);
		});
	});

	it("clicks and types as input events; Back, Forward and reload step through the history", async () => {
		await probing({}, async ({ browser, open, origin }) => {
			await open("/w/pi");
			await browser.wait(`document.querySelector("[data-probe-path]")?.textContent === "/w/pi"`);
			await browser.type("[data-probe-input]", "hello");
			await browser.wait(`document.querySelector("[data-probe-echo]").textContent === "hello"`);
			await browser.click("[data-probe-push]");
			await browser.wait(`location.pathname === "/w/pi/next"`);
			assert.deepEqual((await browser.history()).urls.slice(-2), [`${origin}/w/pi`, `${origin}/w/pi/next`]);
			await browser.back();
			await browser.wait(`document.querySelector("[data-probe-path]").textContent === "/w/pi"`);
			await browser.forward();
			await browser.wait(`document.querySelector("[data-probe-path]").textContent === "/w/pi/next"`);
			await browser.reload();
			await browser.wait(`document.querySelector("[data-probe-path]")?.textContent === "/w/pi/next"`);
			assert.equal(await browser.text("[data-probe-echo]"), "", "a new document");
			await assert.rejects(browser.forward(), /no history entry/);
		});
	});

	it("writes screenshots and keeps the page's errors", async () => {
		await probing({}, async ({ browser, open, server }) => {
			await open("/w/pi");
			await browser.wait(`document.querySelector("[data-probe]") !== null`);
			const shot = join(SHOTS, `browser-test-${process.pid}.png`);
			await browser.screenshot(shot);
			assert.ok((await stat(shot)).size > 0);
			assert.deepEqual(browser.errors, []);
			await browser.click("[data-probe-error]");
			// Console events arrive after the click's own answer.
			await eventually(
				() => browser.errors.join("\n"),
				(logged) => logged.includes("probe: an error"),
			);
			assert.deepEqual(server.errors, [], "the server reported nothing");
		});
	});
});
