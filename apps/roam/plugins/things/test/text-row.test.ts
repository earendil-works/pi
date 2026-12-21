// `TextRow` (`rows.tsx`) in a browser, at both widths: a long text without spaces (a path) breaks inside the row
// instead of running out of it; as it is, the row shows its first two lines; `whole` shows all of it, never cut.
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE, pageWorld } from "@earendil-works/pi-roam/v1/testing";

import { THINGS_PROBE } from "../../../test/page-tools.ts";

/** A path far longer than a phone's row, with no space to break at. */
const PATH = `/Users/someone/projects/${"a-very-long-folder-name/".repeat(30)}AGENTS.md`;

/** How a row's text sits in its box. */
type Measured = {
	readonly visible: boolean;
	readonly text: string;
	readonly fitsRow: boolean;
	readonly overflowsAcross: boolean;
	readonly cutBelow: boolean;
	readonly lines: number;
};

/** The text of row `which` (`clamped` or `whole`): whether it is visible, and how its box holds its text. */
function measured(which: string): string {
	return `(() => {
		const text = document.querySelector('[data-probe-text="${which}"] span');
		const row = text.closest("[data-text]");
		return {
			visible: text.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
			text: text.textContent,
			fitsRow: text.getBoundingClientRect().right <= row.getBoundingClientRect().right + 0.5,
			overflowsAcross: text.scrollWidth > text.clientWidth,
			cutBelow: text.scrollHeight > text.clientHeight,
			lines: Math.round(text.getBoundingClientRect().height / parseFloat(getComputedStyle(text).lineHeight)),
		};
	})()`;
}

describe("a text row", { skip: BROWSER_SKIP }, () => {
	for (const [form, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`shows a long path whole, wrapped inside the row, with whole set (${form})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				await w.probe("text-row", { text: PATH });
				await w.shows('[data-probe-text="whole"]');
				const whole = await w.page.browser.evaluate<Measured>(measured("whole"));
				assert.equal(whole.visible, true, "the whole text is visible");
				assert.equal(whole.text, PATH);
				assert.equal(whole.fitsRow, true, "it stays inside its row");
				assert.equal(whole.overflowsAcross, false, "nothing runs out sideways");
				assert.equal(whole.cutBelow, false, "no line is cut");
				assert.ok(whole.lines > 2, "it takes more than two lines");
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`breaks a long path inside the row and shows its first two lines without whole (${form})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				await w.probe("text-row", { text: PATH });
				await w.shows('[data-probe-text="clamped"]');
				const clamped = await w.page.browser.evaluate<Measured>(measured("clamped"));
				assert.equal(clamped.visible, true);
				assert.equal(clamped.fitsRow, true, "it stays inside its row");
				assert.equal(clamped.overflowsAcross, false, "nothing runs out sideways");
				assert.equal(clamped.lines, 2, "two lines shown");
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
