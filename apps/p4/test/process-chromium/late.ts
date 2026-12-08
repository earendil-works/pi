// The process-Chromium test's own test file for pages asked for at the file's end (`test/browser.test.ts` runs it
// under `node --test`, its CHROMIUM_BIN `chromium.sh` counting launches). Its one case asks for a page and ends before
// the page started (as a case that timed out goes on); the file's last hook waits for that Chromium's start and closes
// it. A page asked for after that hook (this file's own last hook runs after the driver's) is refused: no Chromium
// starts that nothing would close, its profile left behind.

import assert from "node:assert/strict";
import { after, it } from "node:test";
import { Browser } from "@earendil-works/p4/v1/testing";

let pending: Promise<Browser> | undefined;

it("asks for a page and ends before it started", () => {
	pending = Browser.start();
	// Settled in the last hook: it may start, or fail once the file's end closed its Chromium.
	pending.catch(() => {});
});

after(async () => {
	await pending!.then(
		(page) => page.close(),
		() => {},
	);
	await assert.rejects(Browser.start(), /the file's tests ended/);
	console.log("a page asked for after the file's end: refused");
});
