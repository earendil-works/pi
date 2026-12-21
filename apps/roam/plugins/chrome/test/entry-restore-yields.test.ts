// A restore of the main area's position giving way (`entry-scroll.ts`, `restore.ts`) in a browser: it ends when the
// person acts on the main area (also where a view's handler takes the input) or something else scrolls it (also with a
// change of the page in the same task, also a smooth scroll, and giving scroll anchoring back at once), and that scroll
// is then the entry's position. Each case acts in the page as the view is drawn (`backTo`). The views are
// `test/plugins/tall-view`'s (`tall-page.ts`). Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { at, chromePage } from "./chrome-page.ts";
import { backTo, drawn, LOOKS, MAIN, PLUGINS, rowsAtMount, settingsOf } from "./tall-page.ts";

describe("a restore of the main area's position giving way", { skip: BROWSER_SKIP }, () => {
	// Astra, review round 4: the page left in the task of a view's scroll kept the position the restore waited for.
	it("keeps a view's own scroll as the entry's position when the page leaves in the same task", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await backTo(
					page,
					[pi, A],
					2000,
					30,
					`await observed(); main.scrollTop = 65; goTo(${JSON.stringify(settingsOf([pi, A]))});`,
				);
				await at(page, settingsOf([pi, A]));
				await rowsAtMount(browser, undefined);
				await browser.back();
				await drawn(browser, A);
				await browser.wait(`${MAIN}.scrollTop === 65`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	for (const [width, viewport] of LOOKS) {
		it(`gives way to the person: a restore still waiting ends when they act on the main area (${width})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					// The row's own handlers take the person's input (Astra, review round 3): the restore hears it first.
					const after = await backTo<number>(
						page,
						[pi, A],
						2000,
						5,
						`const row = document.querySelector('[data-tall-row="2"]');
						for (const type of ["wheel", "touchstart", "pointerdown", "keydown"])
							row.addEventListener(type, (event) => event.stopPropagation());
						row.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
						await rows(100);
						return main.scrollTop;`,
					);
					assert.equal(after, 0, "the person's press ended the restore");
				},
				{ viewport, plugins: PLUGINS },
			);
		});
	}

	// Opus, review round 3: a restore that waited on scrolled the main area back over a view's own scroll. Astra, review
	// round 4: also when the view changed the page in the same task, which the restore saw before the scroll's event.
	for (const [when, change] of [
		["alone", ""],
		[
			"with a change of the page in the same task",
			`document.querySelector('[data-tall-row="4"]').ariaCurrent = "true";`,
		],
	] as const) {
		it(`gives way to a scroll it did not make (${when})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					const after = await backTo<number>(
						page,
						[pi, A],
						2000,
						30,
						`await observed(); main.scrollTop = 50; ${change} await rows(100); return main.scrollTop;`,
					);
					assert.equal(after, 50, "a scroll the restore did not make ended it");
				},
				{ viewport: DESKTOP, plugins: PLUGINS },
			);
		});
	}

	// Astra, review round 7: a retry that could not move the main area still stopped a view's smooth scroll begun in the
	// same task as a change of the page.
	it("gives way to a view's smooth scroll begun with a change of the page", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await backTo(
					page,
					[pi, A],
					2400,
					30,
					`await observed();
					main.scrollTo({ top: 120, behavior: "smooth" });
					document.querySelector('[data-tall-row="3"]').ariaCurrent = "true";`,
				);
				await browser.wait(`${MAIN}.scrollTop === 120`);
				await browser.evaluate(`dispatchEvent(new CustomEvent("tall-view.rows", { detail: 100 }))`);
				await drawn(browser, A);
				assert.equal(
					await browser.evaluate(`${MAIN}.scrollTop`),
					120,
					"the view's smooth scroll ended the restore",
				);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Astra, review round 6: after a view's own scroll, scroll anchoring stayed off until the next change of the page, so
	// content coming above moved what the reader saw.
	it("gives the browser's scroll anchoring back as soon as a view scrolls", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				// Scrolled, and its scroll event dispatched (the restore's listener came first).
				await backTo(
					page,
					[pi, A],
					2400,
					30,
					`await observed();
					await new Promise((done) => {
						main.addEventListener("scroll", done, { once: true });
						main.scrollTop = 120;
					});
					view().style.overflowAnchor = "auto";
					view().prepend(Object.assign(document.createElement("div"), { style: "block-size: 300px" }));`,
				);
				await page.browser.wait(`${MAIN}.scrollTop === 420`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});
});
