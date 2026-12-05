// The model picker in a browser (`model-picker.tsx`; target §18), at both widths, light and dark, on a page of
// pickers in every state (`test/plugins/providers-picker`): a popover on a wide viewport, a sheet on a phone that Back
// closes first; the nearest model provider's group on top (the rows come nearest last); a search by model and provider
// name; a model without reasoning chosen at once, a reasoning one after its thinking level; a read-only chip without
// `onChange`; "Loading models" while there are no rows yet; the no-models line; a value no longer offered marked, also
// with no models at all (plain text then).
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, ids, openPage, PHONE } from "@earendil-works/p4/v1/testing";
import { LOOKS } from "../../things/test/page-world.ts";

/** The picker page's plugin. */
const PICKER_PAGE = fileURLToPath(new URL("../../../test/plugins/providers-picker/", import.meta.url));

/** The main picker's chip, and its choice shown beside it. */
const CHIP = `[data-picker="main"] [data-providers-picker="chip"]`;
const CHOICE = `document.querySelector("[data-choice]").textContent`;

/** The open picker's body: the popover's on a wide viewport, the sheet's on a phone. */
const BODY = `[data-providers-search]`;

describe("the model picker", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		const phone = look.viewport === PHONE;
		it(`picks a model, searching, with a thinking level for a reasoning model (${phone ? "phone" : "desktop"}, ${look.colorScheme})`, async () => {
			const page = await openPage(
				// Super Admin and Home left out: home draws the picker page, the tests' one global app.
				{
					plugins: [PICKER_PAGE],
					leaveOut: ["admin", "home"],
					as: { kind: "person", person: ids.person("ann"), name: "Ann" },
					...look,
				},
				context,
			);
			try {
				await page.open("/");
				await page.browser.wait(`document.querySelector(${JSON.stringify(CHIP)}) !== null`);
				// The read-only, loading, no-models and not-offered states.
				assert.equal(
					await page.browser.evaluate(`document.querySelector('[data-picker="read"] button') === null`),
					true,
				);
				assert.equal(await page.browser.text(`[data-picker="read"]`), "Anthropic · Claude Sonnet · high");
				assert.equal(
					await page.browser.evaluate(`document.querySelector('[data-picker="loading"] button').disabled`),
					true,
				);
				assert.equal(
					await page.browser.text(`[data-picker="none"]`),
					"No models here: a model provider in this workspace or above gives them",
				);
				assert.ok((await page.browser.text(`[data-picker="gone"]`)).includes("Not available here"));
				// A provider offering no model is no model to pick: the no-models line.
				assert.equal(
					await page.browser.text(`[data-picker="empty-account"]`),
					"No models here: a model provider in this workspace or above gives them",
				);
				// A choice with no models at all still shows, marked, as plain text (nothing to open).
				const goneNone = await page.browser.text(`[data-picker="gone-none"]`);
				assert.ok(goneNone.includes("gone") && goneNone.includes("Not available here"), goneNone);
				assert.equal(
					await page.browser.evaluate(`document.querySelector('[data-picker="gone-none"] button') === null`),
					true,
				);
				// A model without reasoning, found by its provider's name: chosen at once.
				await page.browser.click(CHIP);
				await page.browser.wait(`document.querySelector(${JSON.stringify(BODY)}) !== null`);
				if (phone)
					assert.equal(
						await page.browser.evaluate(`document.querySelector('[data-sheet-frame="drawer"]') !== null`),
						true,
					);
				// The rows come nearest last; the nearest group shows on top.
				assert.deepEqual(
					await page.browser.evaluate(
						`[...document.querySelectorAll("[data-providers-group]")].map((group) => group.dataset.providersGroup)`,
					),
					["b", "a"],
				);
				await page.browser.type(BODY, "openai");
				await page.browser.wait(`document.querySelectorAll("[data-providers-model]").length === 1`);
				await page.browser.click(`[data-providers-model="gpt"]`);
				await page.browser.wait(`${CHOICE} === "b/gpt/off"`);
				await page.browser.wait(`document.querySelector(${JSON.stringify(BODY)}) === null`);
				// A reasoning model: its thinking levels, then the choice.
				await page.browser.click(CHIP);
				await page.browser.wait(`document.querySelector('[data-providers-model="sonnet"]') !== null`);
				await page.browser.click(`[data-providers-model="sonnet"]`);
				await page.browser.wait(`document.querySelector('[data-providers-level="high"]') !== null`);
				await page.browser.click(`[data-providers-level="high"]`);
				await page.browser.wait(`${CHOICE} === "a/sonnet/high"`);
				assert.equal(await page.browser.text(CHIP), "Anthropic · Claude Sonnet · high");
				if (phone) {
					// Back closes the sheet first, choosing nothing.
					await page.browser.click(CHIP);
					await page.browser.wait(`document.querySelector(${JSON.stringify(BODY)}) !== null`);
					await page.browser.back();
					await page.browser.wait(`document.querySelector(${JSON.stringify(BODY)}) === null`);
					assert.equal(await page.browser.evaluate(CHOICE), "a/sonnet/high");
				}
			} finally {
				await page.close(context);
			}
		});
	}
});
