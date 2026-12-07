// From above on the coding app's settings screens (ERNDL-1279; target §20 rule 4; §14, the management listing): a Hide
// holder switches a row from above.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NotesKind } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/p4/v1/testing";
import { attribute, drawn, settingsAt, shown } from "./settings-world.ts";
import { BY, codingWorld } from "./world.ts";

describe("From above", { skip: BROWSER_SKIP }, () => {
	it("a Hide holder switches a row from above (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "member");
		try {
			const { browser } = w.page;
			// A note in Coding: Leo, an Editor of p3, holds Hide there (and reads it from above, rule (c)).
			const note = await w.store((store, ctx) =>
				store.make(
					{
						kind: NotesKind.name,
						workspace: w.coding,
						name: "Secret plan",
						input: {},
						by: BY,
					},
					ctx,
				),
			);
			await w.page.open(settingsAt([w.pi, w.coding, w.p3]));
			await browser.wait(drawn(w.p3));
			await browser.wait(shown(`[data-coding-context="${note}"] [data-coding-hide]:not([data-disabled])`));
			assert.equal(await attribute(browser, `[data-coding-hide="${note}"]`, "aria-checked"), "true");
			await browser.click(`[data-coding-hide="${note}"]`);
			await browser.wait(
				`document.querySelector('[data-coding-hide="${note}"]')?.getAttribute("aria-checked") === "false"`,
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});
