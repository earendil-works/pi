// Pi Roam's page tests' tools (`test/page-tools.ts`) in a browser: a component's browser run (`onPage`, each of
// `onPages`' runs) leaves its page before its checks, so a member a mounted component reads and never uses is reported
// and fails the run (the things probe's `unused`). Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { DESKTOP_LIGHT, onPage } from "./page-tools.ts";

describe("a component's browser run", { skip: BROWSER_SKIP }, () => {
	// The read tracker reports a reader still mounted only when the page hides: the run leaves it before its checks.
	it("fails on a member its still mounted component reads and never uses", async () => {
		await assert.rejects(
			onPage("unused-read", { as: "owner", look: DESKTOP_LIGHT }, async (w) => {
				await w.probe("unused");
				await w.page.browser.wait(`document.querySelector('[data-things-probe-unused="ready"]') !== null`);
			}),
			(error: Error) => /reads "info" but never uses it/.test(error.message),
			"a member read and never used fails the run",
		);
	});
});
