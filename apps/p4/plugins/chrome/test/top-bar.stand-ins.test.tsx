// The top bar (`top-bar.tsx`) and the account menu (`account-menu.tsx`) on page stand-ins (`chrome-stand-ins.tsx`; the
// browser's `top-bar.test.ts` and `account-menu.test.ts`, ERNDL-1768): at home π first, the switcher on home's app,
// nothing naming where the page is, the account's name and the connection's word; the account menu names the person
// and opens their own page.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { chromeStandIns } from "./chrome-stand-ins.tsx";

/** The text of what `selector` matches (none: `undefined`). */
const text = (selector: string) => document.querySelector(selector)?.textContent ?? undefined;

let page: PageStandIns | undefined;
afterEach(async () => {
	const done = page;
	page = undefined;
	if (done === undefined) return;
	try {
		assert.deepEqual(done.errors, []);
	} finally {
		await done.close(context);
	}
});

describe("the top bar on stand-ins", () => {
	it("at home: π, the switcher on home's app, nothing naming where the page is, the account's name", async () => {
		page = await chromeStandIns({ address: "/" }, context);
		await waitFor(() => assert.equal(text("[data-switcher]"), "Global", "the switcher on home's app"));
		assert.ok(
			document.querySelector("[data-top-bar] a, [data-top-bar] button")?.hasAttribute("data-switcher-pi") === true,
			"π comes first",
		);
		assert.ok(document.querySelector("[data-target-title]") === null, "nothing naming where the page is");
		await waitFor(() => assert.equal(text("[data-account-menu]"), "Anna", "the account's name"));
		await waitFor(() => assert.equal(text("[data-connection]"), "Connected", "the connection's word"));
	});
});

describe("the account menu on stand-ins", () => {
	it("names the person and opens their own page", async () => {
		page = await chromeStandIns({ address: "/" }, context);
		await waitFor(() => assert.ok(document.querySelector("[data-account-menu]") !== null, "the account"));
		await page.user.click(document.querySelector<HTMLElement>("[data-account-menu]")!);
		await waitFor(() =>
			assert.ok(text(":is([data-account-popup], [data-account-sheet])")?.includes("Signed in as Anna"), "named"),
		);
		await page.user.click(
			document.querySelector<HTMLElement>(":is([data-account-popup], [data-account-sheet]) [data-account-me]")!,
		);
		await waitFor(() => assert.equal(page!.history.url, "/me", "their own page"));
	});
});
