// The model picker in a browser (`model-picker.tsx`; target §18), at both widths, light and dark, on a page of
// pickers in every state (`test/plugins/providers-picker`): two ghost triggers, the model and, for a reasoning model,
// the thinking level; the model's list a popover on a wide viewport and a full-screen sheet on a phone, with its exact
// history moves (a phone sheet one push, closed by a pick or Back; a popover none, closed when the page traverses);
// the groups in order (the one in use, then the nearest first); a ranked search with each model's provider, Enter
// taking the first; a check on the chosen row only, never Elanor's radio indicator; a model picked keeps the level, a
// level keeps the model; read-only as plain text; a skeleton while loading; the no-models line; a value no longer
// offered marked, also with no models at all (plain text then); `returnFocus` taking the focus after a pick and after
// Escape, at once (a key typed as the popover closes lands there).
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, ids, type OpenedPage, openPage, PHONE } from "@earendil-works/p4/v1/testing";
import { LOOKS } from "../../things/test/page-world.ts";
import { type HistoryMove, historyMoves, recordHistory } from "../../things/test/test-app-page.ts";

/** The picker page's plugin. */
const PICKER_PAGE = fileURLToPath(new URL("../../../test/plugins/providers-picker/", import.meta.url));

/** The main picker's triggers, and its choice shown beside it. */
const MAIN = `[data-picker="main"]`;
const MODEL = `${MAIN} [data-providers-model-trigger]`;
const LEVEL = `${MAIN} [data-providers-thinking]`;
const CHOICE = `document.querySelector("[data-choice]").textContent`;

/** The open model list: the popover's on a wide viewport, the sheet's on a phone. */
const MODELS = "[data-providers-models]";
const SEARCH = `${MODELS} [data-providers-search]`;

/** Whether `selector`'s element is drawn and seen (not only in the DOM). */
const seen = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** Asserts the page's history calls since `since` are `calls`; answers how many there are so far. */
async function moved(page: OpenedPage, since: number, calls: readonly HistoryMove[], flow: string): Promise<number> {
	const moves = await historyMoves(page);
	assert.deepEqual(moves.slice(since), calls, flow);
	return moves.length;
}

/** The picker page as Ann, at `look`, its history recorded. */
async function pickerPage(look: (typeof LOOKS)[number]): Promise<OpenedPage> {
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
	await recordHistory(page);
	await page.open("/");
	await page.browser.wait(seen(MODEL));
	return page;
}

describe("the model picker", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		const phone = look.viewport === PHONE;
		const name = `${phone ? "phone" : "desktop"}, ${look.colorScheme}`;

		it(`shows each state: read-only as text, loading, no models, a choice not offered (${name})`, async () => {
			const page = await pickerPage(look);
			const { browser } = page;
			try {
				const none = "No models here: a model provider in this workspace or above gives them";
				assert.equal(
					await browser.evaluate(`document.querySelector('[data-picker="read"] button') === null`),
					true,
				);
				assert.match(await browser.text(`[data-picker="read"]`), /^Claude Sonnet\s*\(Anthropic\)\s*high$/);
				assert.equal(
					await browser.evaluate(seen(`[data-picker="loading"] [data-providers-picker="loading"]`)),
					true,
				);
				assert.equal(
					await browser.evaluate(`document.querySelector('[data-picker="loading"] button') === null`),
					true,
				);
				assert.equal(await browser.text(`[data-picker="none"]`), none);
				// A provider offering no model is no model to pick: the no-models line.
				assert.equal(await browser.text(`[data-picker="empty-account"]`), none);
				// A choice not offered: marked, its level shown (nothing says the model has none).
				const gone = await browser.text(`[data-picker="gone"]`);
				assert.ok(gone.includes("gone") && gone.includes("Not available here") && gone.includes("off"), gone);
				// A choice with no models at all still shows, marked, as plain text (nothing to open).
				const goneNone = await browser.text(`[data-picker="gone-none"]`);
				assert.ok(goneNone.includes("gone") && goneNone.includes("Not available here"), goneNone);
				assert.equal(
					await browser.evaluate(`document.querySelector('[data-picker="gone-none"] button') === null`),
					true,
				);
				// Nothing chosen: the model's trigger asks, and there is no level to set.
				assert.equal(await browser.text(MODEL), "Choose a model");
				assert.equal(await browser.evaluate(`document.querySelector(${JSON.stringify(LEVEL)}) === null`), true);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`picks a model and a level: groups, a ranked search, the check, the level kept (${name})`, async () => {
			const page = await pickerPage(look);
			const { browser } = page;
			try {
				let moves = (await historyMoves(page)).length;
				await browser.click(MODEL);
				await browser.wait(seen(SEARCH));
				if (phone) {
					assert.equal(
						await browser.evaluate(seen(`[data-sheet-frame="drawer"] ${MODELS}`)),
						true,
						"the phone's list is a sheet",
					);
					moves = await moved(page, moves, ["pushState"], "the sheet opened");
				} else moves = await moved(page, moves, [], "the popover opened");
				// The rows come nearest last: nothing in use or chosen here, the nearest group shows on top.
				assert.deepEqual(
					await browser.evaluate(
						`[...document.querySelectorAll("${MODELS} [data-providers-group]")].map((group) => group.dataset.providersGroup)`,
					),
					["b", "a"],
				);
				// Elanor's radio indicator is never drawn; nothing is chosen, so no check shows.
				assert.equal(
					await browser.evaluate(`document.querySelectorAll('${MODELS} [class*="indicatorFrame"]').length`),
					0,
				);
				assert.equal(
					await browser.evaluate(
						`[...document.querySelectorAll("${MODELS} [data-providers-check]")].some((check) => check.checkVisibility({ visibilityProperty: true }))`,
					),
					false,
					"a check with nothing chosen",
				);
				// A search by the provider's name, ranked, the provider beside the model; Enter takes the first.
				await browser.type(SEARCH, "openai");
				await browser.wait(`document.querySelectorAll("${MODELS} [data-providers-model]").length === 1`);
				assert.match(await browser.text(`${MODELS} [data-providers-model="gpt"]`), /GPT\s*OpenAI/);
				await browser.enter();
				await browser.wait(`${CHOICE} === "b/gpt/medium"`);
				await browser.wait(`document.querySelector(${JSON.stringify(MODELS)}) === null`);
				moves = await moved(page, moves, phone ? ["traverseTo"] : [], "a pick closed the list");
				assert.match(await browser.text(MODEL), /^GPT\s*\(OpenAI\)$/);
				// No reasoning: no level to set.
				assert.equal(await browser.evaluate(`document.querySelector(${JSON.stringify(LEVEL)}) === null`), true);
				// The one in use on top; the check on the chosen row only.
				await browser.click(MODEL);
				await browser.wait(seen(`${MODELS} [data-providers-model="gpt"] [data-providers-check]`));
				assert.equal(
					await browser.evaluate(seen(`${MODELS} [data-providers-model="haiku"] [data-providers-check]`)),
					false,
					"a check on a row not chosen",
				);
				// A reasoning model: its level shows, kept from the choice.
				await browser.click(`${MODELS} [data-providers-model="sonnet"]`);
				await browser.wait(`${CHOICE} === "a/sonnet/medium"`);
				await browser.wait(seen(LEVEL));
				assert.equal(await browser.text(LEVEL), "medium");
				// A level keeps the model; its list is a popover at both widths (no history move).
				moves = (await historyMoves(page)).length;
				await browser.click(LEVEL);
				await browser.wait(seen(`[data-providers-levels] [data-providers-level="medium"] [data-providers-check]`));
				await browser.click(`[data-providers-levels] [data-providers-level="high"]`);
				await browser.wait(`${CHOICE} === "a/sonnet/high"`);
				// The level's popup stays in the document, hidden (Base UI's select): its trigger says it closed.
				await browser.wait(`document.querySelector('${LEVEL}').getAttribute("aria-expanded") === "false"`);
				moves = await moved(page, moves, [], "a level picked");
				assert.equal(await browser.text(LEVEL), "high");
				// A model without reasoning keeps the level, and hides it.
				await browser.click(MODEL);
				await browser.click(`${MODELS} [data-providers-model="haiku"]`);
				await browser.wait(`${CHOICE} === "a/haiku/high"`);
				await browser.wait(`document.querySelector(${JSON.stringify(LEVEL)}) === null`);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`Back closes the model list, choosing nothing (${name})`, async () => {
			const page = await pickerPage(look);
			const { browser } = page;
			try {
				// An entry to go back to that is this page.
				await browser.evaluate(`history.pushState(history.state, "", "#elsewhere")`);
				let moves = (await historyMoves(page)).length;
				await browser.click(MODEL);
				await browser.wait(seen(SEARCH));
				moves = await moved(page, moves, phone ? ["pushState"] : [], "the list opened");
				await browser.back();
				await browser.wait(`document.querySelector(${JSON.stringify(MODELS)}) === null`);
				// On a phone Back closed the sheet's entry; on a wide viewport it left #elsewhere, the popover closing.
				await browser.wait(phone ? `location.hash === "#elsewhere"` : `location.hash === ""`);
				assert.equal(await browser.evaluate(CHOICE), "");
				assert.equal(
					await browser.evaluate(`document.querySelector('${MODEL}').getAttribute("aria-expanded")`),
					"false",
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`returnFocus takes the focus after a pick and after Escape (${name})`, async () => {
			const page = await pickerPage(look);
			const { browser } = page;
			const trigger = `[data-picker="focus"] [data-providers-model-trigger]`;
			const inText = `document.activeElement === document.querySelector('[data-picker="focus"] [data-text]')`;
			try {
				await browser.click(trigger);
				await browser.wait(seen(SEARCH));
				await browser.click(`${MODELS} [data-providers-model="gpt"]`);
				await browser.wait(`document.querySelector(${JSON.stringify(MODELS)}) === null`);
				await browser.wait(inText);
				await browser.click(trigger);
				await browser.wait(seen(SEARCH));
				await browser.escape();
				if (!phone) {
					// A key typed while the popover closes lands in the text: the focus moves at once, not after the
					// popover's exit.
					for (const type of ["keyDown", "keyUp"] as const)
						await browser.call("Input.dispatchKeyEvent", {
							type,
							key: "x",
							...(type === "keyDown" ? { text: "x" } : {}),
						});
					await browser.wait(`document.querySelector('[data-picker="focus"] [data-text]').value === "x"`);
				}
				await browser.wait(`document.querySelector(${JSON.stringify(MODELS)}) === null`);
				await browser.wait(inText);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
