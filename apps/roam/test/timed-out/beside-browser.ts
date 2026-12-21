// A case that passes while another waits in the browser beside it (`concurrency: true`; `test/timed-out.test.ts` runs
// this file under a `node --test` of its own, with a browser): A ends while B's wait is under way; an end that took B's
// wait as A's would describe and end it, and B's reload would wait for that description.

import { after, before, describe, it } from "node:test";
import { Browser } from "@earendil-works/pi-roam/v1/testing";

describe("a case that passed while another waits in the browser", { concurrency: true }, () => {
	let page: Browser;
	before(async () => {
		page = await Browser.start();
	});
	after(() => page.close());
	const waiting = Promise.withResolvers<void>();
	const aEnded = Promise.withResolvers<void>();

	it("A passes while B waits", async (t) => {
		t.signal.addEventListener("abort", () => aEnded.resolve(), { once: true });
		await waiting.promise;
	});

	it("B waits until A ended: its wait goes on, and its page's reload is not held", async () => {
		const waited = page.wait("globalThis.passed === true");
		waiting.resolve();
		await aEnded.promise;
		await page.reload();
		await page.evaluate("globalThis.passed = true");
		await waited;
	});
});
