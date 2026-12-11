// The sign-in form inside the add dialog, and the made model provider's Settings part, in a browser
// (`sign-in-form.tsx`, `model-provider-settings.tsx`; target §7), at both widths, light and dark, on the real server:
// the "Model providers" kinds offered with `@make:pi.providers.model-provider`; Anthropic's make step
// preselects its first method (OAuth: its question as option buttons, then the provider's address as a link opening a
// new tab, never navigating the page); switching to the API key replaces the attempt; the key is masked with a show
// toggle; the finished attempt makes the thing; its Settings part shows its provider, "Signed in", its models and, for
// its maker (Manage), Sign in again. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, pageWorld } from "@earendil-works/p4/v1/testing";

import { LOOKS, THINGS_PROBE } from "../../../test/page-tools.ts";

const KIND = "pi.providers.anthropic";

describe("signing in to make a model provider", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		it(`makes an Anthropic model provider with an API key; its Settings part (${look.viewport.width}px, ${look.colorScheme})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], ...look });
			try {
				await w.probe("add");
				// Its list shown first: the centred dialog grows as it comes, moving the field.
				await w.shows("[data-things-make-choices]");
				await w.page.browser.type("[data-things-add-query]", "anthropic");
				await w.shows(`[data-things-make="${KIND}"]`);
				await w.page.browser.click(`[data-things-make="${KIND}"]`);
				// OAuth first: its question, then the provider's address as a link to a new tab, not a script's
				// `window.open` (docs/page.md, "Back and history"). Its click is left to the browser (the page's own link
				// listener takes none of it) and stopped last on `window`, so no tab loads Anthropic's page.
				await w.shows(`[data-providers-sign-in="${KIND}"] [data-providers-option="copy_code"]`);
				await w.page.browser.click(`[data-providers-option="copy_code"]`);
				await w.shows("[data-providers-open]");
				const at = await w.page.browser.evaluate("location.href");
				assert.deepEqual(
					await w.page.browser.evaluate(
						`(({ localName, origin, pathname, target, rel }) => [localName, origin + pathname, target, rel])(document.querySelector("[data-providers-open]"))`,
					),
					["a", "https://claude.ai/oauth/authorize", "_blank", "noopener"],
				);
				await w.page.browser.evaluate(
					`window.addEventListener("click", (event) => { window.leftToBrowser = !event.defaultPrevented; event.preventDefault(); }, { once: true })`,
				);
				await w.page.browser.click("[data-providers-open]");
				assert.equal(await w.page.browser.evaluate("window.leftToBrowser"), true, "the browser opens the link");
				assert.equal(await w.page.browser.evaluate("location.href"), at, "the page stays");
				// The API key instead: the attempt replaced, the key masked until shown.
				await w.page.browser.click(`[data-providers-method-item="api_key"]`);
				await w.shows(`[data-providers-prompt="secret"]`);
				assert.equal(
					await w.page.browser.evaluate(`document.querySelector("[data-providers-prompt]").type`),
					"password",
				);
				await w.page.browser.click("[data-providers-show]");
				await w.page.browser.wait(`document.querySelector("[data-providers-prompt]").type === "text"`);
				await w.page.browser.type(`[data-providers-prompt]`, "sk-browser");
				await w.page.browser.click("[data-providers-submit]");
				// One form, one Make: the sheet's name above the sign-in, Make once the attempt is done.
				await w.shows("[data-things-make-name-open]");
				await w.shows("[data-things-make-go]:not([disabled])");
				await w.page.browser.click("[data-things-make-go]");
				await w.page.browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
				assert.equal(await w.page.browser.evaluate("location.href"), at, "the page never navigated");
				const made = await w.page.browser.text("[data-added]");
				await w.probe("settings-thing", { t: made });
				// Its status in the face's head (the kind's Status part), its models counted in its Settings part.
				await w.shows(`[data-providers-status="signedIn"]`);
				await w.shows("[data-providers-settings] [data-providers-models-open]");
				assert.ok(
					Number(await w.page.browser.text("[data-providers-models-open] [class*='value']")) > 0,
					"its models counted",
				);
				await w.shows("[data-providers-sign-in-again]");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("lets a text question be answered blank when the flow allows it (Copilot's github.com; Astra)", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], ...LOOKS[0]! });
		try {
			await w.probe("add");
			await w.shows("[data-things-make-choices]");
			await w.page.browser.type("[data-things-add-query]", "copilot");
			await w.shows(`[data-things-make="pi.providers.github-copilot"]`);
			await w.page.browser.click(`[data-things-make="pi.providers.github-copilot"]`);
			// Its first question, before any call to GitHub: the enterprise address, blank for github.com.
			await w.shows(`[data-providers-prompt="text"]`);
			assert.deepEqual(
				await w.page.browser.evaluate(
					`(() => { const form = document.querySelector("[data-providers-prompt]").closest("form"); return [/blank/.test(form.textContent), form.querySelector("[data-providers-submit]").disabled]; })()`,
				),
				[true, false],
			);
		} finally {
			await w.close();
		}
	});
});
