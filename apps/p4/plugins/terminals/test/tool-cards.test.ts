// The terminal tools' cards in the steps view of the coding app's session area, at a phone's width and a desktop's
// (`tool-cards.tsx`): a failed call that returned no text of its own opens to its error's words, every line of them,
// not to its input alone. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { areaWorld, noErrors } from "../../../test/coding-area.ts";
import { openStep, showSteps, step, write } from "../../../test/steps-page.ts";
import { SEND_TOOL } from "../tool-names.ts";

for (const viewport of [PHONE, DESKTOP]) {
	describe(`the terminal tools' cards at ${viewport.phone ? 400 : 1300} px`, { skip: BROWSER_SKIP }, () => {
		// Astra must 5: with the output only the tool's own text, a failure without any opened to its input alone.
		it("a failed call without output of its own opens to its whole error", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { page } = w;
				const message = "Could not open terminal\nNo window 2 in this workspace.";
				await write(
					w,
					[
						{
							tool: SEND_TOOL,
							args: { window: 2, keys: ["Enter"] },
							result: "",
							isError: true,
							diagnostics: [{ severity: "error", code: "tool_error", message }],
						},
					],
					"Ended.",
				);
				await showSteps(page, 1);
				await openStep(page, 0);
				const failed = `${step(0)} [data-terminals-failed]`;
				await page.browser.wait(`document.querySelector(${JSON.stringify(failed)}) !== null`);
				assert.equal(await page.browser.text(failed), message);
				noErrors(w);
			} finally {
				await w.close();
			}
		});
	});
}
