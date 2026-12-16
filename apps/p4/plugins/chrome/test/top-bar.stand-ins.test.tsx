// The top bar (`top-bar.tsx`, `phone-bar.tsx`) and the account (`account.tsx`) on page stand-ins
// (`chrome-stand-ins.tsx`; the browser's `top-bar.test.ts`, `phone-bar.test.ts` and `account.test.ts`, ERNDL-1768): the
// bar the same for an app and a page no app draws, on a desktop and a phone: the account at its end, no app switcher,
// no command menu's button, no connection chip while connected; the account is a link named by the person and what it
// opens, their own modal route over the page shown.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { A, chromeStandIns, PI } from "./chrome-stand-ins.tsx";

/** The text of what `selector` matches (none: `undefined`). */
const text = (selector: string) => document.querySelector(selector)?.textContent ?? undefined;

/** How many elements match `selector`. */
const count = (selector: string) => document.querySelectorAll(selector).length;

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
	for (const viewport of [DESKTOP, PHONE])
		for (const [what, address, drawn] of [
			["an app", "/?app=p4-test-app.global", "[data-app='p4-test-app.global']"],
			["a page no app draws", `/w/${PI}/${A}?view=p4-test-app.wide`, "[data-wide]"],
		] as const)
			it(`holds the account at its end, no switcher, no command menu's button, no connection chip while connected, for ${what} (${viewport.phone ? "phone" : "desktop"})`, async () => {
				// The commands plugin loaded, so its button could be drawn wherever someone placed it.
				page = await chromeStandIns({ address, viewport, commands: true }, context);
				await waitFor(() => assert.ok(document.querySelector(drawn) !== null, what));
				await waitFor(() =>
					assert.equal(count('[data-title-bar-slot="end"] [data-account]'), 1, "the account at the end"),
				);
				if (!viewport.phone) assert.equal(text("[data-account]"), "Anna", "the account's name");
				assert.equal(count("[data-title-bar] [data-command-menu-button]"), 0, "no command menu's button");
				assert.equal(count("[data-app-switcher], [data-switcher], [data-switcher-pi]"), 0, "no app switcher, no π");
				assert.equal(count("[data-connection]"), 0, "connected: no chip");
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
