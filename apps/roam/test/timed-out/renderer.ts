// Cases that stop in the browser (`test/timed-out.test.ts`): a tab that opens another may never answer the screenshot,
// and a page paused by a dialog answers nothing. The wait's name must survive.

import { after, before, it } from "node:test";
import { Browser } from "@earendil-works/pi-roam/v1/testing";

let opener: Browser;
let modal: Browser;
before(async () => {
	opener = await Browser.start();
	await opener.call("Runtime.evaluate", { expression: `void window.open("about:blank#hidden")`, userGesture: true });
	modal = await Browser.start();
});
after(async () => {
	await opener.close();
	await modal.close();
});

// The timeouts are the subject: each case starts its wait with its first DevTools command.
it("popup", { timeout: 1_000 }, () => opener.wait("window.never"));

it("modal", { timeout: 1_000 }, () => modal.evaluate("alert('paused')"));
