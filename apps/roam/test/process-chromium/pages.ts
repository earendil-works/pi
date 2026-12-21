// The process-Chromium test's own test file (`test/browser.test.ts` runs it under `node --test`, its CHROMIUM_BIN
// `chromium.sh` counting launches): two pages started at once and a third after their close share one Chromium; with
// that Chromium killed under an open page, the page's waiting call fails and the next page starts a new one. The file's
// root `after` hook (the driver's, the file's end) then closes the second Chromium. `PI_ROAM_CHROMIUM_LAUNCHES` names the
// launches' file.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { it } from "node:test";
import { Browser } from "@earendil-works/pi-roam/v1/testing";

/** The pids `chromium.sh` recorded, one per launch. */
async function launches(): Promise<string[]> {
	const text = await readFile(process.env.PI_ROAM_CHROMIUM_LAUNCHES!, "utf8");
	return text
		.trim()
		.split("\n")
		.map((line) => line.split(" ")[0]!);
}

it("starts one Chromium for every page, and a new one once it died", async () => {
	const [a, b] = await Promise.all([Browser.start(), Browser.start()]);
	await a.close();
	await b.close();
	const c = await Browser.start();
	assert.equal(await c.evaluate("1 + 1"), 2);
	assert.equal((await launches()).length, 1, "one Chromium for three pages");
	const [first] = await launches();
	// Killed: `chromium.sh` runs Chromium in its own place (`exec`), so this is Chromium, whose sockets close.
	process.kill(Number(first), "SIGKILL");
	// A call under way (a promise that never settles) fails once the socket closes.
	await assert.rejects(c.evaluate("new Promise(() => {})"), /DevTools socket closed/);
	const d = await Browser.start();
	assert.equal(await d.evaluate("1 + 1"), 2);
	assert.equal((await launches()).length, 2, "a new Chromium after the first died");
	await d.close();
});
