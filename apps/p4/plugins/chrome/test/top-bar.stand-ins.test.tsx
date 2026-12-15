// The top bar (`top-bar.tsx`) and the account (`account.tsx`) on page stand-ins (`chrome-stand-ins.tsx`; the
// browser's `top-bar.test.ts` and `account.test.ts`, ERNDL-1768): at home π first, the switcher on home's app,
// nothing naming where the page is, the account's name and the connection's word; the account is a link named by the
// person and what it opens, their own modal route over the page shown.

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
		await waitFor(() => assert.equal(text("[data-account]"), "Anna", "the account's name"));
		await waitFor(() => assert.equal(text("[data-connection]"), "Connected", "the connection's word"));
	});
});

describe("the account on stand-ins", () => {
	it("names the person and opens their own modal route", async () => {
		page = await chromeStandIns({ address: "/?app=p4-test-app.global" }, context);
		const account = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-account]");
			assert.ok(found !== null, "the account");
			return found;
		});
		assert.equal(account.tagName, "A", "a link");
		assert.equal(account.getAttribute("aria-label"), "Anna, your settings", "named");
		await page.user.click(account);
		await waitFor(() =>
			assert.equal(page!.history.url, "/?app=p4-test-app.global&modal=pi.chrome.me", "their own page, over home"),
		);
		await waitFor(() => assert.ok(document.querySelector("[data-me]") !== null, "drawn"));
	});
});
