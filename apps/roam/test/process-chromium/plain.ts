// The process-Chromium test's plain script (`test/browser.test.ts` runs it with plain Node, no test runner): two pages
// one after the other, each closed. Outside the runner a Chromium lives while a page of it is open, so the script ends
// by itself once its last page closed: nothing keeps Node's event loop.

import { Browser } from "@earendil-works/pi-roam/v1/testing";

for (let page = 0; page < 2; page++) {
	const browser = await Browser.start();
	await browser.evaluate("1 + 1");
	await browser.close();
}
