// The process-Chromium test's own test file for a page asked for at the file's end (`test/browser.test.ts` runs it
// under `node --test` with a CHROMIUM_BIN that records its launches: the real Chromium, or one that exits or lives on
// without answering on DevTools). Just before the driver's root `after` hook (the file's end) a page is asked for
// without waiting, as a case that timed out and goes on may: that hook cancels the Chromium still starting (its waits
// end, its process stopped, its profile removed), and a page asked for after it is refused, so nothing is left behind.

// First: its root `after` hook registers before the driver's (the import sorter moves the named import below last).
import "./at-end.ts";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, it } from "node:test";
import { Browser } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../until.ts";
import { justBeforeFileEnd } from "./at-end.ts";

/** The page asked for just before the file's end: what became of it. */
let pending: Promise<string> | undefined;

it("asks for a page just before the file's end, not waiting for it", () => {
	justBeforeFileEnd(async () => {
		pending = Browser.start().then(
			async (page) => {
				await page.close();
				return "started";
			},
			(error: Error) => `refused: ${error.message}`,
		);
		// The file ends once the start is under way: its process launched (and recorded), its DevTools not answered.
		await eventually(
			() => readFile(process.env.PI_ROAM_CHROMIUM_LAUNCHES!, "utf8"),
			(launched) => launched !== "",
		);
	});
});

// The file's own root `after` hook: after the driver's.
after(async () => {
	console.log(`the page asked for just before the file's end: ${await pending}`);
	await assert.rejects(Browser.start(), /the file's tests ended/);
	console.log("a page asked for after the file's end: refused");
});
