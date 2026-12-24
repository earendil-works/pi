// A member read and never used, reported in a browser (`src/api/v1/web/read-tracker.ts`), on the base probe's `unused`
// probe (`test/plugins/base-probe/`): a reader that reads `made` and uses nothing of its hold but its state is reported
// once when it unmounts, and, while still mounted, when the page hides (the driver's `leave`, as the test helpers'
// close does): each a `reportWarning` line the driver records in `warnings`, an error too unless the test allows them.
// The rules themselves, case by case, in component tests: `read-tracker.test.tsx`. Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, ids, type OpenedPage, openPage } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "./until.ts";

/** The base probe's page signed in as Anna, the chrome left out. */
function opened(): Promise<OpenedPage> {
	return openPage(
		{
			plugins: ["test/plugins/base-probe"],
			leaveOut: ["chrome"],
			as: { kind: "person", person: ids.person("anna"), name: "Anna" },
			viewport: DESKTOP,
		},
		context,
	);
}

/** The warning the probe's reader gets. */
const UNUSED =
	/warning: pi-roam: .+ reads "made" but never uses it: it re-renders on every change to it\. Drop it from read\./;

describe("a member read and never used, in a browser", { skip: BROWSER_SKIP }, () => {
	it("is reported once when its reader unmounts, an error unless allowed", async () => {
		const page = await opened();
		try {
			await page.open("/w/pi?probe=unused");
			await page.browser.wait(`document.querySelector('[data-unused="ready"]') !== null`);
			await page.browser.click("[data-unused-unmount]");
			const { browser } = page;
			// Reported a microtask after the unmount, through the page's console.
			await eventually(
				() => browser.warnings.length,
				(count) => count > 0,
			);
			assert.equal(browser.warnings.length, 1);
			assert.match(browser.warnings[0]!, UNUSED);
			assert.deepEqual(browser.errors, browser.warnings, "the warning is an error");
		} finally {
			await page.close(context);
		}
	});

	it("is reported for a reader still mounted when the page hides", async () => {
		const page = await opened();
		try {
			page.browser.allowWarnings("the probe reads what it never uses on purpose");
			await page.open("/w/pi?probe=unused");
			await page.browser.wait(`document.querySelector('[data-unused="ready"]') !== null`);
			const late = await page.browser.leave();
			assert.equal(late.length, 1, "reported as the page hid");
			assert.match(late[0]!, UNUSED);
			assert.deepEqual(page.browser.errors, [], "allowed: no error");
		} finally {
			await page.close(context);
		}
	});
});
