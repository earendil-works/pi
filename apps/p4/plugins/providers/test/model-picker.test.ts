// The model picker in a browser (`model-picker.tsx`; target §18), at both widths, light and dark, on a page of pickers
// in every state (`test/plugins/providers-picker`): two triggers named for themselves (field ones in a form's group,
// ghost ones in a toolbar), the model ("Choose a model" without a choice) and, for a reasoning model, the thinking
// level, with ids of their own; the model's list a popover at both widths, its search focused as it opens but not on a
// tap (a touch screen's keyboard would rise), moving no history and closed when the page traverses; the groups in order
// (the one in use, then the nearest first); a ranked search with each model's provider, Enter taking the first, "No
// models found." when nothing matches; a check on the chosen row only; a model picked keeps the level, a level keeps
// the model; the choice there is, picked again, changes nothing; read-only as plain text ("No model chosen" without
// one); while loading, both triggers in place with a skeleton for each text, nothing to focus; the no-models line; a
// value no longer offered marked, also with no models at all (plain text then); `returnFocus` taking the focus after a
// pick and after Escape, at once (a key typed as the popover closes lands there); in a make form Escape and Enter stay
// in the picker. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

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

/** The open model list's popover. */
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

/** The parts of Chromium's accessibility tree the cases read: each node's role, name and value. */
type AxTree = {
	readonly nodes: readonly {
		readonly role?: { readonly value: string };
		readonly name?: { readonly value: string };
		readonly value?: { readonly value: string };
	}[];
};

/** The page's accessibility tree, as Chromium computes it. */
async function axTree(page: OpenedPage): Promise<AxTree> {
	// DevTools' answer, its shape as the protocol documents it.
	return (await page.browser.call("Accessibility.getFullAXTree")) as AxTree;
}

/** Taps `selector`'s centre with a finger (touch events, as a phone's person presses). */
async function tap(page: OpenedPage, selector: string): Promise<void> {
	const { browser } = page;
	await browser.settled(selector);
	const { x, y } = await browser.evaluate<{ x: number; y: number }>(
		`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
	);
	for (const type of ["touchStart", "touchEnd"] as const)
		await browser.call("Input.dispatchTouchEvent", { type, touchPoints: type === "touchStart" ? [{ x, y }] : [] });
}

/** Presses Backspace `times` times in the focused element. */
async function backspace(page: OpenedPage, times: number): Promise<void> {
	for (let i = 0; i < times; i++)
		for (const type of ["rawKeyDown", "keyUp"] as const)
			await page.browser.call("Input.dispatchKeyEvent", {
				type,
				key: "Backspace",
				code: "Backspace",
				windowsVirtualKeyCode: 8,
			});
}

/** The picker page as Ann, at `look`, its history recorded. */
async function pickerPage(look: (typeof LOOKS)[number]): Promise<OpenedPage> {
	const page = await openPage(
		// Home left out; the picker page named by `?app=` (the coding app, a global app first in plugin
		// order, is home's where no default is set).
		{
			plugins: [PICKER_PAGE],
			leaveOut: ["home"],
			as: { kind: "person", person: ids.person("ann"), name: "Ann" },
			...look,
		},
		context,
	);
	await recordHistory(page);
	await page.open("/?app=p4-providers-picker.home");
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
				assert.equal(
					await browser.evaluate(`document.querySelector('[data-picker="read"] button') === null`),
					true,
				);
				assert.match(await browser.text(`[data-picker="read"]`), /^Claude Sonnet\s*\(Anthropic\)\s*high$/);
				assert.equal(
					await browser.evaluate(seen(`[data-picker="loading"] [data-providers-picker="loading"]`)),
					true,
				);
				// Loading, in each look: both triggers in place, each with a skeleton a person sees (its colour not what is
				// behind it: over a field trigger, inside a ghost one), neither taking the focus.
				for (const picker of ["loading", "loading-ghost"])
					assert.deepEqual(
						await browser.evaluate(`[...document.querySelectorAll('[data-picker="${picker}"] button')].map((trigger) => {
							const fill = (e) => { for (; e !== null; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/^rgba\\(0, 0, 0, 0\\)$|\\/ 0\\)$/.test(c)) return c; } return getComputedStyle(document.body).backgroundColor; };
							const skeleton = trigger.closest("[data-loading]") ?? trigger.querySelector("[data-loading]");
							const bar = skeleton?.hasAttribute("data-text") ? skeleton.firstElementChild : skeleton;
							trigger.focus();
							return [trigger.checkVisibility(), bar !== null && bar.getBoundingClientRect().width > 0 && getComputedStyle(bar).backgroundColor !== fill(bar.parentElement), document.activeElement === trigger];
						})`),
						[
							[true, true, false],
							[true, true, false],
						],
						`the loading picker (${picker})`,
					);
				// No models, a choice to make: it asks all the same (its list says there are none, with the way to add a
				// model provider); a provider offering no model is no model to pick, the same.
				assert.equal(await browser.text(`[data-picker="none"]`), "Choose a model");
				assert.equal(await browser.text(`[data-picker="empty-account"]`), "Choose a model");
				// A choice not offered: marked, its level shown (nothing says the model has none).
				const gone = await browser.text(`[data-picker="gone"]`);
				assert.ok(gone.includes("gone") && gone.includes("Not available here") && gone.includes("off"), gone);
				// A choice with no models at all still shows, marked; it opens all the same, its list saying there are none.
				const goneNone = await browser.text(`[data-picker="gone-none"]`);
				assert.ok(goneNone.includes("gone") && goneNone.includes("Not available here"), goneNone);
				await browser.click(`[data-picker="gone-none"] [data-providers-model-trigger]`);
				await browser.wait(
					`document.querySelector("[data-providers-models]")?.textContent.includes("No models here") === true`,
				);
				await browser.escape();
				await browser.wait(`document.querySelector("[data-providers-models]") === null`);
				// Nothing chosen, read-only: says so; one to choose with asks, and there is no level to set.
				assert.equal(await browser.text(`[data-picker="read-none"]`), "No model chosen");
				assert.equal(await browser.text(MODEL), "Choose a model");
				// A form's picker draws Elanor's field triggers; the toolbar look, ghost ones.
				assert.equal(
					await browser.evaluate(`document.querySelector('${MODEL}').dataset.variant`),
					"default",
					"a form's field trigger",
				);
				assert.equal(
					await browser.evaluate(
						`document.querySelector('[data-picker="focus"] [data-providers-model-trigger]').dataset.variant`,
					),
					"ghost",
				);
				assert.equal(await browser.evaluate(`document.querySelector(${JSON.stringify(LEVEL)}) === null`), true);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`picks a model and a level: groups, a ranked search, no match, the check, the level kept (${name})`, async () => {
			const page = await pickerPage(look);
			const { browser } = page;
			try {
				let moves = (await historyMoves(page)).length;
				// A phone's person taps: the list opens without the search focused, so no keyboard rises.
				if (phone) await tap(page, MODEL);
				else await browser.click(MODEL);
				await browser.wait(seen(SEARCH));
				moves = await moved(page, moves, [], "the popover opened");
				assert.equal(
					await browser.evaluate(`document.activeElement === document.querySelector(${JSON.stringify(SEARCH)})`),
					!phone,
					"the search's focus as the list opens",
				);
				// The rows come nearest last: nothing in use or chosen here, the nearest group shows on top.
				assert.deepEqual(
					await browser.evaluate(
						`[...document.querySelectorAll("${MODELS} [data-providers-group]")].map((group) => group.dataset.providersGroup)`,
					),
					["b", "a"],
				);
				// Nothing is chosen, so no check shows.
				assert.equal(
					await browser.evaluate(
						`[...document.querySelectorAll("${MODELS} [data-providers-check]")].some((check) => check.checkVisibility({ visibilityProperty: true }))`,
					),
					false,
					"a check with nothing chosen",
				);
				// Nothing matches: said where the first result would be.
				await browser.type(SEARCH, "zzz");
				await browser.wait(`document.querySelectorAll("${MODELS} [data-providers-model]").length === 0`);
				assert.match(await browser.text(MODELS), /No models found\./, "nothing matches: No models found.");
				await backspace(page, 3);
				// A search by the provider's name, ranked, the provider beside the model; Enter takes the first.
				await browser.type(SEARCH, "openai");
				await browser.wait(`document.querySelectorAll("${MODELS} [data-providers-model]").length === 1`);
				assert.match(await browser.text(`${MODELS} [data-providers-model="gpt"]`), /GPT\s*OpenAI/);
				await browser.enter();
				await browser.wait(`${CHOICE} === "b/gpt/medium"`);
				await browser.wait(`document.querySelector(${JSON.stringify(MODELS)}) === null`);
				moves = await moved(page, moves, [], "a pick closed the list");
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
				// The level there is, picked again, changes nothing.
				const changes = await browser.text("[data-changes]");
				await browser.click(LEVEL);
				await browser.click(`[data-providers-levels] [data-providers-level="high"]`);
				await browser.wait(`document.querySelector('${LEVEL}').getAttribute("aria-expanded") === "false"`);
				// The model there is, picked again, closes the list and changes nothing (Astra's reselect, round 1).
				moves = (await historyMoves(page)).length;
				await browser.click(MODEL);
				await browser.click(`${MODELS} [data-providers-model="sonnet"]`);
				await browser.wait(`document.querySelector(${JSON.stringify(MODELS)}) === null`);
				moves = await moved(page, moves, [], "the model picked again");
				assert.equal(await browser.text("[data-changes]"), changes, "a reselect reported no change");
				assert.equal(await browser.evaluate(CHOICE), "a/sonnet/high");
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
				moves = await moved(page, moves, [], "the list opened");
				await browser.back();
				await browser.wait(`document.querySelector(${JSON.stringify(MODELS)}) === null`);
				// Back left #elsewhere, the popover closing as the page traversed.
				await browser.wait(`location.hash === ""`);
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

		// ERNDL-1545 round 1, Astra must 1: in a form both triggers took the field's id and its label "Model".
		it(`the picker names its own controls, with ids of their own (${name})`, async () => {
			const page = await pickerPage(look);
			const { browser } = page;
			try {
				await browser.click(MODEL);
				await browser.click(`${MODELS} [data-providers-model="sonnet"]`);
				await browser.wait(
					`${CHOICE} === "a/sonnet/medium" && document.querySelector(${JSON.stringify(MODELS)}) === null`,
				);
				await browser.wait(seen(LEVEL));
				const ids = await browser.evaluate<string[]>(
					`[${JSON.stringify(MODEL)}, ${JSON.stringify(LEVEL)}].map((s) => document.querySelector(s).id)`,
				);
				assert.notEqual(ids[0], ids[1], "the triggers' ids");
				const tree = await axTree(page);
				const named = (value: string) =>
					tree.nodes.find((node) => node.role?.value === "combobox" && node.value?.value === value)?.name?.value;
				assert.equal(named("Claude Sonnet (Anthropic)"), "Model", "the model trigger's name");
				assert.equal(named("medium"), "Thinking level", "the level trigger's name");
				// Each picker on the page is a group named "Model" of its own, besides the main one's caption.
				const pickers = await browser.evaluate<number>(
					`document.querySelectorAll("fieldset[data-providers-picker]").length`,
				);
				assert.equal(
					tree.nodes.filter((node) => node.role?.value === "group" && node.name?.value === "Model").length,
					pickers + 1,
					"the picker's group",
				);
				await browser.click(MODEL);
				await browser.wait(seen(SEARCH));
				assert.equal(
					await browser.evaluate(
						`document.querySelector(${JSON.stringify(SEARCH)}).getAttribute("aria-labelledby")`,
					),
					null,
				);
				const search = await axTree(page);
				assert.equal(
					search.nodes.some((node) => node.role?.value === "combobox" && node.name?.value === "Search models"),
					true,
					"the search's name",
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		// ERNDL-1545 round 1, Astra's nested probe: the picker's keys stay in the picker inside a make form.
		it(`in a make form, Escape dismisses only the list and Enter picks without submitting (${name})`, async () => {
			const page = await pickerPage(look);
			const { browser } = page;
			const model = "[data-make-form] [data-providers-model-trigger]";
			const level = "[data-make-form] [data-providers-thinking]";
			try {
				await browser.click("[data-open-form]");
				await browser.click(model);
				await browser.wait(seen(SEARCH));
				await browser.type(SEARCH, "claude");
				await browser.escape();
				await browser.wait(`document.querySelector(${JSON.stringify(MODELS)}) === null`);
				assert.equal(await browser.evaluate(seen(model)), true, "Escape in the search left the form");
				await browser.click(model);
				await browser.click(`${MODELS} [data-providers-model="sonnet"]`);
				await browser.wait(seen(level));
				await browser.click(level);
				await browser.wait(seen('[data-providers-levels] [data-providers-level="high"]'));
				await browser.escape();
				await browser.wait(`document.querySelector('${level}').getAttribute("aria-expanded") === "false"`);
				assert.equal(await browser.evaluate(seen(model)), true, "Escape in the levels left the form");
				await browser.click(model);
				await browser.wait(seen(SEARCH));
				await browser.type(SEARCH, "haiku");
				await browser.enter();
				await browser.wait(`${CHOICE} === "a/haiku/medium"`);
				assert.equal(await browser.evaluate(seen(model)), true, "Enter in the search left the form");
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
				// A key typed while the popover closes lands in the text: the focus moves at once, not after the popover's
				// exit.
				for (const type of ["keyDown", "keyUp"] as const)
					await browser.call("Input.dispatchKeyEvent", {
						type,
						key: "x",
						...(type === "keyDown" ? { text: "x" } : {}),
					});
				await browser.wait(`document.querySelector('[data-picker="focus"] [data-text]').value === "x"`);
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
