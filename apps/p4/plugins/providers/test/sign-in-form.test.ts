// The sign-in form inside the add dialog, and the made model provider's Settings part, in a browser
// (`sign-in-form.tsx`, `model-provider-settings.tsx`; target §7), at both widths, light and dark, on the real server:
// the "Model providers" kinds offered with `@make:pi.providers.model-provider`; Anthropic's make step
// preselects its first method (OAuth: its question as option buttons, then the provider's address as a link opening a
// new tab, never navigating the page); switching to the API key replaces the attempt; the key is masked with a show
// toggle; the finished attempt makes the thing; its Settings part shows its provider, "Signed in", its models and, for
// its maker (Manage), Sign in again. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { ModelProviderV1 } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, ids } from "@earendil-works/p4/v1/testing";
import { LOOKS, pageWorld } from "../../things/test/page-world.ts";
import { storedProvider } from "./server-world.ts";

const KIND = "pi.providers.anthropic";

describe("signing in to make a model provider", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		it(`makes an Anthropic model provider with an API key; its Settings part (${look.viewport.width}px, ${look.colorScheme})`, async () => {
			const w = await pageWorld({ ...look });
			try {
				await w.probe("add");
				await w.shows("[data-things-add-thing]");
				await w.page.browser.type("[data-things-add-query]", "anthropic");
				await w.shows(`[data-things-make="${KIND}"]`);
				await w.page.browser.click(`[data-things-make="${KIND}"]`);
				// OAuth first: its question, then the provider's address in a new tab.
				await w.shows(`[data-auth-sign-in="${KIND}"] [data-auth-option="copy_code"]`);
				await w.page.browser.click(`[data-auth-option="copy_code"]`);
				await w.shows("[data-auth-open]");
				const at = await w.page.browser.evaluate("location.href");
				assert.deepEqual(
					await w.page.browser.evaluate(
						`(() => { const a = document.querySelector("[data-auth-open]"); return [a.target, a.rel]; })()`,
					),
					["_blank", "noopener"],
				);
				// The API key instead: the attempt replaced, the key masked until shown.
				await w.page.browser.click(`[data-auth-method-item="api_key"]`);
				await w.shows(`[data-auth-prompt="secret"]`);
				assert.equal(
					await w.page.browser.evaluate(`document.querySelector("[data-auth-prompt]").type`),
					"password",
				);
				await w.page.browser.click("[data-auth-show]");
				await w.page.browser.wait(`document.querySelector("[data-auth-prompt]").type === "text"`);
				await w.page.browser.type(`[data-auth-prompt]`, "sk-browser");
				await w.page.browser.click("[data-auth-submit]");
				// One form, one Make: the sheet's name above the sign-in, Make once the attempt is done.
				await w.shows("[data-things-make-name]");
				await w.shows("[data-providers-make]:not([disabled])");
				await w.page.browser.click("[data-providers-make]");
				await w.page.browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
				assert.equal(await w.page.browser.evaluate("location.href"), at, "the page never navigated");
				const made = await w.page.browser.text("[data-added]");
				await w.probe("settings-thing", { t: made });
				await w.shows(`[data-providers-settings] [data-providers-status="signedIn"]`);
				assert.ok(
					((await w.page.browser.evaluate(
						`document.querySelectorAll("[data-providers-model]").length`,
					)) as number) > 0,
					"its models listed",
				);
				await w.shows("[data-providers-sign-in-again]");
				const store = { path: join(w.page.server.dataDir, "server", "store.sqlite") };
				const provider = ids.thing(made, ModelProviderV1);
				const before = storedProvider(store, provider)?.token;
				assert.ok(typeof before === "string");
				await w.page.browser.click("[data-providers-sign-in-again]");
				await w.shows('[data-auth-method-item="api_key"]');
				await w.page.browser.click('[data-auth-method-item="api_key"]');
				await w.shows('[data-auth-prompt="secret"]');
				await w.page.browser.type("[data-auth-prompt]", "sk-browser-reconnected");
				await w.page.browser.click("[data-auth-submit]");
				await w.page.browser.wait('document.querySelector("[data-auth-sign-in]") === null');
				await w.shows('[data-providers-status="signedIn"]');
				const after = storedProvider(store, provider)?.token;
				assert.ok(typeof after === "string" && after !== before, "sign-in again did not replace the credential");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("lets a text question be answered blank when the flow allows it (Copilot's github.com; Astra)", async () => {
		const w = await pageWorld({ ...LOOKS[0]! });
		try {
			await w.probe("add");
			await w.shows("[data-things-add-thing]");
			await w.page.browser.type("[data-things-add-query]", "copilot");
			await w.shows(`[data-things-make="pi.providers.github-copilot"]`);
			await w.page.browser.click(`[data-things-make="pi.providers.github-copilot"]`);
			// Its first question, before any call to GitHub: the enterprise address, blank for github.com.
			await w.shows(`[data-auth-prompt="text"]`);
			assert.deepEqual(
				await w.page.browser.evaluate(
					`(() => { const form = document.querySelector("[data-auth-prompt]").closest("form"); return [/blank/.test(form.textContent), form.querySelector("[data-auth-submit]").disabled]; })()`,
				),
				[true, false],
			);
		} finally {
			await w.close();
		}
	});
});
