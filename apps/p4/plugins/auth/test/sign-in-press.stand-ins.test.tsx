// The sign-in press (`sign-in-press.tsx`, `SignInPress` from `/v1/web/auth`) on page stand-ins, over a browser flow
// that waits on the provider's page: the caller's card at rest starts the sign-in, waiting while the attempt works
// (its Cancel cancels the attempt and the card is at rest again), done once the attempt is, the attempt handed to
// `onDone`; no steps under the card while the wait is on the provider's page, the flow's paste-back fallback where the
// browser comes back by itself under the form's "Doesn't work?" instead; the paste asked under the card where it can't.
// "Doesn't work?" under the card unfolds in place, takes the address the browser ended on (folding once taken) and
// starts the attempt again by the choice's other way.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInValue,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { type Attempt, type AttemptId, CredentialSignIn, type FlowName, type PromptId } from "../contract.ts";
import type { SignInPressState } from "../contract.web.ts";
import { messages } from "../messages.ts";
import { SignInPressView } from "../sign-in-press.tsx";

// SAFETY: names the stand-in server answers with, as the server's would be.
const FLOW = "pi.providers.openrouter" as FlowName;
// SAFETY: as above.
const ATTEMPT = "attempt-1" as AttemptId;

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

/** The person's sign-ins offering the flow; a start sets the attempt `started`, a cancel clears it. */
function signIns(attempt: StandInValue<Attempt | null>, started: Attempt): StandIn {
	return {
		serve: (host, calls) =>
			host.serve(
				CredentialSignIn,
				(_params, _principal, _admitted, self) => ({
					flows: constant([
						{
							flow: FLOW,
							methods: [{ method: "oauth", label: messages.message("withBrowser"), browser: true as const }],
						},
					]),
					attempt: attempt.watch(self),
					start: async (args) => {
						calls.record({ contract: CredentialSignIn.name, params: {}, method: "start", args });
						attempt.set(started);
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

/** A caller's card for each state of the press, each state a button or a line marked with its kind. */
function card(press: SignInPressState) {
	switch (press.kind) {
		case "rest":
			return (
				<button data-press="rest" onClick={press.start} type="button">
					Sign in with OpenRouter
				</button>
			);
		case "waiting":
			return (
				<button data-press="waiting" onClick={press.cancel} type="button">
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
		// Waiting on the provider's page: nothing under the card.
		assert.ok(document.querySelector("[data-providers-prompt]") === null, "no prompt");
		attempt.set(attemptOf("done"));
		await waitFor(() => assert.ok(document.querySelector(`[data-press="done"]`) !== null));
		await waitFor(() => assert.deepEqual(done, [ATTEMPT]));
		assert.deepEqual(page.errors, []);
	});

	for (const [where, back, steps] of [
		["comes back to by itself", "https://pi.example.com/_p4/sign-in/callback", false],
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
		const back = "https://pi.example.com/_p4/sign-in/callback";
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
