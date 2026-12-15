// A terminal's keys beside the page's commands (`terminal-view.tsx`'s kept scope, `keyboard-input.ts`'s ask of
// `useCommandTakes`), in a browser on a desktop that says it is Windows (the platform emulated): in the terminal, a Ctrl
// key the page binds (Ctrl+=, Bigger text) is the program's (the text size stays) and so is one it doesn't (Ctrl+R,
// which `cat -v` shows as `^R`); outside the terminal, Ctrl+= makes the text bigger. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/p4/v1/testing";
import { address, settledArea } from "../../../test/coding-area.ts";
import { addView } from "../../../test/page-tools.ts";
import { noErrors, PANE, screenShows, shownLive, terminalsWorld, typeLine } from "./terminals-world.ts";

/** Ctrl held, in DevTools' modifier bits. */
const CTRL = 2;

describe("a terminal's keys off a Mac", { skip: BROWSER_SKIP }, () => {
	it("keeps Ctrl chords for the program, a page command's too, and the page's command runs outside it", async () => {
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
			const size = () => page.browser.evaluate<string>("document.documentElement.style.fontSize");
			await press("=", "Equal", 187);
			await press("r", "KeyR", 82);
			await screenShows(w, "^R");
			assert.equal(await size(), "", "Ctrl+= in the terminal: the program's, the text size as it was");
			// Outside the terminal (the transcript's pane), the page's Bigger text.
			await page.browser.click("[data-transcript]");
			await page.browser.wait(`document.activeElement?.closest("[data-terminal]") == null`);
			await press("=", "Equal", 187);
			await page.browser.wait(`document.documentElement.style.fontSize === "110%"`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
