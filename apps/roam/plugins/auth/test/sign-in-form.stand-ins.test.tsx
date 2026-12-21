// The sign-in form (`sign-in-form.tsx`) on page stand-ins, a loopback-only flow's sign-in waiting in the browser
// (pi-ai's Anthropic login: the provider's address, then its pasted-code question with the address it waits on,
// `http://localhost:53692/callback`): on a page this browser can't come back from (Pi's public address), pasting that
// address is step 2 from the start, in words saying which page to copy it from, with Sign in, and no "Signing in…"
// claimed; the whole address, its query, `code#state` or a bare code goes to the flow as that address. On a loopback
// page the return finishes it: one step, "Waiting for you to sign in…", the paste under "Doesn't work?". A flow waiting
// on the page's own origin (Pi's callback) is the same. The attempt's texts as the server said them: Auth's messages
// with the provider's name, a flow's own words as they are. Cancel goes while a paste is still out. A sign-in for a
// thing resumes only in the form of its target, not in one for another target in the same thing. Over the redirect
// probe's login flow: nothing starts before the press, a press starts by the default way and shows no choice of way
// (the server answered it). Picking another way supersedes the first at once, but Cancel still stops both. A choice
// without a default is asked, the pick answering it and the attempt done. A notice leaves a key in progress intact.
// With `choices` (a make step's) no Sign in: the methods are rows each starting its own, and one method needing no
// browser starts as the form shows. The
// real flows behind it, the methods offered and the browser's return: `sign-in-form.test.ts`,
// `plugins/providers/test/sign-in-form.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, invalid, type MessageData } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInValue,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor, within } from "@testing-library/dom";
import { OAUTH_CALLBACK_PATH } from "../contract.server.ts";
import { type Attempt, type AttemptId, CredentialSignIn, type FlowName, type PromptId } from "../contract.ts";
import { SignInResume } from "../contract.web.ts";
import { messages } from "../messages.ts";
import { SignInFormView } from "../sign-in-form.tsx";

const FLOW = "pi.providers.anthropic" as FlowName;
const ATTEMPT = "attempt-1" as AttemptId;
const PASTE = "prompt-1" as PromptId;
const RETURN = "http://localhost:53692/callback";

/** The flows the form offers: one browser method. */
const FLOWS = [
	{ flow: FLOW, methods: [{ method: "oauth", label: messages.message("withBrowser"), browser: true as const }] },
];

/** The attempt waiting in the browser: the provider's address, then the question to paste the address `back`. */
function waitingOn(back: string): Attempt {
	return {
		status: "working",
		attempt: ATTEMPT,
		flow: FLOW,
		method: "oauth",
		thing: null,
		target: "",
		chose: null,
		prompt: {
			prompt: PASTE,
			type: "manual_code",
			said: { kind: "known", key: "pasteAddress" },
			returnTo: back,
		},
		notices: [
			{ type: "auth_url", url: `https://claude.ai/oauth/authorize?redirect_uri=${encodeURIComponent(back)}` },
		],
	};
}

/** The answers the page sent. */
function answers(page: PageStandIns): readonly unknown[] {
	return page.log.calls.flatMap(({ method, args }) => (method === "answer" ? [args] : []));
}

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The flows a person's sign-ins offer, each with its methods. */
type Flows = {
	flow: FlowName;
	methods: { method: string; label: MessageData; browser?: true }[];
}[];

/**
 * The person's sign-ins offering `flows`, their attempt `attempt`: a start records itself and sets the attempt
 * `started(method)` answers; an answer records itself and is taken as `answered` says.
 */
function signIns(
	flows: Flows,
	attempt: StandInValue<Attempt | null>,
	started: (method: string) => Attempt | Promise<Attempt>,
	answered: (args: { readonly prompt: PromptId; readonly value: string }) => Promise<null>,
): StandIn {
	return {
		serve: (host, calls) =>
			host.serve(
				CredentialSignIn,
				(_params, _principal, _admitted, self) => ({
					flows: constant(flows),
					attempt: attempt.watch(self),
					start: async (args) => {
						calls.record({ contract: CredentialSignIn.name, params: {}, method: "start", args });
						const next = await started(args.method);
						attempt.set(next);
						return next.attempt;
					},
					answer: async (args) => {
						calls.record({ contract: CredentialSignIn.name, params: {}, method: "answer", args });
						return answered(args);
					},
					cancel: async (args) => {
						calls.record({ contract: CredentialSignIn.name, params: {}, method: "cancel", args });
						return null;
					},
				}),
				{ admit: () => constant(allow({})) },
			),
	};
}

/**
 * The form on a page at `address`, pressed: its attempt is `started` (by default waiting on the return address); the
 * flow takes an answer as `answered` says (by default it takes every one).
 */
async function pressed(
	address: string,
	started = waitingOn(RETURN),
	answered: () => Promise<null> = async () => null,
): Promise<PageStandIns> {
	const attempt = standInValue<Attempt | null>(null);
	const opened = await pageStandIns(
		{ builtIns: ["things"], address, serve: [signIns(FLOWS, attempt, () => started, answered)] },
		context,
	);
	page = opened;
	// The provider's tab is `provider-tab.ts`'s to test: none here.
	window.open = () => null;
	opened.render(<SignInFormView flow={FLOW} name="Anthropic" onDone={() => {}} />);
	await opened.user.click(await opened.screen.findByRole("button", { name: "Sign in" }));
	await opened.screen.findByText("Open Anthropic to sign in");
	return opened;
}

/** Pastes `value` into the field shown and presses its button. */
async function paste(on: PageStandIns, value: string): Promise<void> {
	const field = document.querySelector<HTMLInputElement>(`[data-providers-prompt="manual_code"]`);
	assert.ok(field !== null, "the paste field shows");
	await on.user.clear(field);
	await on.user.click(field);
	await on.user.paste(value);
	await on.user.click(document.querySelector<HTMLButtonElement>("[data-providers-submit]")!);
}

describe("a loopback-only sign-in on a page the browser can't come back to", () => {
	it("asks for the address as step 2 from the start, without opening anything or claiming to sign in", async () => {
		const on = await pressed("https://pi.example.test/");
		const step = document.querySelector(`[data-providers-question="manual_code"]`);
		assert.ok(step !== null, "the paste is a step, shown at once");
		assert.equal(step.querySelector("[class*='promptNumber']")?.textContent, "2");
		assert.match(
			step.textContent ?? "",
			/^2After signing in, your browser shows a page that can't load \(localhost:53692\)\. Copy that page's address and paste it here\./,
		);
		assert.equal(step.querySelector("[data-providers-submit]")?.textContent, "Sign in");
		assert.ok(on.screen.queryByText("Signing in…") === null, "no claim to sign in");
		assert.ok(document.querySelector("[data-providers-doesnt-work]") === null, "nothing else to open");
		assert.deepEqual(on.errors, []);
	});

	it("sends what is pasted as the address the browser ended on", async () => {
		const on = await pressed("https://pi.example.test/");
		const whole = `${RETURN}?code=abc&state=xyz`;
		const cases = [
			[whole, whole],
			["code=abc&state=xyz", whole],
			["abc#xyz", whole],
			["abc", `${RETURN}?code=abc`],
		] as const;
		for (const [pasted] of cases) await paste(on, pasted);
		await waitFor(() => assert.equal(answers(on).length, cases.length));
		assert.deepEqual(
			answers(on),
			cases.map(([, sent]) => ({ prompt: PASTE, value: sent })),
		);
		assert.deepEqual(on.errors, []);
	});
});

describe("a sign-in whose return this browser reaches", () => {
	for (const [what, address, back] of [
		["a loopback-only flow on a loopback page", "http://localhost:8788/", RETURN],
		[
			"a flow returning to the page's own origin",
			"https://pi.example.test/",
			`https://pi.example.test${OAUTH_CALLBACK_PATH}`,
		],
	] as const) {
		it(`waits for the return in one step, the paste under "Doesn't work?" (${what})`, async () => {
			const on = await pressed(address, waitingOn(back));
			assert.ok(document.querySelector(`[data-providers-question]`) === null, "no second step");
			await on.screen.findByText("Waiting for you to sign in…");
			await on.user.click(await on.screen.findByRole("button", { name: "Doesn't work?" }));
			await on.screen.findByText("Paste the address you ended up on");
			await paste(on, "abc#xyz");
			await waitFor(() => assert.deepEqual(answers(on), [{ prompt: PASTE, value: `${back}?code=abc&state=xyz` }]));
			assert.deepEqual(on.errors, []);
		});
	}
});

describe(`"Doesn't work?"'s paste`, () => {
	it("stays unfolded with the paste and says why while the flow refuses it, and folds once it is taken", async () => {
		let refuse = true;
		const on = await pressed("http://localhost:8788/", waitingOn(RETURN), async () => {
			if (refuse) throw new Error("That address is from another sign-in.");
			return null;
		});
		await on.user.click(await on.screen.findByRole("button", { name: "Doesn't work?" }));
		await on.screen.findByText("Paste the address you ended up on");
		await paste(on, "abc#xyz");
		const ways = () => document.querySelector("[data-providers-doesnt-work-ways]");
		await waitFor(() =>
			assert.equal(ways()?.querySelector("[data-error-line]")?.textContent, "That address is from another sign-in."),
		);
		const field = ways()?.querySelector<HTMLInputElement>(`[data-providers-prompt="manual_code"]`);
		assert.equal(field?.value, "abc#xyz", "the paste is kept to correct");
		refuse = false;
		await on.user.click(ways()!.querySelector<HTMLButtonElement>("[data-providers-submit]")!);
		await waitFor(() => assert.ok(ways() === null, "folded once taken"));
		assert.equal(answers(on).length, 2);
		assert.deepEqual(on.errors, []);
	});
});

// ERNDL-1793: Cancel runs its own calls, so an answer out never makes it busy.
describe("cancelling while an answer is out", () => {
	it("never hands on a late success after Cancel in a started-here form", async () => {
		const attempt = standInValue<Attempt | null>(null);
		const calls: AttemptId[] = [];
		const on = await pageStandIns(
			{
				builtIns: ["things"],
				serve: [
					signIns(
						FLOWS,
						attempt,
						() => waitingOn(RETURN),
						async () => null,
					),
				],
			},
			context,
		);
		page = on;
		window.open = () => null;
		// The matching form observes the same push, so we know the late success reached the page.
		const received: AttemptId[] = [];
		on.render(
			<>
				<SignInResume value="started-here">
					<SignInFormView flow={FLOW} label="Start here" name="Anthropic" onDone={(id) => calls.push(id)} />
				</SignInResume>
				<SignInFormView flow={FLOW} name="Other" onDone={(id) => received.push(id)} />
			</>,
		);
		await on.user.click(await on.screen.findByRole("button", { name: "Start here" }));
		await on.screen.findByText("Open Anthropic to sign in");
		await on.user.click(document.querySelector<HTMLButtonElement>("[data-providers-cancel]")!);
		await waitFor(() => assert.ok(on.log.calls.some((call) => call.method === "cancel")));
		attempt.set({
			status: "done",
			attempt: ATTEMPT,
			flow: FLOW,
			method: "oauth",
			thing: null,
			target: "",
			chose: null,
			notices: [],
		});
		await waitFor(() => assert.deepEqual(received, [ATTEMPT]));
		assert.deepEqual(calls, []);
		assert.deepEqual(on.errors, []);
	});

	it("cancels: Cancel never waits on the paste the flow hasn't answered yet", async () => {
		let take = () => {};
		const on = await pressed(
			"http://localhost:8788/",
			waitingOn(RETURN),
			() =>
				new Promise<null>((resolve) => {
					take = () => resolve(null);
				}),
		);
		await on.user.click(await on.screen.findByRole("button", { name: "Doesn't work?" }));
		await on.screen.findByText("Paste the address you ended up on");
		await paste(on, "abc#xyz");
		await waitFor(() => assert.equal(answers(on).length, 1));
		await on.user.click(document.querySelector<HTMLButtonElement>("[data-providers-cancel]")!);
		await waitFor(() =>
			assert.deepEqual(
				on.log.calls.filter(({ method }) => method === "cancel").map(({ args }) => args),
				[{ attempt: ATTEMPT }],
			),
		);
		take();
		assert.deepEqual(on.errors, []);
	});
});

describe("leaving the form", () => {
	it("cancels the attempt it shows running, the one committed last", async () => {
		const on = await pressed("http://localhost:8788/");
		await on.screen.findByText("Waiting for you to sign in…");
		on.render(null);
		await waitFor(() =>
			assert.deepEqual(
				on.log.calls.filter(({ method }) => method === "cancel").map(({ args }) => args),
				[{ attempt: ATTEMPT }],
			),
		);
		assert.deepEqual(on.errors, []);
	});
});

describe("the form's own calls and hold", () => {
	it("keeps an unfinished key and its visibility when a notice arrives during the same question", async () => {
		const asking: Attempt = {
			status: "working",
			attempt: ATTEMPT,
			flow: FLOW,
			method: "oauth",
			thing: null,
			target: "",
			chose: null,
			// SAFETY: the stand-in assigns this opaque id in place of the sign-in server.
			prompt: { prompt: "prompt-key" as PromptId, type: "secret", said: { kind: "theirs", text: "API key" } },
			notices: [],
		};
		const attempt = standInValue<Attempt | null>(asking);
		const auth = signIns(
			FLOWS,
			attempt,
			() => asking,
			async () => null,
		);
		const on = await pageStandIns({ builtIns: ["things"], serve: [auth] }, context);
		page = on;
		on.render(<SignInFormView flow={FLOW} name="Anthropic" onDone={() => {}} />);
		await on.user.click(await on.screen.findByRole("button", { name: "Show" }));
		const submit = on.screen.getByRole("button", { name: "Continue" });
		await on.user.type(on.screen.getByLabelText("API key"), "unfinished");
		attempt.set({ ...asking, notices: [{ type: "info", said: { kind: "theirs", text: "Use a personal key." } }] });
		await on.screen.findByText("Use a personal key.");
		const field = on.screen.getByLabelText<HTMLInputElement>("API key");
		assert.equal(field.value, "unfinished");
		assert.equal(field.type, "text");
		assert.ok(document.activeElement === field);
		assert.ok(on.screen.getByRole("button", { name: "Continue" }) === submit);
		assert.deepEqual(on.errors, []);
	});

	// Page audit round 2 (auth-small-1 P4): a second Continue while the first answer was out sent it again, and the flow's
	// refusal of the second ("no longer asked") showed under a sign-in going fine.
	it("takes no second answer while one is out", async () => {
		const out = Promise.withResolvers<null>();
		const on = await pressed("https://pi.example.test/", waitingOn(RETURN), () => out.promise);
		await paste(on, `${RETURN}?code=c&state=s`);
		await waitFor(() => assert.equal(answers(on).length, 1));
		await on.user.click(document.querySelector<HTMLButtonElement>("[data-providers-submit]")!);
		assert.equal(answers(on).length, 1, "one answer while it is out");
		out.resolve(null);
	});

	// Page audit round 2 (auth-small-1 M4): every form showing the attempt answered the flow's choice itself, so with two
	// tabs the second's answer was refused under its form. The start names its way; a choice shown is the person's.
	it("starts with its way and never answers the flow's choice itself", async () => {
		const on = await pressed("https://pi.example.test/");
		assert.deepEqual(
			on.log.calls.flatMap(({ method, args }) => (method === "start" ? [args] : [])),
			[{ flow: FLOW, method: "oauth", way: { kind: "default" } }],
		);
		assert.deepEqual(answers(on), [], "nothing answered by the form");
	});

	// Page audit round 2 (auth-small-1 P2): leaving between Sign in and the start's answer left the attempt running.
	it("cancels the attempt a press started when the form left before the start answered", async () => {
		const attempt = standInValue<Attempt | null>(null);
		const started = Promise.withResolvers<void>();
		const answer = Promise.withResolvers<AttemptId>();
		const opened = await pageStandIns(
			{
				builtIns: ["things"],
				serve: [
					{
						serve: (host, calls) =>
							host.serve(
								CredentialSignIn,
								(_params, _principal, _admitted, self) => ({
									flows: constant(FLOWS),
									attempt: attempt.watch(self),
									start: async (args) => {
										calls.record({ contract: CredentialSignIn.name, params: {}, method: "start", args });
										started.resolve();
										return answer.promise;
									},
									answer: async () => null,
									cancel: async (args) => {
										calls.record({ contract: CredentialSignIn.name, params: {}, method: "cancel", args });
										return null;
									},
								}),
								{ admit: () => constant(allow({})) },
							),
					},
				],
			},
			context,
		);
		page = opened;
		window.open = () => null;
		opened.render(<SignInFormView flow={FLOW} name="Anthropic" onDone={() => {}} />);
		await opened.user.click(await opened.screen.findByRole("button", { name: "Sign in" }));
		await started.promise;
		opened.render(null); // Back: the form goes before the start answered
		attempt.set(waitingOn(RETURN));
		answer.resolve(ATTEMPT);
		await waitFor(() =>
			assert.deepEqual(
				opened.log.calls.flatMap(({ method, args }) => (method === "cancel" ? [args] : [])),
				[{ attempt: ATTEMPT }],
			),
		);
	});

	// Page audit round 2 (auth-small-1 P1): a hold that failed drew "Signing in…" for good.
	it("says why when the person's sign-ins can't be held, and claims no sign-in", async () => {
		const opened = await pageStandIns(
			{
				builtIns: ["things"],
				serve: [
					{
						serve: (host) =>
							host.serve(
								CredentialSignIn,
								() => {
									throw new Error("auth: the sign-ins are broken");
								},
								{ admit: () => constant(allow({})) },
							),
					},
				],
				allowWarnings: "the stand-in's sign-ins fail on purpose",
			},
			context,
		);
		page = opened;
		opened.render(<SignInFormView flow={FLOW} name="Anthropic" onDone={() => {}} />);
		await waitFor(() => assert.ok(document.querySelector("[data-error-line]") !== null, "the failure's line"));
		assert.ok(opened.screen.queryByText("Signing in…") === null, "no claim to sign in");
	});
});

describe("the press as a row", () => {
	/** The form as a row among rows, its flow offering `methods`, its attempt started by the method pressed. */
	async function rowForm(methods: Flows[number]["methods"]): Promise<PageStandIns> {
		const attempt = standInValue<Attempt | null>(null);
		const started = (method: string): Attempt => ({ ...waitingOn(RETURN), method });
		const opened = await pageStandIns(
			{
				// Auth's own facet, so the methods' labels (its messages here) render.
				builtIns: ["things", "auth"],
				serve: [signIns([{ flow: FLOW, methods }], attempt, started, async () => null)],
			},
			context,
		);
		page = opened;
		window.open = () => null;
		opened.render(
			<SignInFormView flow={FLOW} label="Sign in again" name="Anthropic" onDone={() => {}} press="row" />,
		);
		return opened;
	}

	/** The starts the page sent. */
	const starts = (on: PageStandIns) => on.log.calls.flatMap(({ method, args }) => (method === "start" ? [args] : []));

	it("starts the one method at its press, its steps in place of the row", async () => {
		const on = await rowForm(FLOWS[0]!.methods);
		await on.user.click(await on.screen.findByRole("button", { name: "Sign in again" }));
		await on.screen.findByText("Open Anthropic to sign in");
		assert.deepEqual(starts(on), [{ flow: FLOW, method: "oauth", way: { kind: "default" } }]);
		assert.ok(document.querySelector("[data-providers-start]") === null, "the row gave way to the steps");
		assert.deepEqual(on.errors, []);
	});

	it("shows several methods at its press, nothing started, and starts the one pressed", async () => {
		const on = await rowForm([
			{ method: "oauth", label: messages.message("withBrowser"), browser: true },
			{ method: "code", label: messages.message("pasteCode") },
		]);
		assert.ok(document.querySelector("[data-providers-method-item]") === null, "no choice rows before the press");
		await on.user.click(await on.screen.findByRole("button", { name: "Sign in again" }));
		await waitFor(() => assert.equal(document.querySelectorAll("[data-providers-method-start]").length, 2));
		assert.deepEqual(starts(on), [], "nothing started by showing them");
		await on.user.click(document.querySelector<HTMLButtonElement>('[data-providers-method-start="code"]')!);
		await waitFor(() => assert.deepEqual(starts(on), [{ flow: FLOW, method: "code", way: { kind: "default" } }]));
		assert.deepEqual(on.errors, []);
	});
});

describe("the methods as choices (a make step's)", () => {
	/** The form with no press of its own, its flow offering `methods`, its attempt started as `started` says. */
	async function choicesForm(
		methods: Flows[number]["methods"],
		started: (method: string) => Attempt,
	): Promise<PageStandIns> {
		const attempt = standInValue<Attempt | null>(null);
		const opened = await pageStandIns(
			{
				builtIns: ["things", "auth"],
				serve: [signIns([{ flow: FLOW, methods }], attempt, started, async () => null)],
			},
			context,
		);
		page = opened;
		window.open = () => null;
		opened.render(<SignInFormView flow={FLOW} name="Anthropic" onDone={() => {}} press="choices" />);
		return opened;
	}

	/** The starts the page sent. */
	const starts = (on: PageStandIns) => on.log.calls.flatMap(({ method, args }) => (method === "start" ? [args] : []));

	/** An attempt by `method` asking for a key. */
	const askingKey = (method: string): Attempt => ({
		status: "working",
		attempt: ATTEMPT,
		flow: FLOW,
		method,
		thing: null,
		target: "",
		chose: null,
		// SAFETY: the stand-in assigns this opaque id in place of the sign-in server.
		prompt: { prompt: "prompt-key" as PromptId, type: "secret", said: { kind: "theirs", text: "API key" } },
		notices: [],
	});

	it("shows several methods as rows, no Sign in, nothing started, and starts the one pressed", async () => {
		const on = await choicesForm(
			[
				{ method: "oauth", label: messages.message("withBrowser"), browser: true },
				{ method: "key", label: messages.message("pasteCode") },
			],
			askingKey,
		);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-providers-method-item]").length, 2));
		assert.ok(document.querySelector("[data-providers-start]") === null, "no Sign in press");
		assert.deepEqual(starts(on), [], "nothing started by showing them");
		await on.user.click(document.querySelector<HTMLButtonElement>('[data-providers-method-item="key"]')!);
		await on.screen.findByLabelText("API key");
		assert.deepEqual(starts(on), [{ flow: FLOW, method: "key", way: { kind: "default" } }]);
		assert.ok(
			document.querySelector('[data-providers-method-item="key"][aria-current="true"]') !== null,
			"the one started marked",
		);
		assert.deepEqual(on.errors, []);
	});

	it("starts one method needing no browser as it shows: its key's field, no row, no Sign in, no Cancel", async () => {
		const on = await choicesForm([{ method: "key", label: messages.message("pasteCode") }], askingKey);
		await on.screen.findByLabelText("API key");
		assert.deepEqual(starts(on), [{ flow: FLOW, method: "key", way: { kind: "default" } }]);
		assert.ok(document.querySelector("[data-providers-method-item], [data-providers-start]") === null);
		assert.ok(document.querySelector("[data-providers-cancel]") === null, "leaving the form is its cancel");
		assert.deepEqual(on.errors, []);
	});

	it("waits for the press of one browser method: its tab opens only in a press", async () => {
		const on = await choicesForm(FLOWS[0]!.methods, (method) => ({ ...waitingOn(RETURN), method }));
		await waitFor(() => assert.ok(document.querySelector('[data-providers-method-item="oauth"]') !== null));
		assert.deepEqual(starts(on), [], "nothing started");
		await on.user.click(document.querySelector<HTMLButtonElement>('[data-providers-method-item="oauth"]')!);
		await on.screen.findByText("Open Anthropic to sign in");
		assert.deepEqual(starts(on), [{ flow: FLOW, method: "oauth", way: { kind: "default" } }]);
		assert.deepEqual(on.errors, []);
	});
});

describe("a sign-in for a thing", () => {
	it("resumes only in the form of its target: another target in the same thing shows its own Sign in", async () => {
		const thing = ids.thing("files");
		const running: Attempt = { ...waitingOn(RETURN), thing, target: "server-a" };
		const opened = await pageStandIns(
			{
				builtIns: ["things"],
				serve: [
					{
						serve: (host) =>
							host.serve(
								CredentialSignIn,
								(_params, _principal, _admitted, self) => ({
									flows: constant(FLOWS),
									attempt: standInValue<Attempt | null>(running).watch(self),
									start: async () => ATTEMPT,
									answer: async () => null,
									cancel: async () => null,
								}),
								{ admit: () => constant(allow({})) },
							),
					},
				],
			},
			context,
		);
		page = opened;
		const start = async () => ATTEMPT;
		opened.render(
			<>
				<div data-form="a">
					<SignInFormView flow={FLOW} forThing={{ thing, target: "server-a", start }} name="A" onDone={() => {}} />
				</div>
				<div data-form="b">
					<SignInFormView flow={FLOW} forThing={{ thing, target: "server-b", start }} name="B" onDone={() => {}} />
				</div>
			</>,
		);
		await opened.screen.findByText("Open A to sign in");
		assert.ok(opened.screen.queryByText("Open B to sign in") === null, "B's form shows no attempt of A's");
		assert.equal(
			document.querySelector('[data-form="b"] button')?.textContent,
			"Sign in",
			"B's form offers its own sign-in",
		);
		assert.deepEqual(opened.errors, []);
	});
});

// Page audit round 2 (auth-small-1 M3): the page classified pi-ai's English itself; the server says each text now.
describe("a sign-in's texts as the server said them", () => {
	it("says Auth's messages with the provider's name, a flow's own words as they are, pi-ai's kept text under a failure", async () => {
		const on = await pressed("https://pi.example.test/", {
			status: "ended",
			attempt: ATTEMPT,
			flow: FLOW,
			method: "oauth",
			thing: null,
			target: "",
			chose: null,
			failure: {
				said: { kind: "known", key: "notCompleted" },
				detail: "OpenAI Codex token exchange failed (400)",
				retry: "choose",
			},
			notices: [
				{ type: "auth_url", url: "https://claude.ai/oauth/authorize" },
				{ type: "info", said: { kind: "theirs", text: "Your workspace's own note." } },
			],
		});
		assert.equal(
			document.querySelector("[data-providers-attempt] [data-error-line]")?.textContent,
			"Signing in to Anthropic didn't finish. Try signing in again.",
		);
		assert.equal(
			document.querySelector("[data-providers-detail]")?.textContent,
			"OpenAI Codex token exchange failed (400)",
		);
		assert.ok(on.screen.queryByText("Your workspace's own note.") !== null, "the flow's own note");
		assert.deepEqual(on.errors, []);
	});
});

// The redirect probe's login flow's ways (`test/plugins/redirect-probe/server.ts`), as the server's sign-in answers
// them: `oauth` asks a choice of way whose default (the browser) the server answers by the start's way, then waits on
// the provider's address and the pasted code; `plain` asks a choice without a default, which the person answers.
describe("a flow's choice of way", () => {
	const LOGIN = "roam-test-redirect-probe.login" as FlowName;
	const CHOICE = "prompt-choice" as PromptId;
	const LOGIN_FLOWS = [
		{
			flow: LOGIN,
			methods: [
				{ method: "oauth", label: messages.message("withBrowser"), browser: true as const },
				// Its label unshown: a form offers one method here.
				{ method: "plain", label: messages.message("withBrowser") },
			],
		},
	];
	const theirs = (text: string) => ({ kind: "theirs" as const, text });
	/** The attempt a start by `method` makes, as the server makes it. */
	const started = (method: string): Attempt =>
		method === "oauth"
			? {
					status: "working",
					attempt: ATTEMPT,
					flow: LOGIN,
					method,
					thing: null,
					target: "",
					chose: {
						option: "browser",
						default: "browser",
						others: [{ option: "device", label: theirs("Device") }],
					},
					prompt: { prompt: PASTE, type: "manual_code", said: theirs("Paste the address"), returnTo: RETURN },
					notices: [{ type: "auth_url", url: "https://provider.invalid/login" }],
				}
			: {
					status: "working",
					attempt: ATTEMPT,
					flow: LOGIN,
					method,
					thing: null,
					target: "",
					chose: null,
					prompt: {
						prompt: CHOICE,
						type: "select",
						said: theirs("Which one?"),
						options: [
							{ option: "one", label: theirs("One") },
							{ option: "two", label: theirs("Two") },
						],
					},
					notices: [],
				};

	/** The probe's login form offering `method` alone, on a loopback page, drawn; its attempt `attempt`. */
	async function form(method: string, attempt: StandInValue<Attempt | null>): Promise<PageStandIns> {
		const answered = async ({ value }: { readonly value: string }) => {
			attempt.set({
				status: "done",
				attempt: ATTEMPT,
				flow: LOGIN,
				method,
				thing: null,
				target: "",
				chose: { option: value, others: [] },
				notices: [],
			});
			return null;
		};
		page = await pageStandIns(
			{
				builtIns: ["things"],
				address: "http://localhost:8788/",
				serve: [signIns(LOGIN_FLOWS, attempt, started, answered)],
			},
			context,
		);
		window.open = () => null;
		page.render(<SignInFormView flow={LOGIN} methods={[method]} name="Probe" onDone={() => {}} />);
		await waitFor(() => assert.ok(document.querySelector(`[data-providers-sign-in="${LOGIN}"]`) !== null));
		return page;
	}

	/** The `start` calls the page made, their arguments. */
	const starts = (on: PageStandIns) => on.log.calls.flatMap(({ method, args }) => (method === "start" ? [args] : []));

	it("starts nothing before the press, then starts by the default way and shows no choice", async () => {
		const on = await form("oauth", standInValue<Attempt | null>(null));
		const start = await on.screen.findByRole("button", { name: "Sign in" });
		assert.deepEqual(on.log.calls, [], "nothing started on the form's view");
		await on.user.click(start);
		await waitFor(() => assert.ok(document.querySelector("[data-providers-open]") !== null, "the provider to open"));
		assert.deepEqual(
			starts(on),
			[{ flow: LOGIN, method: "oauth", way: { kind: "default" } }],
			"one start, by default",
		);
		assert.ok(document.querySelector("[data-providers-option]") === null, "no choice shown");
		assert.ok(document.querySelector("[data-providers-prompt]") === null, "no paste field");
		assert.ok(document.querySelector("[data-providers-doesnt-work]") !== null, "the paste under Doesn't work?");
		assert.deepEqual(on.errors, []);
	});

	// SAFETY: the stand-in issues this opaque id for its second attempt.
	const other = "attempt-2" as AttemptId;
	const finished = (attempt: AttemptId): Attempt => ({
		status: "done",
		attempt,
		flow: LOGIN,
		method: "oauth",
		thing: null,
		target: "",
		chose: null,
		notices: [],
	});

	/** The person picked another way, but the second start hasn't answered yet. */
	async function replacing() {
		const attempt = standInValue<Attempt | null>(null);
		const replacement = Promise.withResolvers<Attempt>();
		let first = true;
		const begin = (method: string) => {
			if (!first) return replacement.promise;
			first = false;
			return started(method);
		};
		const on = await pageStandIns(
			{
				builtIns: ["things"],
				address: "http://localhost:8788/",
				serve: [signIns(LOGIN_FLOWS, attempt, begin, async () => null)],
			},
			context,
		);
		page = on;
		window.open = () => null;
		const received: AttemptId[] = [];
		const matching: AttemptId[] = [];
		on.render(
			<>
				<section aria-label="Probe">
					<SignInResume value="started-here">
						<SignInFormView flow={LOGIN} methods={["oauth"]} name="Probe" onDone={(id) => received.push(id)} />
					</SignInResume>
				</section>
				<SignInFormView flow={LOGIN} methods={["oauth"]} name="Other" onDone={(id) => matching.push(id)} />
			</>,
		);
		const probe = within(await on.screen.findByRole("region", { name: "Probe" }));
		await on.user.click(await probe.findByRole("button", { name: "Sign in" }));
		await on.user.click(await probe.findByRole("button", { name: "Doesn't work?" }));
		await on.user.click(probe.getByRole("button", { name: "Device" }));
		await waitFor(() => assert.equal(starts(on).length, 2));
		return { on, probe, attempt, replacement, received, matching };
	}

	it("hands on only the replacement when the first way finishes before the second starts", async () => {
		const { on, probe, attempt, replacement, received, matching } = await replacing();
		attempt.set(finished(ATTEMPT));
		// The matching form confirms the first success reached the page before we let the second start.
		await waitFor(() => assert.deepEqual(matching, [ATTEMPT]));
		probe.getByRole("button", { name: "Cancel" });
		replacement.resolve(finished(other));
		await waitFor(() => assert.ok(received.includes(other)));
		assert.deepEqual(received, [other]);
		assert.deepEqual(on.errors, []);
	});

	it("cancels the superseded way if starting its replacement fails", async () => {
		const { on, replacement, received } = await replacing();
		replacement.reject(invalid("args", "test: replacement refused"));
		await waitFor(() =>
			assert.deepEqual(
				on.log.calls.flatMap(({ method, args }) => (method === "cancel" ? [args] : [])),
				[{ attempt: ATTEMPT }],
			),
		);
		assert.deepEqual(received, []);
		assert.deepEqual(on.errors, []);
	});

	it("cancels a replacement that starts after Cancel was pressed on the previous way", async () => {
		const { on, probe, replacement, received } = await replacing();
		await on.user.click(probe.getByRole("button", { name: "Cancel" }));
		replacement.resolve(finished(other));
		await waitFor(() =>
			assert.deepEqual(
				on.log.calls.flatMap(({ method, args }) => (method === "cancel" ? [args] : [])),
				[{ attempt: ATTEMPT }, { attempt: other }],
			),
		);
		assert.deepEqual(received, []);
		assert.deepEqual(on.errors, []);
	});

	it("asks a choice without a default, and the pick finishes it", async () => {
		const on = await form("plain", standInValue<Attempt | null>(null));
		await on.user.click(await on.screen.findByRole("button", { name: "Sign in" }));
		const two = await waitFor(() => {
			const found = document.querySelector<HTMLElement>('[data-providers-option="two"]');
			assert.ok(found !== null, "the choice asked");
			return found;
		});
		assert.deepEqual(
			starts(on),
			[{ flow: LOGIN, method: "plain", way: { kind: "default" } }],
			"one start, by default",
		);
		await on.user.click(two);
		await waitFor(() => assert.ok(document.querySelector("[data-providers-done]") !== null, "done"));
		assert.deepEqual(
			on.log.calls.flatMap(({ method, args }) => (method === "answer" ? [args] : [])),
			[{ prompt: CHOICE, value: "two" }],
			"the pick answered",
		);
		assert.deepEqual(on.errors, []);
	});
});
