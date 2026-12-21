// A disposable Pi with a reserved example host. No request goes to the name in the form.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, DESKTOP, openPage, owner, PHONE, SHOTS, within } from "@earendil-works/pi-roam/v1/testing";
import { piSettings, press } from "../../../test/page-tools.ts";
import { PublicAddressKind } from "../contract.ts";

const ADD = "[data-public-address-new]";
const EDIT = '[data-public-address-change-open="pi.example"]';
const FIELD = "[data-public-address-changed]";

describe("Public address in Global Settings", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const width = viewport.phone ? "phone" : "desktop";
		it(`adds inline and confirms a replacement (${width})`, async () => {
			const page = await openPage({ plugins: [], as: owner, viewport }, context);
			const { browser } = page;
			try {
				const one = await page.server.host.get(OneThing, { kind: PublicAddressKind.name }, context);
				const address = await until(one.thing, (id) => id !== "", within("Public address", context));
				await page.open(await piSettings(page));
				await press({ page }, `[data-things-list] [data-things-row="${address}"]`);
				await browser.settled(ADD);
				await browser.type(ADD, "pi.example");
				await browser.enter();
				await browser.settled(EDIT);
				await browser.screenshot(join(SHOTS, `address-${width}.png`));
				await press({ page }, EDIT);
				await browser.settled(FIELD);
				const save = '[data-public-address-change] button[type="submit"]';
				assert.equal(
					await browser.evaluate(`document.querySelector('${save}').hasAttribute('data-disabled')`),
					true,
				);
				await browser.screenshot(join(SHOTS, `address-edit-${width}.png`));
				await browser.back();
				await browser.wait(`document.querySelector('${FIELD}') === null`);
				await browser.settled(EDIT);
				await press({ page }, EDIT);
				await browser.settled(FIELD);
				await browser.evaluate(`document.querySelector('${FIELD}').select()`);
				await browser.call("Input.insertText", { text: "other.example" });
				await browser.enter();
				await browser.settled('[data-public-address-host="other.example"]');
				assert.equal(await browser.evaluate(`document.querySelector('${EDIT}') === null`), true);
				await press({ page }, '[aria-label="Remove other.example"]');
				await browser.settled("[data-public-address-remove] [data-things-confirm-cancel]");
				await press({ page }, "[data-public-address-remove] [data-things-confirm-cancel]");
				await browser.settled('[data-public-address-host="other.example"]');
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
