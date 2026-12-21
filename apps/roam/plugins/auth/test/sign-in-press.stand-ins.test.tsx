// The sign-in press (`sign-in-press.tsx`, `SignInPress` from `/v1/web/auth`) on page stand-ins, over a browser flow
// that waits on the provider's page: the caller's card at rest starts the sign-in, waiting while the attempt works
// (its Cancel cancels the attempt and the card is at rest again), done once the attempt is, the attempt handed to
// `onDone`; while the wait is on the provider's page the card says it waits until the attempt has the provider's
// address, then the steps under the card show it as a link with "Waiting for you to sign in…" under it (the way there
// where the host or the browser refused the tab), the card told a step shows there; the flow's paste-back fallback
// where the browser comes back by itself under the form's "Doesn't work?" instead; the paste asked under the card
// where it can't.
// "Doesn't work?" under the card unfolds in place, takes the address the browser ended on (folding once taken) and
// starts the attempt again by the choice's other way. With several methods the card's press opens them instead, the
// state's options the card places inside itself (the first focused; Escape among them or the card's fold folds them),
// and the pick starts one: a key's method asks for the key under the card, the card told a step asks there.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInValue,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import {
	type Attempt,
	type AttemptId,
	CredentialSignIn,
	type FlowChoice,
	type FlowName,
	type PromptId,
} from "../contract.ts";
import type { SignInPressState } from "../contract.web.ts";
import { messages } from "../messages.ts";
import { SignInPressView } from "../sign-in-press.tsx";

// SAFETY: names the stand-in server answers with, as the server's would be.
const FLOW = "pi.providers.openrouter" as FlowName;
// SAFETY: as above.
const ATTEMPT = "attempt-1" as AttemptId;

/** The provider's sign-in page, the attempt's address. */
const PROVIDER = "https://openrouter.ai/auth?callback_url=https%3A%2F%2Fpi.example.com%2Fcallback";

/** The attempt as it stands: working (waiting on the provider's page, nothing asked) or done. */
function attemptOf(status: "working" | "done"): Attempt {
	const common = { attempt: ATTEMPT, flow: FLOW, method: "oauth", thing: null, target: "", chose: null, notices: [] };
	return status === "working" ? { ...common, status, prompt: null } : { ...common, status };
}

/** The attempt waiting on the provider's page, asking for the return address `back` pasted as its fallback. */
function pasteBack(back: string): Attempt {
	return {
		status: "working",
		attempt: ATTEMPT,
		flow: FLOW,
		method: "oauth",
		thing: null,
		target: "",
		chose: null,
		// SAFETY: a prompt id the stand-in server answers with, as the server's would be.
		prompt: {
			prompt: "prompt-1" as PromptId,
			type: "manual_code",
			said: { kind: "known", key: "pasteAddress" },
			returnTo: back,
		},
		notices: [{ type: "auth_url", url: `https://openrouter.ai/auth?callback_url=${encodeURIComponent(back)}` }],
	};
}

/** The attempt waiting on the provider's page by the choice's default way, a code on another device its other way. */
function choosing(): Attempt {
	return {
		...attemptOf("working"),
		chose: {
			option: "browser",
			default: "browser",
			others: [{ option: "device", label: { kind: "known", key: "codeElsewhere" } }],
		},
		notices: [{ type: "auth_url", url: "https://openrouter.ai/auth" }],
	};
}

/** The flow's one method: a sign-in in the browser. */
const BROWSER_ONLY: FlowChoice["methods"] = [
	{ method: "oauth", label: messages.message("withBrowser"), browser: true as const },
];

/** The flow's two methods: a sign-in in the browser, and a key typed in (its label any of Auth's texts). */
const BROWSER_OR_KEY: FlowChoice["methods"] = [
	...BROWSER_ONLY,
	{ method: "key", label: messages.message("pasteCode") },
];

/** The attempt by the key method, asking for the key. */
function askingKey(): Attempt {
	return {
		status: "working",
		attempt: ATTEMPT,
		flow: FLOW,
		method: "key",
		thing: null,
		target: "",
		chose: null,
		// SAFETY: a prompt id the stand-in server answers with, as the server's would be.
		prompt: { prompt: "prompt-1" as PromptId, type: "secret", said: { kind: "theirs", text: "Enter your key" } },
		notices: [],
	};
}

/**
 * The person's sign-ins offering the flow by `methods` (omitted: the browser's alone); a start sets the attempt
 * `started` (by the method started), a cancel clears it.
 */
function signIns(
	attempt: StandInValue<Attempt | null>,
	started: Attempt | ((method: string) => Attempt),
	methods: FlowChoice["methods"] = BROWSER_ONLY,
): StandIn {
	return {
		serve: (host, calls) =>
			host.serve(
				CredentialSignIn,
				(_params, _principal, _admitted, self) => ({
					flows: constant([{ flow: FLOW, methods }]),
					attempt: attempt.watch(self),
					start: async (args) => {
						calls.record({ contract: CredentialSignIn.name, params: {}, method: "start", args });
						attempt.set(typeof started === "function" ? started(args.method) : started);
						return ATTEMPT;
					},
					answer: async (args) => {
						calls.record({ contract: CredentialSignIn.name, params: {}, method: "answer", args });
						return null;
					},
					cancel: async (args) => {
						calls.record({ contract: CredentialSignIn.name, params: {}, method: "cancel", args });
						attempt.set(null);
						return null;
					},
				}),
				{ admit: () => constant(allow({})) },
			),
	};
}

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/**
 * A caller's card for each state of the press, each state a button or a line marked with its kind; choosing, the
 * methods Auth gives it inside (at rest this card leaves them out).
 */
function card(press: SignInPressState) {
	switch (press.kind) {
		case "rest":
			return (
				<button data-press="rest" onClick={press.start} type="button">
					Sign in with OpenRouter
				</button>
			);
		case "choosing":
			return (
				<>
					<button data-press="choosing" onClick={press.cancel} type="button">
						Cancel
					</button>
					{press.options}
				</>
			);
		case "waiting":
			return (
				<button data-asks-here={String(press.asksHere)} data-press="waiting" onClick={press.cancel} type="button">
					Cancel
				</button>
			);
		case "none":
			return <p data-press="none">{press.why}</p>;
		default:
			return <p data-press={press.kind} />;
	}
}

describe("the sign-in press", () => {
	it("starts from the caller's card, waits with Cancel back to rest, and hands a finished attempt on", async () => {
		const attempt = standInValue<Attempt | null>(null);
		const served = signIns(attempt, attemptOf("working"));
		page = await pageStandIns({ builtIns: ["things"], serve: [served] }, context);
		// The provider's tab is `provider-tab.ts`'s to test: none here.
		window.open = () => null;
		const done: AttemptId[] = [];
		page.render(
			<SignInPressView flow={FLOW} name="OpenRouter" onDone={(finished) => done.push(finished)}>
				{card}
			</SignInPressView>,
		);
		await page.user.click(await page.screen.findByRole("button", { name: "Sign in with OpenRouter" }));
		await page.user.click(await page.screen.findByRole("button", { name: "Cancel" }));
		await page.screen.findByRole("button", { name: "Sign in with OpenRouter" });
		const methods = page.log.calls.map(({ method }) => method);
		assert.deepEqual(
			methods.filter((method) => method === "start" || method === "cancel"),
			["start", "cancel"],
		);
		await page.user.click(await page.screen.findByRole("button", { name: "Sign in with OpenRouter" }));
		await page.screen.findByRole("button", { name: "Cancel" });
		assert.ok(document.querySelector(`[data-asks-here="false"]`) !== null, "the card says it waits");
		// Waiting on the provider's page, no address yet: nothing under the card.
		assert.ok(document.querySelector("[data-providers-prompt]") === null, "no prompt");
		assert.ok(document.querySelector("[data-providers-open]") === null, "no address");
		attempt.set(attemptOf("done"));
		await waitFor(() => assert.ok(document.querySelector(`[data-press="done"]`) !== null));
		await waitFor(() => assert.deepEqual(done, [ATTEMPT]));
		assert.deepEqual(page.errors, []);
	});

	it("shows the provider's address as a link under the card once the attempt has one, the tab refused", async () => {
		const attempt = standInValue<Attempt | null>(null);
		page = await pageStandIns({ builtIns: ["things"], serve: [signIns(attempt, attemptOf("working"))] }, context);
		// The host or the browser refuses the tab the press opens (the Mac app's web view, a popup blocker).
		const opens: string[] = [];
		window.open = (url) => {
			opens.push(String(url));
			return null;
		};
		page.render(
			<SignInPressView flow={FLOW} name="OpenRouter" onDone={() => {}}>
				{card}
			</SignInPressView>,
		);
		await page.user.click(await page.screen.findByRole("button", { name: "Sign in with OpenRouter" }));
		await page.screen.findByRole("button", { name: "Cancel" });
		assert.deepEqual(opens, ["about:blank"], "the tab asked for in the press");
		assert.ok(document.querySelector(`[data-asks-here="false"]`) !== null, "the card says it waits");
		attempt.set({ ...attemptOf("working"), notices: [{ type: "auth_url", url: PROVIDER }] });
		const link = await page.screen.findByRole("link", { name: /Open OpenRouter to sign in/ });
		assert.deepEqual([link.getAttribute("href"), link.getAttribute("target")], [PROVIDER, "_blank"]);
		// The steps say it waits, under the link; the card is told so and need not say it.
		assert.equal(
			document.querySelector("[data-providers-attempt='working']")?.textContent,
			"1Open OpenRouter to sign in↗Waiting for you to sign in…",
		);
		assert.ok(document.querySelector(`[data-asks-here="true"]`) !== null, "the card told a step shows under it");
		assert.deepEqual(page.errors, []);
	});

	for (const [where, back, steps] of [
		["comes back to by itself", "https://pi.example.com/_pi-roam/sign-in/callback", false],
		["can't reach", "http://localhost:53692/callback", true],
	] as const)
		it(`asks to paste the return address under the card only where the browser ${where}`, async () => {
			const attempt = standInValue<Attempt | null>(null);
			page = await pageStandIns(
				{ builtIns: ["things"], address: "https://pi.example.com/", serve: [signIns(attempt, pasteBack(back))] },
				context,
			);
			window.open = () => null;
			page.render(
				<SignInPressView flow={FLOW} name="OpenRouter" onDone={() => {}}>
					{card}
				</SignInPressView>,
			);
			await page.user.click(await page.screen.findByRole("button", { name: "Sign in with OpenRouter" }));
			await page.screen.findByRole("button", { name: "Cancel" });
			if (steps)
				await waitFor(() => assert.ok(document.querySelector(`[data-providers-prompt="manual_code"]`) !== null));
			else {
				await page.screen.findByRole("button", { name: "Doesn't work?" });
				assert.ok(document.querySelector("[data-providers-prompt]") === null, "no prompt");
			}
			assert.equal(document.querySelector("[data-providers-doesnt-work]") !== null, !steps, "Doesn't work? offered");
			assert.deepEqual(page.errors, []);
		});
});

describe(`the press's "Doesn't work?"`, () => {
	/** The press on a page at Pi's public address, started, its attempt `started`; the started attempt's source. */
	async function started(attempt: Attempt): Promise<PageStandIns> {
		const source = standInValue<Attempt | null>(null);
		const opened = await pageStandIns(
			{ builtIns: ["things"], address: "https://pi.example.com/", serve: [signIns(source, attempt)] },
			context,
		);
		page = opened;
		window.open = () => null;
		opened.render(
			<SignInPressView flow={FLOW} name="OpenRouter" onDone={() => {}}>
				{card}
			</SignInPressView>,
		);
		await opened.user.click(await opened.screen.findByRole("button", { name: "Sign in with OpenRouter" }));
		await opened.screen.findByRole("button", { name: "Cancel" });
		return opened;
	}

	it("unfolds under the card and takes the address the browser ended on, folding once taken", async () => {
		const back = "https://pi.example.com/_pi-roam/sign-in/callback";
		const opened = await started(pasteBack(back));
		await opened.user.click(await opened.screen.findByRole("button", { name: "Doesn't work?" }));
		const field = await opened.screen.findByRole("textbox", { name: "Paste the address you ended up on" });
		await opened.user.type(field, `${back}?code=pasted`);
		await opened.user.click(await opened.screen.findByRole("button", { name: "Continue" }));
		await waitFor(() => assert.ok(document.querySelector("[data-providers-doesnt-work-ways]") === null, "folded"));
		const answers = opened.log.calls.filter(({ method }) => method === "answer").map(({ args }) => args);
		assert.deepEqual(answers, [{ prompt: "prompt-1", value: `${back}?code=pasted` }]);
		assert.deepEqual(opened.errors, []);
	});

	it("starts the sign-in again by the choice's other way", async () => {
		const opened = await started(choosing());
		await opened.user.click(await opened.screen.findByRole("button", { name: "Doesn't work?" }));
		await opened.user.click(await opened.screen.findByRole("button", { name: "Use a code on another device" }));
		await waitFor(() => assert.ok(document.querySelector("[data-providers-doesnt-work-ways]") === null, "folded"));
		const starts = opened.log.calls.filter(({ method }) => method === "start").map(({ args }) => args);
		assert.deepEqual(starts, [
			{ flow: FLOW, method: "oauth", way: { kind: "default" } },
			{ flow: FLOW, method: "oauth", way: { kind: "option", option: "device" } },
		]);
		assert.deepEqual(opened.errors, []);
	});
});

describe("the press with several methods", () => {
	/** The press over the browser's and the key's methods, rendered with the caller's card; the started attempts. */
	async function offered(): Promise<PageStandIns> {
		const attempt = standInValue<Attempt | null>(null);
		const served = signIns(
			attempt,
			(method) => (method === "key" ? askingKey() : attemptOf("working")),
			BROWSER_OR_KEY,
		);
		// Auth's own facet, so the methods' labels (its messages here) render.
		const opened = await pageStandIns({ builtIns: ["things", "auth"], serve: [served] }, context);
		page = opened;
		window.open = () => null;
		opened.render(
			<SignInPressView flow={FLOW} name="OpenRouter" onDone={() => {}}>
				{card}
			</SignInPressView>,
		);
		return opened;
	}

	/** The method rows under the card, by method. */
	const methodRows = () =>
		[...document.querySelectorAll<HTMLElement>("[data-providers-method-start]")].map(
			(row) => row.dataset.providersMethodStart,
		);

	it("shows the methods under the card, the first focused, and Escape or Cancel folds them, starting nothing", async () => {
		const opened = await offered();
		await opened.user.click(await opened.screen.findByRole("button", { name: "Sign in with OpenRouter" }));
		await opened.screen.findByRole("button", { name: "Sign in with your browser" });
		assert.deepEqual(methodRows(), ["oauth", "key"]);
		assert.ok(
			document.activeElement === opened.screen.getByRole("button", { name: "Sign in with your browser" }),
			"the first method focused",
		);
		await opened.user.keyboard("{Escape}");
		await opened.screen.findByRole("button", { name: "Sign in with OpenRouter" });
		assert.deepEqual(methodRows(), []);
		await opened.user.click(opened.screen.getByRole("button", { name: "Sign in with OpenRouter" }));
		await opened.user.click(await opened.screen.findByRole("button", { name: "Cancel" }));
		await opened.screen.findByRole("button", { name: "Sign in with OpenRouter" });
		assert.deepEqual(methodRows(), []);
		assert.deepEqual(
			opened.log.calls.filter(({ method }) => method === "start"),
			[],
		);
		assert.deepEqual(opened.errors, []);
	});

	it("starts the method picked: the key's asks for the key under the card", async () => {
		const opened = await offered();
		await opened.user.click(await opened.screen.findByRole("button", { name: "Sign in with OpenRouter" }));
		await opened.user.click(await opened.screen.findByRole("button", { name: "Paste a code instead" }));
		await waitFor(() => assert.ok(document.querySelector(`[data-providers-prompt="secret"]`) !== null));
		assert.ok(document.querySelector(`[data-press="waiting"][data-asks-here="true"]`) !== null, "the card waits");
		assert.deepEqual(methodRows(), []);
		const field = opened.screen.getByLabelText("Enter your key");
		await opened.user.type(field, "sk-test");
		await opened.user.click(opened.screen.getByRole("button", { name: "Continue" }));
		const calls = opened.log.calls.filter(({ method }) => method === "start" || method === "answer");
		assert.deepEqual(
			calls.map(({ method, args }) => ({ method, args })),
			[
				{ method: "start", args: { flow: FLOW, method: "key", way: { kind: "default" } } },
				{ method: "answer", args: { prompt: "prompt-1", value: "sk-test" } },
			],
		);
		assert.deepEqual(opened.errors, []);
	});
});
