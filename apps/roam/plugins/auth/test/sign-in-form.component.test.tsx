// The sign-in form (`sign-in-form.tsx`) in a page of its own on the real server, over a flow that does what the case says
// (`sign-in-world.tsx`), a sign-in waiting in the browser (as pi-ai's Anthropic login: the provider's address, then its
// pasted-code question with the address it waits on): for an address this browser can't come back from (a login another
// machine's page started), pasting that address is step 2 from the start, in words saying which page to copy it from,
// with Sign in, and no "Signing in…" claimed; the whole address, its query, `code#state` or a bare code goes to the flow
// as that address. Where the browser reaches it (a loopback-only login on this loopback page), the return finishes it:
// one step, "Waiting for you to sign in…", the paste under "Doesn't work?". A flow waiting on the page's own origin
// (Pi's callback) is the same. Which address a page's browser reaches: `attempt-needs.test.ts`. The attempt's texts as the server said them: Auth's messages
// with the provider's name, a flow's own words as they are. Cancel goes while a paste is still out. A sign-in for a
// thing resumes only in the form of its target, not in one for another target in the same thing. Over a flow with a
// choice of way: nothing starts before the press, a press starts by the default way and shows no choice of way
// (the server answered it). Picking another way supersedes the first at once, but Cancel still stops both. A choice
// without a default is asked, the pick answering it and the attempt done. A notice leaves a key in progress intact.
// A device code shows the address it is entered at as text under its link, which opens that address with the code
// filled in where the flow names one (a blank one is none); on a desktop a QR code of it follows, on a phone none, nor
// for an address too long for one.
// With `choices` (a make step's) no Sign in: the methods are rows each starting its own, and one method needing no
// browser starts as the form shows. The
// real flows behind it, the methods offered and the browser's return: `sign-in-form.test.ts`,
// `plugins/providers/test/sign-in-form.test.ts`.
// roam-test: plugins test/plugins/scripted-sign-in

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { invalid } from "@earendil-works/pi-roam/v1";
import { ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor, within } from "@testing-library/dom";
import {
	SCRIPTED_FLOW,
	type ScriptedMethod,
	type ScriptedStep,
} from "../../../test/plugins/scripted-sign-in/contract.ts";
import { signInDoes, signInFinishes, signInTells, startedFor } from "../../../test/scripted-sign-in.node.ts";
import { gone, present } from "../../../test/world-page.tsx";
import { type AttemptId, CredentialSignIn } from "../contract.ts";
import { type SignInFormProps, SignInResume } from "../contract.web.ts";
import { SignInFormView } from "../sign-in-form.tsx";
import {
	asked,
	attempt,
	CALLBACK,
	FAR,
	NEAR,
	noAttempt,
	noTab,
	question,
	signInPage,
	waitsOn,
} from "./sign-in-world.tsx";

/** The form of the flow, for Anthropic, its press a button unless said, offering `methods` (the browser's alone). */
function Form(props: Partial<SignInFormProps>) {
	return <SignInFormView flow={SCRIPTED_FLOW} methods={["oauth"]} name="Anthropic" onDone={() => {}} {...props} />;
}

/** The form's page once pressed, its login doing `steps`: by default waiting on an address the browser reaches. */
async function pressed(steps: ScriptedStep[] = waitsOn(NEAR)): Promise<ComponentPage> {
	const page = await signInPage({ oauth: steps });
	page.render(<Form />);
	await page.user.click(await page.screen.findByRole("button", { name: "Sign in" }));
	await page.screen.findByText("Open Anthropic to sign in");
	return page;
}

/** Pastes `value` into the field shown and presses its button. */
async function paste(page: ComponentPage, value: string): Promise<void> {
	const field = await present('[data-providers-prompt="manual_code"]');
	await page.user.clear(field);
	await page.user.type(field, value);
	await page.user.click(await present("[data-providers-submit]"));
}

/** Unfolds "Doesn't work?", its paste shown. */
async function doesntWork(page: ComponentPage): Promise<void> {
	await page.user.click(await page.screen.findByRole("button", { name: "Doesn't work?" }));
	await page.screen.findByText("Paste the address you ended up on");
}

/** What a start by the default way asks, by `method`. */
const startOf = (method: ScriptedMethod) => ({ flow: SCRIPTED_FLOW, method, way: { kind: "default" } });

describe("a loopback-only sign-in on a page the browser can't come back to", () => {
	noTab();

	it("asks for the address as step 2 from the start, without opening anything or claiming to sign in", async () => {
		const page = await pressed(waitsOn(FAR));
		const step = await present(`[data-providers-question="manual_code"]`);
		assert.equal(step.querySelector("[class*='promptNumber']")?.textContent, "2");
		assert.match(
			step.textContent ?? "",
			/^2After signing in, your browser shows a page that can't load \(pi\.example\.test\)\. Copy that page's address and paste it here\./,
		);
		assert.equal(step.querySelector("[data-providers-submit]")?.textContent, "Sign in");
		await page.loaded();
		assert.ok(page.screen.queryByText("Signing in…") === null, "no claim to sign in");
		assert.ok(document.querySelector("[data-providers-doesnt-work]") === null, "nothing else to open");
	});

	it("sends what is pasted as the address the browser ended on", async () => {
		const whole = `${FAR}?code=abc&state=xyz`;
		const cases = [
			[whole, whole],
			["code=abc&state=xyz", whole],
			["abc#xyz", whole],
			["abc", `${FAR}?code=abc`],
		] as const;
		// The flow asks again after each.
		const [opens, asks] = waitsOn(FAR);
		const page = await pressed([opens!, asks!, asks!, asks!, asks!, { does: "waits" }]);
		const sent: unknown[] = [];
		for (const [pasted, value] of cases) {
			const prompt = await question(page);
			await waitFor(() => assert.equal(document.querySelectorAll("[data-providers-submit]").length, 1));
			await paste(page, pasted);
			sent.push({ prompt, value });
			await waitFor(() => assert.deepEqual(asked(page, "answer"), sent));
			await page.loaded();
		}
	});
});

describe("a sign-in whose return this browser reaches", () => {
	noTab();

	for (const [what, back] of [
		["a loopback-only flow on a loopback page", () => NEAR],
		["a flow returning to the page's own origin", () => `${location.origin}${CALLBACK}`],
	] as const) {
		it(`waits for the return in one step, the paste under "Doesn't work?" (${what})`, async () => {
			const page = await pressed(waitsOn(back()));
			await page.screen.findByText("Waiting for you to sign in…");
			await page.loaded();
			assert.ok(document.querySelector(`[data-providers-question]`) === null, "no second step");
			await doesntWork(page);
			const prompt = await question(page);
			await paste(page, "abc#xyz");
			await waitFor(() =>
				assert.deepEqual(asked(page, "answer"), [{ prompt, value: `${back()}?code=abc&state=xyz` }]),
			);
		});
	}
});

/** The address a device code is entered at, in the cases below. */
const PLAIN = "https://provider.example.com/device";

describe("a device code", () => {
	noTab();

	/** The form's page once pressed, its login showing a device code entered at `uri` (`complete`: with the code in). */
	async function showsCode(
		{ uri = PLAIN, complete }: { readonly uri?: string; readonly complete?: string },
		viewport?: Viewport,
	): Promise<ComponentPage> {
		const code = { does: "shows-code", code: "ABCD-1234", uri } as const;
		const steps: ScriptedStep[] = [complete === undefined ? code : { ...code, complete }, { does: "waits" }];
		const page = await signInPage({ oauth: steps }, viewport);
		page.render(<Form />);
		await page.user.click(await page.screen.findByRole("button", { name: "Sign in" }));
		assert.equal((await present("[data-providers-device-code]")).textContent, "ABCD-1234");
		return page;
	}

	/** The address shown under the link. */
	const shown = async () => (await present("[data-providers-address]")).textContent;

	it("shows the address under its link, which opens it with the code filled in, and a QR code of that", async () => {
		const complete = `${PLAIN}?user_code=ABCD-1234`;
		await showsCode({ complete });
		assert.equal((await present("[data-providers-verify]")).getAttribute("href"), complete);
		assert.equal(await shown(), "provider.example.com/device");
		const scan = await present("[data-providers-scan]");
		assert.ok(within(scan).getByRole("img", { name: "QR code to sign in to Anthropic" }));
		assert.equal(scan.textContent, "Or scan this with your phone to sign in there");
	});

	for (const [what, complete] of [
		["names no other", undefined],
		["names a blank one", ""],
	] as const) {
		it(`opens the address it is entered at, a QR code of it too, where the flow ${what}`, async () => {
			await showsCode(complete === undefined ? {} : { complete });
			assert.equal((await present("[data-providers-verify]")).getAttribute("href"), PLAIN);
			assert.equal(await shown(), "provider.example.com/device");
			await present("[data-providers-scan]");
		});
	}

	it("shows an address's route after # too", async () => {
		await showsCode({ uri: "https://id.example/#/device" });
		assert.equal(await shown(), "id.example/#/device");
	});

	it("shows http:// where the address has it", async () => {
		await showsCode({ uri: "http://localhost:8080/device" });
		assert.equal(await shown(), "http://localhost:8080/device");
	});

	it("shows no QR code for an address too long for one, the address still under its link", async () => {
		const page = await showsCode({ uri: `${PLAIN}?pad=${"x".repeat(2400)}` });
		await present("[data-providers-address]");
		await page.loaded();
		assert.ok(document.querySelector("[data-providers-scan]") === null, "no QR code");
	});

	it("shows no QR code on a phone, the address still under its link", async () => {
		const page = await showsCode({}, PHONE);
		await present("[data-providers-address]");
		await page.loaded();
		assert.ok(document.querySelector("[data-providers-scan]") === null, "no QR code");
	});
});

describe(`"Doesn't work?"'s paste`, () => {
	noTab();

	it("stays unfolded with the paste and says why while the flow refuses it, and folds once it is taken", async () => {
		const page = await pressed();
		await doesntWork(page);
		page.calls.refuse(CredentialSignIn, "answer", new Error("That address is from another sign-in."));
		await paste(page, "abc#xyz");
		const ways = "[data-providers-doesnt-work-ways]";
		assert.equal((await present(`${ways} [data-error-line]`)).textContent, "That address is from another sign-in.");
		const field = document.querySelector<HTMLInputElement>(`${ways} [data-providers-prompt="manual_code"]`);
		assert.equal(field?.value, "abc#xyz", "the paste is kept to correct");
		await page.user.click(await present(`${ways} [data-providers-submit]`));
		await gone(ways);
		assert.equal(asked(page, "answer").length, 2);
		await attempt(page, ({ status }) => status === "done");
	});
});

// ERNDL-1793: Cancel runs its own calls, so an answer out never makes it busy.
describe("cancelling while an answer is out", () => {
	noTab();

	it("never hands on a late success after Cancel in a started-here form", async () => {
		const page = await signInPage({ oauth: waitsOn(NEAR) });
		const calls: AttemptId[] = [];
		// The matching form observes the same push, so we know the late success reached the page.
		const received: AttemptId[] = [];
		page.render(
			<>
				<SignInResume value="started-here">
					<Form label="Start here" onDone={(id) => calls.push(id)} />
				</SignInResume>
				<Form name="Other" onDone={(id) => received.push(id)} />
			</>,
		);
		await page.user.click(await page.screen.findByRole("button", { name: "Start here" }));
		await page.screen.findByText("Open Anthropic to sign in");
		const { attempt: id } = await attempt(page);
		// The sign-in finishes while the cancel is on its way.
		const cancel = page.calls.hold(CredentialSignIn, "cancel");
		await page.user.click(await present("[data-providers-cancel]"));
		assert.deepEqual((await cancel.made).args[0], { attempt: id });
		await signInFinishes();
		await waitFor(() => assert.deepEqual(received, [id]));
		assert.deepEqual(calls, []);
		cancel.release();
		await noAttempt(page);
		await page.loaded();
		assert.deepEqual(calls, []);
	});

	it("cancels: Cancel never waits on the paste the flow hasn't answered yet", async () => {
		const page = await pressed();
		await doesntWork(page);
		const { attempt: id } = await attempt(page);
		const answer = page.calls.hold(CredentialSignIn, "answer");
		await paste(page, "abc#xyz");
		await answer.made;
		await page.user.click(await present("[data-providers-cancel]"));
		await waitFor(() => assert.deepEqual(asked(page, "cancel"), [{ attempt: id }]));
		// The form is at rest again, the answer still out.
		await present("[data-providers-start]");
		answer.release();
	});
});

describe("leaving the form", () => {
	noTab();

	it("cancels the attempt it shows running, the one committed last", async () => {
		const page = await pressed();
		await page.screen.findByText("Waiting for you to sign in…");
		const { attempt: id } = await attempt(page);
		page.render(null);
		await waitFor(() => assert.deepEqual(asked(page, "cancel"), [{ attempt: id }]));
		await noAttempt(page);
	});
});

/** A flow asking for a key, in its own words. */
const ASKS_KEY: ScriptedStep[] = [{ does: "asks", question: { type: "secret", message: "Your own key" } }];

describe("the form's own calls and hold", () => {
	noTab();

	it("keeps an unfinished key and its visibility when a notice arrives during the same question", async () => {
		const page = await signInPage({ key: ASKS_KEY });
		page.render(<Form methods={["key"]} />);
		await page.user.click(await page.screen.findByRole("button", { name: "Sign in" }));
		await page.user.click(await page.screen.findByRole("button", { name: "Show" }));
		const submit = page.screen.getByRole("button", { name: "Continue" });
		await page.user.type(page.screen.getByLabelText("Your own key"), "unfinished");
		await signInTells({ does: "notes", message: "Use a personal key." });
		await page.screen.findByText("Use a personal key.");
		const field = page.screen.getByLabelText<HTMLInputElement>("Your own key");
		assert.equal(field.value, "unfinished");
		assert.equal(field.type, "text");
		assert.ok(document.activeElement === field);
		assert.ok(page.screen.getByRole("button", { name: "Continue" }) === submit);
	});

	// Page audit round 2 (auth-small-1 P4): a second Continue while the first answer was out sent it again, and the flow's
	// refusal of the second ("no longer asked") showed under a sign-in going fine.
	it("takes no second answer while one is out", async () => {
		const page = await pressed(waitsOn(FAR));
		const answer = page.calls.hold(CredentialSignIn, "answer");
		await paste(page, `${FAR}?code=c&state=s`);
		await answer.made;
		// By script: the pointer finds the button disabled.
		(await present("[data-providers-submit]")).click();
		assert.equal(asked(page, "answer").length, 1, "one answer while it is out");
		answer.release();
		await attempt(page, ({ status }) => status === "done");
		await page.loaded();
		assert.equal(asked(page, "answer").length, 1, "nor one after it");
	});

	// Page audit round 2 (auth-small-1 M4): every form showing the attempt answered the flow's choice itself, so with two
	// tabs the second's answer was refused under its form. The start names its way; a choice shown is the person's.
	it("starts with its way and never answers the flow's choice itself", async () => {
		const page = await pressed();
		await page.loaded();
		assert.deepEqual(asked(page, "start"), [startOf("oauth")]);
		assert.deepEqual(asked(page, "answer"), [], "nothing answered by the form");
	});

	// Page audit round 2 (auth-small-1 P2): leaving between Sign in and the start's answer left the attempt running.
	it("cancels the attempt a press started when the form left before the start answered", async () => {
		const page = await signInPage({ oauth: waitsOn(NEAR) });
		page.render(<Form />);
		const start = page.calls.hold(CredentialSignIn, "start");
		await page.user.click(await page.screen.findByRole("button", { name: "Sign in" }));
		await start.made;
		page.render(null); // Back: the form goes before the start answered
		start.release();
		await waitFor(() => assert.equal(asked(page, "cancel").length, 1));
		// The one it started: none runs any more.
		await noAttempt(page);
	});

	// Page audit round 2 (auth-small-1 P1): a hold that failed drew "Signing in…" for good.
	it("says why when the person's sign-ins can't be held, and claims no sign-in", async () => {
		const page = await signInPage({});
		page.calls.refuseHolds(CredentialSignIn, "the sign-ins are broken");
		page.render(<Form />);
		await present("[data-error-line]");
		assert.ok(page.screen.queryByText("Signing in…") === null, "no claim to sign in");
	});
});

describe("the press as a row", () => {
	noTab();

	/** The form as a row among rows, offering `methods`, each waiting in the browser. */
	async function rowForm(methods: readonly ScriptedMethod[]): Promise<ComponentPage> {
		const page = await signInPage({ oauth: waitsOn(NEAR), code: waitsOn(NEAR) });
		page.render(<Form label="Sign in again" methods={methods} press="row" />);
		return page;
	}

	it("starts the one method at its press, its steps in place of the row", async () => {
		const page = await rowForm(["oauth"]);
		await page.user.click(await page.screen.findByRole("button", { name: "Sign in again" }));
		await page.screen.findByText("Open Anthropic to sign in");
		assert.deepEqual(asked(page, "start"), [startOf("oauth")]);
		assert.ok(document.querySelector("[data-providers-start]") === null, "the row gave way to the steps");
	});

	it("shows several methods at its press, nothing started, and starts the one pressed", async () => {
		const page = await rowForm(["oauth", "code"]);
		const press = await page.screen.findByRole("button", { name: "Sign in again" });
		assert.ok(document.querySelector("[data-providers-method-item]") === null, "no choice rows before the press");
		await page.user.click(press);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-providers-method-start]").length, 2));
		assert.deepEqual(asked(page, "start"), [], "nothing started by showing them");
		await page.user.click(await present('[data-providers-method-start="code"]'));
		await waitFor(() => assert.deepEqual(asked(page, "start"), [startOf("code")]));
	});
});

describe("the methods as choices (a make step's)", () => {
	noTab();

	/** The form with no press of its own, offering `methods`: the browser's waits there, the key's asks for it. */
	async function choicesForm(methods: readonly ScriptedMethod[]): Promise<ComponentPage> {
		const page = await signInPage({ oauth: waitsOn(NEAR), key: ASKS_KEY });
		page.render(<Form methods={methods} press="choices" />);
		return page;
	}

	it("shows several methods as rows, no Sign in, nothing started, and starts the one pressed", async () => {
		const page = await choicesForm(["oauth", "key"]);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-providers-method-item]").length, 2));
		await page.loaded();
		assert.ok(document.querySelector("[data-providers-start]") === null, "no Sign in press");
		assert.deepEqual(asked(page, "start"), [], "nothing started by showing them");
		await page.user.click(await present('[data-providers-method-item="key"]'));
		await page.screen.findByLabelText("Your own key");
		assert.deepEqual(asked(page, "start"), [startOf("key")]);
		await present('[data-providers-method-item="key"][aria-current="true"]');
	});

	it("starts one method needing no browser as it shows: its key's field, no row, no Sign in, no Cancel", async () => {
		const page = await choicesForm(["key"]);
		await page.screen.findByLabelText("Your own key");
		await page.loaded();
		assert.deepEqual(asked(page, "start"), [startOf("key")]);
		assert.ok(document.querySelector("[data-providers-method-item], [data-providers-start]") === null);
		assert.ok(document.querySelector("[data-providers-cancel]") === null, "leaving the form is its cancel");
	});

	it("waits for the press of one browser method: its tab opens only in a press", async () => {
		const page = await choicesForm(["oauth"]);
		const row = await present('[data-providers-method-item="oauth"]');
		await page.loaded();
		assert.deepEqual(asked(page, "start"), [], "nothing started");
		await page.user.click(row);
		await page.screen.findByText("Open Anthropic to sign in");
		assert.deepEqual(asked(page, "start"), [startOf("oauth")]);
	});
});

describe("a sign-in for a thing", () => {
	noTab();

	it("resumes only in the form of its target: another target in the same thing shows its own Sign in", async () => {
		const page = await signInPage({ oauth: waitsOn(NEAR) });
		const thing = ids.thing("files");
		const id = await startedFor(page.person, { method: "oauth", thing, target: "server-a" });
		const start = async () => id;
		page.render(
			<>
				<div data-form="a">
					<Form forThing={{ thing, target: "server-a", start }} name="A" />
				</div>
				<div data-form="b">
					<Form forThing={{ thing, target: "server-b", start }} name="B" />
				</div>
			</>,
		);
		await page.screen.findByText("Open A to sign in");
		await page.loaded();
		assert.ok(page.screen.queryByText("Open B to sign in") === null, "B's form shows no attempt of A's");
		assert.equal(
			document.querySelector('[data-form="b"] button')?.textContent,
			"Sign in",
			"B's form offers its own sign-in",
		);
	});
});

// Page audit round 2 (auth-small-1 M3): the page classified pi-ai's English itself; the server says each text now.
describe("a sign-in's texts as the server said them", () => {
	noTab();

	it("says Auth's messages with the provider's name, a flow's own words as they are, pi-ai's kept text under a failure", async () => {
		const page = await pressed([
			{ does: "opens", url: "https://claude.ai/oauth/authorize" },
			{ does: "notes", message: "Your workspace's own note." },
			{ does: "fails", message: "OpenAI Codex token exchange failed (400)" },
		]);
		assert.equal(
			(await present("[data-providers-attempt] [data-error-line]")).textContent,
			"Signing in to Anthropic didn't finish. Try signing in again.",
		);
		assert.equal(
			document.querySelector("[data-providers-detail]")?.textContent,
			"OpenAI Codex token exchange failed (400)",
		);
		assert.ok(page.screen.queryByText("Your workspace's own note.") !== null, "the flow's own note");
	});
});

// As pi-ai's Radius login: `oauth` asks a choice of way whose default (the browser) the server answers by the start's
// way, then waits on the provider's address and the pasted code; `code` asks a choice without a default, which the
// person answers.
describe("a flow's choice of way", () => {
	noTab();

	const BY_CHOICE = {
		oauth: [
			{
				does: "asks",
				question: {
					type: "select",
					message: "Which way?",
					options: [
						{ id: "browser", label: "Browser" },
						{ id: "device", label: "Device" },
					],
					default: "browser",
				},
			},
			...waitsOn(NEAR),
		],
		code: [
			{
				does: "asks",
				question: {
					type: "select",
					message: "Which one?",
					options: [
						{ id: "one", label: "One" },
						{ id: "two", label: "Two" },
					],
				},
			},
		],
	} satisfies Parameters<typeof signInDoes>[0];

	/** The login form offering `method` alone, drawn, nothing started. */
	async function form(method: ScriptedMethod): Promise<ComponentPage> {
		const page = await signInPage(BY_CHOICE);
		page.render(<Form methods={[method]} name="Probe" />);
		await present(`[data-providers-sign-in="${SCRIPTED_FLOW}"]`);
		return page;
	}

	it("starts nothing before the press, then starts by the default way and shows no choice", async () => {
		const page = await form("oauth");
		const start = await page.screen.findByRole("button", { name: "Sign in" });
		await page.loaded();
		for (const method of ["start", "answer", "cancel"] as const)
			assert.deepEqual(asked(page, method), [], "nothing started on the form's view");
		await page.user.click(start);
		await present("[data-providers-open]");
		await present("[data-providers-doesnt-work]");
		await page.loaded();
		assert.deepEqual(asked(page, "start"), [startOf("oauth")], "one start, by default");
		assert.ok(document.querySelector("[data-providers-option]") === null, "no choice shown");
		assert.ok(document.querySelector("[data-providers-prompt]") === null, "no paste field");
	});

	/** The person picked another way, but the second start is still on its way to the server. */
	async function replacing() {
		const page = await signInPage(BY_CHOICE);
		const received: AttemptId[] = [];
		const matching: AttemptId[] = [];
		page.render(
			<>
				<section aria-label="Probe">
					<SignInResume value="started-here">
						<Form name="Probe" onDone={(id) => received.push(id)} />
					</SignInResume>
				</section>
				<Form name="Other" onDone={(id) => matching.push(id)} />
			</>,
		);
		const probe = within(await page.screen.findByRole("region", { name: "Probe" }));
		await page.user.click(await probe.findByRole("button", { name: "Sign in" }));
		await page.user.click(await probe.findByRole("button", { name: "Doesn't work?" }));
		const { attempt: first } = await attempt(page);
		const replacement = page.calls.hold(CredentialSignIn, "start");
		await page.user.click(await probe.findByRole("button", { name: "Device" }));
		await replacement.made;
		assert.deepEqual(asked(page, "start"), [
			startOf("oauth"),
			{ ...startOf("oauth"), way: { kind: "option", option: "device" } },
		]);
		return { page, probe, first, replacement, received, matching };
	}

	it("hands on only the replacement when the first way finishes before the second starts", async () => {
		const { page, probe, first, replacement, received, matching } = await replacing();
		await signInFinishes();
		// The matching form confirms the first success reached the page before we let the second start.
		await waitFor(() => assert.deepEqual(matching, [first]));
		probe.getByRole("button", { name: "Cancel" });
		await signInDoes({ oauth: [] });
		replacement.release();
		const { attempt: other } = await attempt(page, (now) => now.status === "done" && now.attempt !== first);
		await waitFor(() => assert.deepEqual(received, [other]));
		await page.loaded();
		assert.deepEqual(received, [other]);
	});

	it("cancels the superseded way if starting its replacement fails", async () => {
		const { page, first, replacement, received } = await replacing();
		replacement.refuse(invalid("args", "test: replacement refused"));
		await waitFor(() => assert.deepEqual(asked(page, "cancel"), [{ attempt: first }]));
		await noAttempt(page);
		assert.deepEqual(received, []);
	});

	it("cancels a replacement that starts after Cancel was pressed on the previous way", async () => {
		const { page, probe, first, replacement, received } = await replacing();
		await page.user.click(probe.getByRole("button", { name: "Cancel" }));
		await waitFor(() => assert.deepEqual(asked(page, "cancel"), [{ attempt: first }]));
		replacement.release();
		await waitFor(() => assert.equal(asked(page, "cancel").length, 2));
		assert.notDeepEqual(asked(page, "cancel")[1], { attempt: first }, "the one that started since");
		await noAttempt(page);
		assert.deepEqual(received, []);
	});

	it("asks a choice without a default, and the pick finishes it", async () => {
		const page = await form("code");
		await page.user.click(await page.screen.findByRole("button", { name: "Sign in" }));
		const prompt = await question(page);
		await present('[data-providers-option="two"]');
		// The start answered: its rows can be pressed.
		await page.loaded();
		assert.deepEqual(asked(page, "start"), [startOf("code")], "one start, by default");
		await page.user.click(await present('[data-providers-option="two"]'));
		await present("[data-providers-done]");
		assert.deepEqual(asked(page, "answer"), [{ prompt, value: "two" }], "the pick answered");
	});
});
