// The sign-in form inside the add dialog, and the made model provider's Settings part, in a browser
// (`sign-in-form.tsx`, `model-provider-settings.tsx`; target §7), at both widths, light and dark, on the real server:
// the "Model providers" kinds offered with `@make:pi.providers.model-provider`; Anthropic's make step shows its methods
// as rows, no Sign in press, each row starting its own (OAuth: its choice answered with its default, then the provider's
// address as a link opening a new tab, never navigating the page); the API key's row ends that attempt; the key is masked with a show
// toggle; Make uses the finished attempt; its Settings part shows its provider, "Signed in", its models and, for
// its maker (Manage), Sign in again; pi-ai's texts in the person's words (`pi-ai-texts.ts`: Anthropic's other way under
// "Doesn't work?" and its way of signing in asked plainly, a code from an older sign-in said with what to do, Try again going on
// with the way the person picked and Sign in another way asking again); Try again asking again after a way the provider
// doesn't offer, and after an attempt this page made no choice in; Anthropic's browser login on this loopback page
// (pi-ai listening on the server's loopback): the browser's return finishes it by itself, and the address pasted under
// "Doesn't work?", whole or as `code#state`, does too (the page that can't come back: `auth/test/sign-in-form.component.test.tsx`).
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { builtInModelProviders } from "@earendil-works/pi-roam/v1/providers";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { BROWSER_SKIP, type PageWorld, pageWorld, within } from "@earendil-works/pi-roam/v1/testing";

import { LOOKS, THINGS_PROBE } from "../../../test/page-tools.ts";

const KIND = "pi.providers.anthropic";
const Anthropic = builtInModelProviders().find(({ name }) => name === KIND)!;

/** A disabled Make and its hint must not compete with Sign in or Continue. */
const MAKE_VISIBLE =
	'[...document.querySelectorAll("[data-things-make-go], [data-things-make-missing]")].some(el => el.checkVisibility())';

/** A completed key sign-in in another tab, not a press in the add sheet. */
async function signedInElsewhere(w: PageWorld) {
	return w.page.server.host.root(async (ctx) => {
		const sign = await ctx.get(CredentialSignIns, { person: w.party.person });
		const attempt = await sign.start({ flow: flowOf(Anthropic), method: "api_key" }, ctx);
		const asking = await until(
			sign.attempt,
			(now) => now?.attempt === attempt && now.status === "working" && now.prompt?.type === "secret",
			within("the key question", ctx),
		);
		assert.ok(asking?.status === "working" && asking.prompt);
		await sign.answer({ prompt: asking.prompt.prompt, value: "sk-local-fixture" }, ctx);
		await until(
			sign.attempt,
			(now) => now?.attempt === attempt && now.status === "done",
			within("the finished sign-in", ctx),
		);
		return attempt;
	}, context);
}

/** The sheet has only one primary action, and a successful sign-in alone never creates a provider. */
async function makeSignedIn(w: PageWorld) {
	const b = w.page.browser;
	await b.settled("[data-things-make-go]:enabled");
	assert.equal(await b.text("[data-providers-done]"), "Signed in");
	assert.ok(await w.gone("[data-providers-start], [data-providers-submit]"));
	assert.equal(await b.text("[data-things-make-go]"), "Make");
	assert.equal(await b.text("[data-added]"), "");
	await b.click("[data-things-make-go]");
	await b.wait('document.querySelector("[data-added]").textContent !== ""');
}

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
				// Its ways as rows, no Sign in press between: OAuth's row starts it, its choice answered with its default
				// (the browser login, never shown), then the provider's address as a link to a new tab (docs/page.md, "Back
				// and history"). The press's own tab is refused here and the link's click stopped last on `window`, so no
				// tab loads Anthropic's page.
				const oauth = `[data-providers-sign-in="${KIND}"] [data-providers-method-item="oauth"]`;
				await w.shows(oauth);
				assert.ok(await w.gone("[data-providers-start]"), "no Sign in press");
				assert.equal(await w.page.browser.evaluate(MAKE_VISIBLE), false);
				await w.page.browser.evaluate("window.open = () => null");
				await w.page.browser.settled(oauth);
				await w.page.browser.click(oauth);
				await w.shows("[data-providers-open]");
				assert.equal(await w.gone("[data-providers-option]"), true, "no choice shown");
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
				// The API key's row instead: the browser attempt ended, the key masked until shown.
				await w.page.browser.click(`[data-providers-method-item="api_key"]`);
				await w.shows(`[data-providers-prompt="secret"]`);
				assert.equal(
					await w.page.browser.evaluate(`document.querySelector("[data-providers-prompt]").type`),
					"password",
				);
				assert.equal(await w.page.browser.text("[data-providers-submit]"), "Continue");
				assert.equal(await w.page.browser.evaluate(MAKE_VISIBLE), false);
				const submit = await w.page.browser.box("[data-providers-submit]");
				const cancel = await w.page.browser.box("[data-providers-cancel]");
				if (look.viewport.phone) {
					assert.ok(cancel.y >= submit.y + submit.height, "Cancel sits below Continue on a phone");
				} else {
					assert.equal(cancel.y, submit.y, "Cancel sits beside Continue on desktop");
					assert.ok(cancel.x + cancel.width <= submit.x, "Cancel comes first");
					assert.ok(
						await w.page.browser.evaluate(
							'document.querySelector("[data-providers-cancel]").nextElementSibling.matches("[data-providers-submit]")',
						),
						"keyboard order matches",
					);
				}
				await w.page.browser.click("[data-providers-show]");
				await w.page.browser.wait(`document.querySelector("[data-providers-prompt]").type === "text"`);
				await w.page.browser.type(`[data-providers-prompt]`, "sk-browser");
				await w.page.browser.click("[data-providers-submit]");
				await w.page.browser.settled("[data-things-make-go]:enabled");
				await w.page.browser.wait('document.activeElement.matches(":focus:has(> [data-providers-done])")');
				for (const type of ["keyDown", "keyUp"])
					await w.page.browser.call("Input.dispatchKeyEvent", {
						type,
						key: "Tab",
						code: "Tab",
						windowsVirtualKeyCode: 9,
					});
				assert.ok(
					await w.page.browser.evaluate('document.activeElement.matches("[data-things-make-go]:focus-visible")'),
				);
				await makeSignedIn(w);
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

	it("does not adopt a finished sign-in from another tab, even after reopening", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		const b = w.page.browser;
		try {
			const attempt = await signedInElsewhere(w);
			await makeStep(w, "anthropic", KIND);
			for (let i = 0; i < 2; i++) {
				await b.settled('[data-providers-method-item="api_key"]');
				assert.ok(await w.gone("[data-providers-done], [data-things-make-go]:enabled"));
				await b.click("[data-things-make-back]");
				await b.settled(`[data-things-make="${KIND}"]`);
				if (i === 0) await b.click(`[data-things-make="${KIND}"]`);
			}
			assert.equal(await b.text("[data-added]"), "");
			assert.equal(
				await w.page.server.host.root(
					async (ctx) => (await ctx.get(CredentialSignIns, { person: w.party.person })).attempt.value?.attempt,
					context,
				),
				attempt,
			);
			assert.deepEqual(b.errors, []);
		} finally {
			await w.close();
		}
	});

	it("requires a fresh press after a missing name holds the add, even across a method change", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		const b = w.page.browser;
		const rename = async (text: string) => {
			await b.settled("[data-things-make-name-open]");
			await b.click("[data-things-make-name-open]");
			await b.wait('document.activeElement?.hasAttribute("data-things-make-name")');
			await b.evaluate("document.activeElement.select()");
			await b.call("Input.insertText", { text });
			await b.enter();
		};
		try {
			await makeStep(w, "anthropic", KIND);
			await b.evaluate("window.open = () => null");
			await b.settled('[data-providers-method-item="api_key"]');
			await b.click('[data-providers-method-item="api_key"]');
			// The key question grows the centred dialog: OAuth moves under Rename's old centre.
			await w.shows('[data-providers-prompt="secret"]');
			await rename("  ");
			await w.shows("[data-things-make-missing]");
			await b.settled("[data-providers-prompt]");
			await b.type("[data-providers-prompt]", "sk-fixture");
			await b.enter();
			await w.shows("[data-providers-done]");
			await w.shows("[data-things-make-go]:disabled");
			await rename("My provider");
			await w.shows("[data-things-make-go]:enabled");
			assert.equal(await b.text("[data-things-make-go]"), "Make");
			// The dialog resizes as the form changes. Activate the choices without aiming at moving rows: each starts its
			// method, the API key's last.
			for (const method of ["oauth", "api_key"]) {
				const row = `[data-providers-method-item="${method}"]`;
				await b.evaluate(`document.querySelector('${row}').click()`);
				await w.shows(`${row}[aria-current="true"]`);
			}
			await b.wait(
				'document.querySelector("[data-providers-prompt]") || document.querySelector("[data-added]").textContent',
			);
			assert.equal(await b.text("[data-added]"), "");
			assert.ok(await w.gone("[data-providers-done], [data-things-make-go]:enabled"));
			await b.settled("[data-providers-prompt]");
			await b.type("[data-providers-prompt]", "sk-another");
			await b.enter();
			await makeSignedIn(w);
			const added = await w.store((store, ctx) => store.madeBy(w.party, Anthropic.name, ctx));
			assert.deepEqual(
				added.map((row) => row.name),
				["My provider"],
			);
			assert.deepEqual(b.errors, []);
		} finally {
			await w.close();
		}
	});

	it("lets a text question be answered blank when the flow allows it (Copilot's github.com; Astra)", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], ...LOOKS[0]! });
		try {
			await w.probe("add");
			await w.shows("[data-things-make-choices]");
			await w.page.browser.type("[data-things-add-query]", "copilot");
			await w.shows(`[data-things-make="pi.providers.github-copilot"]`);
			await w.page.browser.click(`[data-things-make="pi.providers.github-copilot"]`);
			await w.page.browser.evaluate("window.open = () => null");
			await w.page.browser.settled('[data-providers-method-item="oauth"]');
			await w.page.browser.click('[data-providers-method-item="oauth"]');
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

/** The add sheet's make step of `kind` (its list shown first: the dialog grows as it comes, moving the field). */
async function makeStep(w: PageWorld, query: string, kind: string): Promise<void> {
	const b = w.page.browser;
	await w.probe("add");
	await w.shows("[data-things-make-choices]");
	await b.settled("[data-things-add-query]");
	await b.type("[data-things-add-query]", query);
	await w.shows(`[data-things-make="${kind}"]`);
	await b.settled(`[data-things-make="${kind}"]`);
	await b.click(`[data-things-make="${kind}"]`);
}

/**
 * Starts OAuth (the provider's tab refused: no page leaves for the provider): its row in the add sheet, Sign in then
 * its method in Settings; then, once it waits in the browser, picks "Doesn't work?"'s other way `option`; what that way
 * said.
 */
async function otherWay(w: PageWorld, from: "add" | "settings", option: string): Promise<string> {
	const b = w.page.browser;
	await b.evaluate("window.open = () => null");
	if (from === "settings") {
		await w.shows("[data-providers-start]");
		await b.settled("[data-providers-start]");
		await b.click("[data-providers-start]");
		await b.settled('[data-providers-method-start="oauth"]');
		await b.click('[data-providers-method-start="oauth"]');
	} else {
		await b.settled('[data-providers-method-item="oauth"]');
		await b.click('[data-providers-method-item="oauth"]');
	}
	await w.shows("[data-providers-doesnt-work]");
	await b.settled("[data-providers-doesnt-work]");
	await b.click("[data-providers-doesnt-work]");
	await w.shows(`[data-providers-other="${option}"]`);
	await b.settled(`[data-providers-other="${option}"]`);
	const said = await b.text(`[data-providers-other="${option}"]`);
	await b.click(`[data-providers-other="${option}"]`);
	return said;
}

describe("pi-ai's sign-in texts in the person's words", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		it(`asks Anthropic's way of signing in plainly, says a code from an older sign-in, Try again goes on where it was, another way asks again (${look.viewport.width}px, ${look.colorScheme})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], ...look });
			const b = w.page.browser;
			try {
				await makeStep(w, "anthropic", KIND);
				// pi-ai's own choice ("Select Anthropic login method:", "Browser login (default)", "Copy code login
				// (headless)"): its default answered at once, its other way under "Doesn't work?" in plain words.
				const form = `[data-providers-sign-in="${KIND}"]`;
				assert.equal(await otherWay(w, "add", "copy_code"), "Paste a code instead");
				await w.shows(`[data-providers-prompt="manual_code"]`);
				assert.doesNotMatch(await b.text(form), /Select Anthropic login method|headless/);
				// The question says it all under the step: pi-ai's note repeating it is left out, so is its `code#state`.
				const question = "Sign in there, then paste the code Anthropic shows.";
				assert.doesNotMatch(await b.text(form), /copy the code/);
				assert.match(await b.text(`[data-providers-question="manual_code"]`), new RegExp(question));
				assert.deepEqual(
					await b.evaluate(
						`(({ placeholder }) => [document.querySelector("[data-providers-prompt]").getAttribute("aria-label"), placeholder])(document.querySelector("[data-providers-prompt]"))`,
					),
					[question, ""],
				);
				// A code whose state is not this sign-in's: pi-ai's "OAuth state mismatch", said with what to do.
				await b.type("[data-providers-prompt]", "abc#not-this-sign-in");
				await b.click("[data-providers-submit]");
				await w.shows(`[data-providers-retry="same"]`);
				assert.equal(
					await b.text(`${form} [data-error-line]`),
					"That code is from an earlier attempt to sign in. Try again, then paste the new code.",
				);
				assert.equal(await b.evaluate(`document.querySelector("[data-providers-detail]")`), null);
				// Try again answers pi-ai's choice as the person did: straight to the new address and the code's question.
				await b.click(`[data-providers-retry="same"]`);
				await w.shows(`[data-providers-attempt="working"] [data-providers-prompt="manual_code"]`);
				await w.shows(`[data-providers-attempt="working"] [data-providers-open]`);
				assert.equal(await b.evaluate(`document.querySelector("[data-providers-option]")`), null);
				// Wrong again; this time another way: the choice is asked, in plain words, the browser's way among it.
				await b.type("[data-providers-prompt]", "abc#not-this-sign-in");
				await b.click("[data-providers-submit]");
				await w.shows("[data-providers-other-way]");
				await b.click("[data-providers-other-way]");
				await w.shows(`[data-providers-option="browser"]`);
				assert.match(await b.text(form), /How do you want to sign in\?/);
				assert.match(await b.text(`[data-providers-option="browser"]`), /^Sign in with your browser/);
				assert.match(await b.text(`[data-providers-option="copy_code"]`), /^Paste a code instead/);
				assert.deepEqual(b.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

describe("Try again", { skip: BROWSER_SKIP }, () => {
	it("asks again after a way the provider doesn't offer, so the browser's way can be picked (Astra, Opus)", async () => {
		// OpenAI Codex's device code request answers 404: "not enabled for this server". Only that request is answered
		// here; the page's own requests go to the test server.
		const real = globalThis.fetch;
		let requests = 0;
		globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
			const url = new URL(input instanceof Request ? input.url : input);
			if (url.pathname === "/api/accounts/deviceauth/usercode") {
				requests++;
				return new Response("", { status: 404 });
			}
			if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") throw new Error("no network in this test");
			return real(input, init);
		};
		const w = await pageWorld({ plugins: [THINGS_PROBE], ...LOOKS[0]! });
		const b = w.page.browser;
		try {
			await makeStep(w, "OpenAI Codex", "pi.providers.openai-codex");
			await otherWay(w, "add", "device_code");
			await w.shows(`[data-providers-retry="choose"]`);
			assert.match(await b.text("[data-error-line]"), /Sign in with your browser instead\.$/);
			assert.equal(await b.evaluate(`document.querySelector("[data-providers-other-way]")`), null);
			await b.click(`[data-providers-retry="choose"]`);
			await w.shows(`[data-providers-attempt="working"] [data-providers-option="browser"]`);
			assert.equal(requests, 1, "Try again sent no second device code request by itself");
			assert.deepEqual(b.errors, []);
		} finally {
			globalThis.fetch = real;
			await w.close();
		}
	});

	// The choice of way is the attempt's, answered on the server (page audit round 2, auth-small-1 M4): Try again repeats
	// the ended attempt's own answer wherever it was given, never an older attempt's this page made (Astra).
	it("repeats the ended attempt's own choice of way, made on another device, never this page's older one", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], ...LOOKS[0]! });
		const b = w.page.browser;
		try {
			// Settings resumes matching attempts. The add sheet only accepts sign-ins it started.
			const login = await signedInElsewhere(w);
			const thing = await w.store((store, ctx) =>
				store.make(
					{ kind: Anthropic.name, name: "Anthropic", workspace: w.team, by: w.party, input: { attempt: login } },
					ctx,
				),
			);
			await w.probe("settings-thing", { t: thing });
			await otherWay(w, "settings", "copy_code");
			await w.shows(`[data-providers-prompt="manual_code"]`);
			// The person's other device starts its own attempt, picks the browser's way, and pastes an old address.
			assert.ok(w.party.kind === "person");
			const { person } = w.party;
			await w.page.server.host.root(async (ctx) => {
				const sign = await ctx.get(CredentialSignIns, { person });
				const attempt = await sign.start({ flow: flowOf(Anthropic), method: "oauth", way: { kind: "ask" } }, ctx);
				for (const [type, value] of [
					["select", "browser"],
					["manual_code", "code#old"],
				] as const) {
					const asked = await until(
						sign.attempt,
						(now) => now?.attempt === attempt && now.status === "working" && now.prompt?.type === type,
						within(`the other device's ${type}`, ctx),
					);
					assert.ok(asked?.status === "working" && asked.prompt !== null);
					await sign.answer({ prompt: asked.prompt.prompt, value }, ctx);
				}
			}, context);
			await w.shows(`[data-providers-retry="same"]`);
			assert.match(await b.text("[data-error-line]"), /^That address is from an earlier attempt to sign in\./);
			await b.click(`[data-providers-retry="same"]`);
			await w.shows(`[data-providers-attempt="working"]`);
			const again = await w.page.server.host.root(async (ctx) => {
				const sign = await ctx.get(CredentialSignIns, { person });
				return until(
					sign.attempt,
					(now) => now?.status === "working" && now.chose !== null,
					within("the new attempt's choice", ctx),
				);
			}, context);
			assert.equal(again?.chose?.option, "browser", "the ended attempt's own choice, not this page's copy_code");
			assert.deepEqual(b.errors, []);
		} finally {
			await w.close();
		}
	});
});

/**
 * Anthropic's token endpoint answering every exchange with tokens (the page's own requests go to the test server); the
 * codes it was sent. Restored by `restore`.
 */
function anthropicTokens(): { readonly codes: string[]; restore(): void } {
	const real = globalThis.fetch;
	const codes: string[] = [];
	globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
		const url = new URL(input instanceof Request ? input.url : input);
		if (url.href === "https://platform.claude.com/v1/oauth/token") {
			// pi-ai's exchange: a JSON body.
			codes.push((JSON.parse(String(init?.body)) as { readonly code: string }).code);
			return Response.json({ access_token: "at", refresh_token: "rt", expires_in: 3600 });
		}
		if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") throw new Error("no network in this test");
		return real(input, init);
	};
	return {
		codes,
		restore: () => {
			globalThis.fetch = real;
		},
	};
}

/** Presses OAuth on Anthropic's make step (the provider's tab refused): where its browser comes back, with its state. */
async function anthropicWaiting(w: PageWorld): Promise<{ readonly back: string; readonly state: string }> {
	const b = w.page.browser;
	await makeStep(w, "anthropic", KIND);
	await b.evaluate("window.open = () => null");
	await b.settled('[data-providers-method-item="oauth"]');
	await b.click('[data-providers-method-item="oauth"]');
	await w.shows("[data-providers-open]");
	const open = new URL(String(await b.evaluate(`document.querySelector("[data-providers-open]").href`)));
	return { back: open.searchParams.get("redirect_uri") ?? "", state: open.searchParams.get("state") ?? "" };
}

describe("Anthropic's browser login on a loopback page", { skip: BROWSER_SKIP }, () => {
	it("waits for an explicit add when the browser returns during a rename", async () => {
		const tokens = anthropicTokens();
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		const b = w.page.browser;
		try {
			const { back, state } = await anthropicWaiting(w);
			await b.settled("[data-things-make-name-open]");
			await b.click("[data-things-make-name-open]");
			await b.wait('document.activeElement?.hasAttribute("data-things-make-name")');
			await b.evaluate("document.activeElement.select()");
			await b.call("Input.insertText", { text: "My" });
			assert.equal((await fetch(`${back}?code=returned&state=${state}`)).status, 200);
			await b.wait(
				'document.querySelector("[data-things-make-go]:enabled") || document.querySelector("[data-added]").textContent',
			);
			assert.equal(await b.text("[data-added]"), "", "the partial name was not submitted");
			assert.equal(await b.evaluate('document.activeElement?.hasAttribute("data-things-make-name")'), true);
			await b.call("Input.insertText", { text: " provider" });
			await b.enter();
			await makeSignedIn(w);
			const added = await w.store((store, ctx) => store.madeBy(w.party, Anthropic.name, ctx));
			assert.deepEqual(
				added.map((row) => row.name),
				["My provider"],
			);
			assert.deepEqual(b.errors, []);
		} finally {
			tokens.restore();
			await w.close();
		}
	});

	for (const look of [LOOKS[0]!, LOOKS[2]!]) {
		const width = look.viewport.width;
		it(`finishes by the browser's return to pi-ai's loopback listener, then waits for Make (${width}px)`, async () => {
			const tokens = anthropicTokens();
			const w = await pageWorld({ plugins: [THINGS_PROBE], ...look });
			const b = w.page.browser;
			try {
				const { back, state } = await anthropicWaiting(w);
				assert.match(back, /^http:\/\/localhost:\d+\/callback$/);
				assert.equal(await w.gone("[data-providers-question]"), true, "no step to paste");
				assert.match(await b.text(`[data-providers-attempt="working"]`), /Waiting for you to sign in…$/);
				await w.shows("[data-providers-doesnt-work]");
				// The browser's return, as a browser on this machine makes it.
				assert.equal((await fetch(`${back}?code=returned&state=${state}`)).status, 200);
				await makeSignedIn(w);
				assert.deepEqual(tokens.codes, ["returned"]);
				assert.deepEqual(b.errors, []);
			} finally {
				tokens.restore();
				await w.close();
			}
		});

		// The whole address on one width, `code#state` on the other.
		const [shape, pasted] =
			look === LOOKS[0]
				? (["whole", (back: string, state: string) => `${back}?code=pasted&state=${state}`] as const)
				: (["code#state", (_back: string, state: string) => `pasted#${state}`] as const);
		it(`takes the address pasted under "Doesn't work?", ${shape} (${width}px)`, async () => {
			const tokens = anthropicTokens();
			const w = await pageWorld({ plugins: [THINGS_PROBE], ...look });
			const b = w.page.browser;
			try {
				const { back, state } = await anthropicWaiting(w);
				await w.shows("[data-providers-doesnt-work]");
				await b.settled("[data-providers-doesnt-work]");
				await b.click("[data-providers-doesnt-work]");
				await w.shows("[data-providers-doesnt-work-ways] [data-providers-prompt]");
				await b.settled("[data-providers-doesnt-work-ways] [data-providers-prompt]");
				await b.type("[data-providers-doesnt-work-ways] [data-providers-prompt]", pasted(back, state));
				await b.click("[data-providers-doesnt-work-ways] [data-providers-submit]");
				await makeSignedIn(w);
				assert.deepEqual(tokens.codes, ["pasted"]);
				assert.deepEqual(b.errors, []);
			} finally {
				tokens.restore();
				await w.close();
			}
		});
	}
});
