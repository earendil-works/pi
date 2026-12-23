// The sign-in press (`sign-in-press.tsx`, `SignInPress` from `/v1/web/auth`) in a page of its own on the real server, over a flow
// that does what the case says (`sign-in-world.tsx`): the caller's card at rest starts the sign-in, waiting while the attempt works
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
// roam-test: plugins test/plugins/scripted-sign-in

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import {
	SCRIPTED_FLOW,
	type ScriptedMethod,
	type ScriptedStep,
	type SignInScript,
} from "../../../test/plugins/scripted-sign-in/contract.ts";
import { signInFinishes, signInTells } from "../../../test/scripted-sign-in.node.ts";
import { gone, present } from "../../../test/world-page.tsx";
import type { AttemptId } from "../contract.ts";
import type { SignInPressState } from "../contract.web.ts";
import { SignInPressView } from "../sign-in-press.tsx";
import {
	asked,
	attempt,
	CALLBACK,
	FAR,
	noAttempt,
	noTab,
	opens,
	question,
	signInPage,
	waitsOn,
} from "./sign-in-world.tsx";

/** The provider's sign-in page, the attempt's address. */
const PROVIDER = "https://openrouter.ai/auth?callback_url=https%3A%2F%2Fpi.example.com%2Fcallback";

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

/** The press for OpenRouter, offering `methods` (the browser's alone unless said), its sign-ins doing `script`. */
async function drawn(
	script: SignInScript,
	{
		methods = ["oauth"],
		onDone = () => {},
	}: { readonly methods?: readonly ScriptedMethod[]; readonly onDone?: (attempt: AttemptId) => void } = {},
): Promise<ComponentPage> {
	const page = await signInPage(script);
	page.render(
		<SignInPressView flow={SCRIPTED_FLOW} methods={methods} name="OpenRouter" onDone={onDone}>
			{card}
		</SignInPressView>,
	);
	return page;
}

/** Presses the card at rest. */
const press = async (page: ComponentPage) =>
	page.user.click(await page.screen.findByRole("button", { name: "Sign in with OpenRouter" }));

/** The press started, its login doing `steps`. */
async function started(steps: ScriptedStep[]): Promise<ComponentPage> {
	const page = await drawn({ oauth: steps });
	await press(page);
	await page.screen.findByRole("button", { name: "Cancel" });
	return page;
}

/** Where Pi itself takes the browser back, on this page's origin. */
const back = () => `${location.origin}${CALLBACK}`;

describe("the sign-in press", () => {
	noTab();

	it("starts from the caller's card, waits with Cancel back to rest, and hands a finished attempt on", async () => {
		const done: AttemptId[] = [];
		const page = await drawn({}, { onDone: (finished) => done.push(finished) });
		await press(page);
		const { attempt: first } = await attempt(page);
		await page.user.click(await page.screen.findByRole("button", { name: "Cancel" }));
		await page.screen.findByRole("button", { name: "Sign in with OpenRouter" });
		assert.equal(asked(page, "start").length, 1);
		assert.deepEqual(asked(page, "cancel"), [{ attempt: first }]);
		await noAttempt(page);
		await press(page);
		await page.screen.findByRole("button", { name: "Cancel" });
		await present('[data-asks-here="false"]');
		await page.loaded();
		// Waiting on the provider's page, no address yet: nothing under the card.
		assert.ok(document.querySelector("[data-providers-prompt]") === null, "no prompt");
		assert.ok(document.querySelector("[data-providers-open]") === null, "no address");
		const { attempt: second } = await attempt(page);
		await signInFinishes();
		await present('[data-press="done"]');
		await waitFor(() => assert.deepEqual(done, [second]));
	});

	it("shows the provider's address as a link under the card once the attempt has one, the tab refused", async () => {
		// The host or the browser refuses the tab the press opens (the Mac app's web view, a popup blocker): `noTab`.
		const page = await drawn({});
		await press(page);
		await page.screen.findByRole("button", { name: "Cancel" });
		assert.deepEqual(opens, ["about:blank"], "the tab asked for in the press");
		await present('[data-asks-here="false"]');
		await signInTells({ does: "opens", url: PROVIDER });
		const link = await page.screen.findByRole("link", { name: /Open OpenRouter to sign in/ });
		assert.deepEqual([link.getAttribute("href"), link.getAttribute("target")], [PROVIDER, "_blank"]);
		// The steps say it waits, under the link; the card is told so and need not say it.
		assert.equal(
			document.querySelector("[data-providers-attempt='working']")?.textContent,
			"1Open OpenRouter to sign in↗Waiting for you to sign in…",
		);
		await present('[data-asks-here="true"]');
	});

	for (const [where, to, steps] of [
		["comes back to by itself", back, false],
		["can't reach", () => FAR, true],
	] as const)
		it(`asks to paste the return address under the card only where the browser ${where}`, async () => {
			const page = await started(waitsOn(to()));
			if (steps) await present(`[data-providers-prompt="manual_code"]`);
			else await page.screen.findByRole("button", { name: "Doesn't work?" });
			await page.loaded();
			assert.equal(document.querySelector("[data-providers-prompt]") !== null, steps, "the prompt");
			assert.equal(document.querySelector("[data-providers-doesnt-work]") !== null, !steps, "Doesn't work? offered");
		});
});

describe(`the press's "Doesn't work?"`, () => {
	noTab();

	it("unfolds under the card and takes the address the browser ended on, folding once taken", async () => {
		const page = await started(waitsOn(back()));
		await page.user.click(await page.screen.findByRole("button", { name: "Doesn't work?" }));
		const field = await page.screen.findByRole("textbox", { name: "Paste the address you ended up on" });
		const prompt = await question(page);
		await page.user.type(field, `${back()}?code=pasted`);
		await page.user.click(await page.screen.findByRole("button", { name: "Continue" }));
		await gone("[data-providers-doesnt-work-ways]");
		assert.deepEqual(asked(page, "answer"), [{ prompt, value: `${back()}?code=pasted` }]);
	});

	it("starts the sign-in again by the choice's other way", async () => {
		const page = await started([
			{
				does: "asks",
				question: {
					type: "select",
					message: "Sign in to Radius:",
					options: [
						{ id: "browser", label: "Sign in with browser (recommended)" },
						{ id: "device", label: "Sign in with device code (when signing in from another device)" },
					],
					default: "browser",
				},
			},
			{ does: "opens", url: PROVIDER },
			{ does: "waits" },
		]);
		await page.user.click(await page.screen.findByRole("button", { name: "Doesn't work?" }));
		await page.user.click(await page.screen.findByRole("button", { name: "Use a code on another device" }));
		await gone("[data-providers-doesnt-work-ways]");
		assert.deepEqual(asked(page, "start"), [
			{ flow: SCRIPTED_FLOW, method: "oauth", way: { kind: "default" } },
			{ flow: SCRIPTED_FLOW, method: "oauth", way: { kind: "option", option: "device" } },
		]);
	});
});

describe("the press with several methods", () => {
	noTab();

	/** The press over the browser's and the key's methods. */
	const offered = () =>
		drawn(
			{ key: [{ does: "asks", question: { type: "secret", message: "Enter your key" } }] },
			{ methods: ["oauth", "key"] },
		);

	/** The method rows under the card, by method. */
	const methodRows = () =>
		[...document.querySelectorAll<HTMLElement>("[data-providers-method-start]")].map(
			(row) => row.dataset.providersMethodStart,
		);

	it("shows the methods under the card, the first focused, and Escape or Cancel folds them, starting nothing", async () => {
		const page = await offered();
		await press(page);
		const browser = await page.screen.findByRole("button", { name: "Sign in with your browser" });
		assert.deepEqual(methodRows(), ["oauth", "key"]);
		assert.ok(document.activeElement === browser, "the first method focused");
		await page.user.keyboard("{Escape}");
		await page.screen.findByRole("button", { name: "Sign in with OpenRouter" });
		assert.deepEqual(methodRows(), []);
		await press(page);
		await page.user.click(await page.screen.findByRole("button", { name: "Cancel" }));
		await page.screen.findByRole("button", { name: "Sign in with OpenRouter" });
		assert.deepEqual(methodRows(), []);
		await page.loaded();
		assert.deepEqual(asked(page, "start"), []);
	});

	it("starts the method picked: the key's asks for the key under the card", async () => {
		const page = await offered();
		await press(page);
		await page.user.click(await page.screen.findByRole("button", { name: "Paste a code instead" }));
		await present(`[data-providers-prompt="secret"]`);
		await present('[data-press="waiting"][data-asks-here="true"]');
		assert.deepEqual(methodRows(), []);
		const prompt = await question(page);
		await page.user.type(page.screen.getByLabelText("Enter your key"), "sk-test");
		await page.user.click(page.screen.getByRole("button", { name: "Continue" }));
		await waitFor(() => assert.deepEqual(asked(page, "answer"), [{ prompt, value: "sk-test" }]));
		assert.deepEqual(asked(page, "start"), [{ flow: SCRIPTED_FLOW, method: "key", way: { kind: "default" } }]);
	});
});
