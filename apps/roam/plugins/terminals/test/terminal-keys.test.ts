// A terminal's keys beside the page's commands (`terminal-view.tsx`'s scope keeping control keys, `keyboard-input.ts`'s
// ask of `useCommandTakes`), in a browser on a desktop that says it is Windows (the platform emulated): in the terminal,
// a control key the page binds (Ctrl+K, the command menu) is the program's (the menu stays closed) and so is one it
// doesn't (Ctrl+R, which `cat -v` shows as `^R`); Ctrl+=, which types no control character, makes the text bigger there
// as everywhere. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { address, settledArea } from "../../../test/coding-area.ts";
import { addView } from "../../../test/page-tools.ts";
import { noErrors, PANE, screenShows, shownLive, terminalsWorld, typeLine } from "./terminals-world.ts";

/** Ctrl held, in DevTools' modifier bits. */
const CTRL = 2;

describe("a terminal's keys off a Mac", { skip: BROWSER_SKIP }, () => {
	it("keeps control keys for the program, a page command's too; Ctrl+= makes the text bigger there", async () => {
		const w = await terminalsWorld(DESKTOP);
		try {
			const { page } = w;
			const userAgent = await page.browser.evaluate<string>("navigator.userAgent");
			await page.browser.call("Emulation.setUserAgentOverride", { userAgent, platform: "Win32" });
			await page.open(address(w.path));
			await page.browser.wait(`navigator.platform === "Win32"`);
			await settledArea(page);
			await addView(page, PANE);
			await page.browser.click("[data-terminals-new]");
			await shownLive(w);
			await typeLine(w, "cat -v");
			const press = async (key: string, code: string, keyCode: number) => {
				const event = { key, code, windowsVirtualKeyCode: keyCode, modifiers: CTRL };
				await page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
				await page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
			};
			await press("k", "KeyK", 75);
			await press("r", "KeyR", 82);
			await screenShows(w, "^K^R");
			assert.equal(
				await page.browser.evaluate<boolean>(`document.querySelector("[data-command-menu]") === null`),
				true,
				"Ctrl+K in the terminal: the program's, the menu closed",
			);
			await press("=", "Equal", 187);
			await page.browser.wait(`document.documentElement.style.fontSize === "110%"`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
