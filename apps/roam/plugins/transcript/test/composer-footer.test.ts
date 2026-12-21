// The session composer's footer row (`composer-footer.tsx`, the `ComposerFooterView` token) in a browser on the real
// server: built in, the model's picker at its start and where the conversation works (the computer icon) at its end; a
// plugin's replacement (`test/plugins/transcript-footer-replaced`) wins over it and renders the built-in row without
// the location. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { noErrors } from "../../../test/coding-area.ts";
import { codingWorld } from "../../../test/coding-world.ts";

const FOOTER = "[data-coding-session] [data-composer-footer]";
const LOCATION = `${FOOTER} [data-sessions-location]`;
const PICKER = `${FOOTER} [data-providers-picker]`;

describe("the session composer's footer row", { skip: BROWSER_SKIP }, () => {
	it("holds the model's picker and where the conversation works (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await w.page.browser.wait(`document.querySelector(${JSON.stringify(LOCATION)}) !== null`);
			await w.page.browser.wait(`document.querySelector(${JSON.stringify(PICKER)}) !== null`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("is a plugin's where it replaces ComposerFooterView: the built-in row without the location (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", ["test/plugins/transcript-footer-replaced"]);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector(${JSON.stringify(`${FOOTER} [data-test-my-footer]`)}) !== null`);
			await browser.wait(`document.querySelector(${JSON.stringify(PICKER)}) !== null`);
			assert.equal(await browser.evaluate(`document.querySelector(${JSON.stringify(LOCATION)}) === null`), true);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
