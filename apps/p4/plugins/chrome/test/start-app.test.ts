// The owner's Start app dropdown in Preferences on the real server, on desktop and phone.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { CodingApp } from "@earendil-works/p4/v1/coding";
import { BROWSER_SKIP, DESKTOP, openPage, owner, PHONE } from "@earendil-works/p4/v1/testing";
import { meOver } from "./chrome-page.ts";

const START = "[data-preferences] [data-start-app]";
const CODING = `[data-preference-options][data-open] [data-preference-option="${CodingApp}"]`;
const CHOICE_CLOSED = 'document.querySelector("[data-preference-options][data-open]") === null';

describe("the owner's Start app in Preferences", { skip: BROWSER_SKIP }, () => {
	for (const [width, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`closes the dropdown on Escape and saves the Pi's shared default (${width})`, async () => {
			const page = await openPage({ plugins: [], as: owner, viewport }, context);
			try {
				const { browser } = page;
				await page.open(meOver("/", "preferences"));
				await browser.click(START);
				await browser.settled(CODING);
				await browser.escape();
				await browser.wait(CHOICE_CLOSED);
				await browser.click(START);
				await browser.click(CODING);
				await browser.wait(CHOICE_CLOSED);
				await browser.reload();
				await browser.wait(`document.querySelector(${JSON.stringify(START)})?.textContent === "Coding"`);
				await browser.leave();
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
