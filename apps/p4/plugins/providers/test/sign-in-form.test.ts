// The sign-in form inside the add dialog, and the made model provider's Settings part, in a browser
// (`sign-in-form.tsx`, `model-provider-settings.tsx`; target §7), at both widths, light and dark, on the real server:
// the "Model providers" kinds offered with `@make:pi.providers.model-provider`; Anthropic's make step
// preselects its first method (OAuth: its question as option buttons, then the provider's address as a link opening a
// new tab, never navigating the page); switching to the API key replaces the attempt; the key is masked with a show
// toggle; the finished attempt makes the thing; its Settings part shows its provider, "Signed in", its models and, for
// its maker (Manage), Sign in again; a login whose key follows an environment variable says so in its status, by the
// variable's name, and that its changes aren't picked up while the server doesn't follow it; pi-ai's texts in the
// person's words (Anthropic's way of signing in asked plainly, a code from an older sign-in said with what to do, Try
// again going on with the way the person picked: `pi-ai-texts.ts`). Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { BUILT_IN_MODEL_PROVIDERS } from "@earendil-works/p4/v1/providers";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { EnvLogins } from "@earendil-works/p4/v1/server/providers";
import { BROWSER_SKIP, type PageWorld, pageWorld } from "@earendil-works/p4/v1/testing";

import { LOOKS, THINGS_PROBE } from "../../../test/page-tools.ts";

const KIND = "pi.providers.anthropic";

/** A login following `ANTHROPIC_API_KEY` in `w`'s Team, made from the login import's hand-over, its Settings shown. */
async function envLogin(w: PageWorld): Promise<void> {
	const Kind = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === KIND)!;
	assert.ok(w.party.kind === "person");
	const { person } = w.party;
	const thing = await w.page.server.host.root(async (ctx) => {
		// The login import's hand-over: a finished sign-in held with its source.
		const signIns = await ctx.get(CredentialSignIns, { person });
		const attempt = await signIns.hold(
			{
				flow: flowOf(Kind),
				credential: { type: "api_key", key: "sk-env" },
				source: { kind: "env", variable: "ANTHROPIC_API_KEY" },
			},
			ctx,
		);
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person } as const;
		return (await makeThing(things, Kind, { workspace: w.team, name: "Anthropic", input: { attempt }, by }, ctx))
			.thing;
	}, context);
	await w.probe("settings-thing", { t: thing });
	await w.shows(`[data-providers-source="env"]`);
}

describe("a login following an environment variable", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		it(`says so in its status, by the variable's name (${look.viewport.width}px, ${look.colorScheme})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], ...look });
			try {
				await envLogin(w);
				assert.match(
					await w.page.browser.text("[data-providers-status]"),
					/Signed in · From environment variable ANTHROPIC_API_KEY$/,
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`says changes aren't picked up while the variable isn't followed (${look.viewport.width}px, ${look.colorScheme})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], ...look });
			try {
				await envLogin(w);
				// The login import's word that the login shell's watch stopped.
				await w.page.server.host.root(
					async (ctx) => (await ctx.get(EnvLogins, {})).notFollowed({ variables: ["ANTHROPIC_API_KEY"] }, ctx),
					context,
				);
				await w.shows(`[data-providers-followed="false"]`);
				assert.equal(
					await w.page.browser.text("[data-providers-status]"),
					"Signed in · From environment variable ANTHROPIC_API_KEY · changes aren't picked up until Pi restarts",
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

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
					`(() => { const form = document.querySelector("[data-providers-prompt]").closest("form"); return [/Leave it empty for github\\.com/.test(form.textContent), form.querySelector("[data-providers-submit]").disabled]; })()`,
				),
				[true, false],
			);
		} finally {
			await w.close();
		}
	});
});

describe("pi-ai's sign-in texts in the person's words", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		it(`asks Anthropic's way of signing in plainly, says a code from an older sign-in, and Try again goes on where it was (${look.viewport.width}px, ${look.colorScheme})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], ...look });
			const b = w.page.browser;
			try {
				await w.probe("add");
				await w.shows("[data-things-make-choices]");
				await b.type("[data-things-add-query]", "anthropic");
				await w.shows(`[data-things-make="${KIND}"]`);
				await b.click(`[data-things-make="${KIND}"]`);
				// pi-ai's own choice ("Select Anthropic login method:", "Browser login (default)", "Copy code login
				// (headless)") in plain words.
				await w.shows(`[data-providers-option="copy_code"]`);
				const form = `[data-providers-sign-in="${KIND}"]`;
				assert.match(await b.text(form), /How do you want to sign in\?/);
				assert.doesNotMatch(await b.text(form), /Select Anthropic login method|headless/);
				assert.match(await b.text(`[data-providers-option="browser"]`), /^Sign in with your browser/);
				assert.match(await b.text(`[data-providers-option="copy_code"]`), /^Paste a code instead/);
				await b.click(`[data-providers-option="copy_code"]`);
				await w.shows(`[data-providers-prompt="manual_code"]`);
				const question = "Paste the code Anthropic shows after you sign in.";
				assert.match(await b.text(form), /Sign in there, then copy the code Anthropic shows\./);
				assert.match(await b.text(`[data-providers-question="manual_code"]`), new RegExp(question));
				assert.equal(
					await b.evaluate(`document.querySelector("[data-providers-prompt]").getAttribute("aria-label")`),
					question,
				);
				// A code whose state is not this sign-in's: pi-ai's "OAuth state mismatch", said with what to do.
				await b.type("[data-providers-prompt]", "abc#not-this-sign-in");
				await b.click("[data-providers-submit]");
				await w.shows("[data-providers-retry]");
				assert.equal(
					await b.text(`${form} [data-error-line]`),
					"That code belongs to an older sign-in. Open Anthropic again and paste the new code.",
				);
				assert.equal(await b.evaluate(`document.querySelector("[data-providers-detail]")`), null);
				// Try again answers pi-ai's choice as the person did: straight to the new address and the code's question.
				await b.click("[data-providers-retry]");
				await w.shows(`[data-providers-attempt="working"] [data-providers-prompt="manual_code"]`);
				await w.shows(`[data-providers-attempt="working"] [data-providers-open]`);
				assert.equal(await b.evaluate(`document.querySelector("[data-providers-option]")`), null);
				assert.deepEqual(b.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
