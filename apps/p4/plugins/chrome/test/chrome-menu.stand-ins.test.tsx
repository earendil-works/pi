// The chrome's account placed by an app in its title bar (`p4-test-app.own`, `frame: "own"`) on page stand-ins
// (`chrome-stand-ins.tsx`; the browser's `chrome-menu.test.ts`, ERNDL-1768): on a desktop its menu, no sheet; on a
// phone its button opens the account sheet. The browser keeps one run of each, the light scheme's, the entries seen.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { TestOwnApp } from "../../../test/plugins/test-app/contract.ts";
import { chromeStandIns } from "./chrome-stand-ins.tsx";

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

/** The own app's page at `viewport`, its account in its title bar pressed. */
async function pressedAccount(viewport: Viewport): Promise<PageStandIns> {
	page = await chromeStandIns({ address: `/?app=${TestOwnApp}`, viewport }, context);
	const account = "[data-own-trailing] [data-account-menu]";
	await waitFor(() => assert.ok(document.querySelector(account) !== null, "the app's account"));
	await page.user.click(document.querySelector<HTMLElement>(account)!);
	return page;
}

describe("the chrome's account placed by an app, on stand-ins", () => {
	it("gives the account as the desktop's menu on a desktop", async () => {
		await pressedAccount(DESKTOP);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-account-popup] [data-account-me]") !== null, "the account's menu"),
		);
		assert.ok(document.querySelector("[data-account-sheet]") === null, "no account sheet");
	});

	it("gives the account as the phone's button and sheet on a phone", async () => {
		await pressedAccount(PHONE);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-account-sheet] [data-account-me]") !== null, "the account's sheet"),
		);
	});
});
