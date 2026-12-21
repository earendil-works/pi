// The people's sign-ins (`credential-sign-ins.ts`): a key flow and an OAuth flow run to a finished
// attempt through the person's `CredentialSignIn` (questions, their answers, the flow's notices), the credential in no
// value the page gets; a cancel ends the attempt; a new start replaces the running one (the old id adopts nothing); a
// flow of no model provider runs through the same attempts, and adopting it into a model provider is refused; a sign-in
// for a thing hands the thing and the start's target to its flow and names the thing in its attempt; only a person signs in; pi-ai's texts are said
// on the server as Auth's messages, a flow's own as it said them; a failure ends the attempt in the flow's own words
// (`failures: "own"`) or, pi-ai's (the default), without what a provider's server answered: a failure no rule takes in
// general words with at most its status.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type JsonValue,
	type Provider,
	until,
} from "@earendil-works/pi-roam/v1";
import {
	type Attempt,
	type AttemptId,
	type Failure,
	flowOf,
	type Said,
	type SaidKey,
} from "@earendil-works/pi-roam/v1/auth";
import { CredentialFlows, CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { ids, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { fauxProvider } from "@earendil-works/pi-roam/v1/worker";
import { builtInModelProviders } from "../contract.ts";
import { own } from "./own-ids.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

const Anthropic = builtInModelProviders().find(({ name }) => name === "pi.providers.anthropic")!;

/** An OAuth provider whose login shows the provider's address and a device code, then asks for a pasted code. */
const OAUTH: Provider = {
	...fauxProvider({ provider: "test-oauth" }).provider,
	auth: {
		oauth: {
			name: "Test OAuth",
			login: async (interaction) => {
				interaction.notify({ type: "auth_url", url: "https://example.com/sign-in" });
				interaction.notify({
					type: "device_code",
					userCode: "ABCD-1234",
					verificationUri: "https://example.com/device",
				});
				const code = await interaction.prompt({ type: "manual_code", message: "Paste the code" });
				return { type: "oauth", access: code, refresh: "r", expires: Date.now() + 3_600_000 };
			},
			refresh: async (credential) => credential,
			toAuth: async (credential) => ({ apiKey: credential.access }),
		},
	},
};

/** A flow of no model provider (an MCP server's sign-in, say), through the same registry and attempts. */
const OTHER = defineFacet((_host, self) =>
	self.contribute(CredentialFlows, [
		{
			flow: own.flow("test.other"),
			methods: [{ method: "token", label: { namespace: "test", key: "token", params: [] } }],
			run: async (interaction) =>
				({ token: await interaction.prompt({ type: "secret", message: "Token" }) }) as JsonValue,
		},
	]),
);

/** A flow whose login asks its choice of way first (pi-ai's "browser or a code", the browser its default), then a code. */
const CHOOSING = defineFacet((_host, self) =>
	self.contribute(CredentialFlows, [
		{
			flow: own.flow("test.choosing"),
			methods: [{ method: "oauth", label: { namespace: "test", key: "oauth", params: [] } }],
			run: async (interaction) => {
				const way = await interaction.prompt({
					type: "select",
					message: "How do you sign in?",
					options: [
						{ id: "browser", label: "In this browser" },
						{ id: "code", label: "With a code" },
					],
					default: "browser",
				});
				return {
					way,
					code: await interaction.prompt({ type: "manual_code", message: "Paste the code" }),
				} as JsonValue;
			},
		},
	]),
);

/**
 * A flow telling pi-ai's own texts (Anthropic's login, word for word: its choice of way, its copy-code address and
 * question, its exchange), one note of its own, then failing as pi-ai does for a code of an older sign-in.
 */
const PI_AI_WORDS = defineFacet((_host, self) =>
	self.contribute(CredentialFlows, [
		{
			flow: own.flow("test.pi-ai-words"),
			methods: [{ method: "oauth", label: { namespace: "test", key: "oauth", params: [] } }],
			run: async (interaction) => {
				await interaction.prompt({
					type: "select",
					message: "Select Anthropic login method:",
					options: [
						{ id: "browser", label: "Browser login (default)" },
						{ id: "code", label: "Copy code login (headless)" },
					],
					default: "browser",
				});
				interaction.notify({
					type: "auth_url",
					url: "https://example.com/sign-in",
					instructions: "Complete login in your browser, then copy the code Anthropic shows and paste it here.",
				});
				interaction.notify({ type: "info", message: "Your workspace's own note." });
				interaction.notify({ type: "progress", message: "Exchanging authorization code for tokens..." });
				await interaction.prompt({
					type: "manual_code",
					message: "Paste the code Anthropic shows after you sign in:",
					placeholder: "code#state",
				});
				throw new Error("OAuth state mismatch");
			},
		},
	]),
);

/** Auth's message `key` as a sign-in's text. */
const known = (key: SaidKey): Said => ({ kind: "known", key });

let s: ProvidersServer | undefined;

afterEach(async () => {
	await s?.close();
	s = undefined;
});

/** Whether `value` is attempt `attempt` at `status` (and, working, with a question). */
const at = (value: Attempt | null, attempt: AttemptId, status: Attempt["status"]) =>
	value?.attempt === attempt && value.status === status && (value.status !== "working" || value.prompt !== null);

describe("signing in", () => {
	it("runs a key flow to a finished attempt, the key in no value the page gets", async () => {
		s = await providersServer();
		const ann = await s.person("Ann");
		await s.signInAs(ann, async (sign, ctx) => {
			const flows = sign.flows.value.map(({ flow }) => flow);
			assert.ok(flows.includes(flowOf(Anthropic)));
			const attempt = await sign.start({ flow: flowOf(Anthropic), method: "api_key" }, ctx);
			const asked = await until(
				sign.attempt,
				(value) => at(value, attempt, "working"),
				within("the question", context),
			);
			assert.equal(asked?.status === "working" ? asked.prompt?.type : undefined, "secret");
			await sign.answer(
				{ prompt: asked?.status === "working" ? asked.prompt!.prompt : own.prompt(""), value: "sk-hidden" },
				ctx,
			);
			const done = await until(sign.attempt, (value) => at(value, attempt, "done"), within("the end", context));
			assert.ok(!JSON.stringify(done).includes("sk-hidden"));
		});
	});

	it("tells an OAuth flow's address and device code, then takes the pasted code", async () => {
		s = await providersServer([{ flow: own.flow("test.oauth"), provider: OAUTH }]);
		const ann = await s.person("Ann");
		await s.signInAs(ann, async (sign, ctx) => {
			const attempt = await sign.start({ flow: own.flow("test.oauth"), method: "oauth" }, ctx);
			const asked = await until(
				sign.attempt,
				(value) => at(value, attempt, "working"),
				within("the question", context),
			);
			assert.deepEqual(
				asked?.notices.map(({ type }) => type),
				["auth_url", "device_code"],
			);
			assert.equal(asked?.status === "working" ? asked.prompt?.type : undefined, "manual_code");
		});
		assert.ok(await s.signIn(ann, own.flow("test.oauth"), "oauth", "the-code"));
	});

	it("ends an attempt on cancel, and a new start replaces the running one, whose id then adopts nothing", async () => {
		s = await providersServer();
		const ann = await s.person("Ann");
		const first = await s.signInAs(ann, async (sign, ctx) => {
			const attempt = await sign.start({ flow: flowOf(Anthropic), method: "api_key" }, ctx);
			await until(sign.attempt, (value) => at(value, attempt, "working"), within("the question", context));
			await sign.cancel({ attempt }, ctx);
			assert.equal(sign.attempt.value, null);
			const replaced = await sign.start({ flow: flowOf(Anthropic), method: "api_key" }, ctx);
			await until(sign.attempt, (value) => at(value, replaced, "working"), within("the question", context));
			await sign.start({ flow: flowOf(Anthropic), method: "api_key" }, ctx);
			return replaced;
		});
		await refused(
			s.things.make(
				{
					kind: Anthropic.name,
					name: "M",
					workspace: s.pi,
					input: { attempt: first },
					by: { kind: "person", person: ann.person },
				},
				context,
			),
			"invalid",
			"noAttempt",
		);
	});

	it("runs a flow of no model provider through the same attempts; a model provider refuses its attempt", async () => {
		s = await providersServer([], [{ name: "test-other", facet: OTHER }]);
		const ann = await s.person("Ann");
		const attempt = await s.signIn(ann, own.flow("test.other"), "token");
		await refused(
			s.things.make(
				{
					kind: Anthropic.name,
					name: "M",
					workspace: s.pi,
					input: { attempt },
					by: { kind: "person", person: ann.person },
				},
				context,
			),
			"invalid",
			"noAttempt",
		);
	});

	// Page audit round 2 (auth-small-1 M4): every page showing the attempt answered the choice itself, so with two tabs
	// the second's answer was refused under its form.
	it("answers the flow's choice of way by the start's way on the server, asking the person only for `ask`", async () => {
		s = await providersServer([], [{ name: "test-choosing", facet: CHOOSING }]);
		const ann = await s.person("Ann");
		const flow = own.flow("test.choosing");
		await s.signInAs(ann, async (sign, ctx) => {
			const byDefault = await sign.start({ flow, method: "oauth", way: { kind: "default" } }, ctx);
			const coded = await until(
				sign.attempt,
				(value) => at(value, byDefault, "working"),
				within("the code", context),
			);
			assert.equal(coded?.status === "working" ? coded.prompt?.type : undefined, "manual_code", "no choice asked");
			assert.deepEqual(coded?.chose, {
				option: "browser",
				default: "browser",
				others: [{ option: "code", label: { kind: "theirs", text: "With a code" } }],
			});
			const other = await sign.start({ flow, method: "oauth", way: { kind: "option", option: "code" } }, ctx);
			const otherWay = await until(
				sign.attempt,
				(value) => at(value, other, "working"),
				within("the other", context),
			);
			assert.equal(otherWay?.chose?.option, "code", "the option asked for");
			const asking = await sign.start({ flow, method: "oauth", way: { kind: "ask" } }, ctx);
			const asked = await until(
				sign.attempt,
				(value) => at(value, asking, "working"),
				within("the choice", context),
			);
			const choice = asked?.status === "working" ? asked.prompt : null;
			assert.equal(choice?.type, "select", "asked of the person");
			assert.equal(asked?.chose, null, "nothing answered yet");
			await sign.answer({ prompt: choice!.prompt, value: "code" }, ctx);
			const answered = await until(
				sign.attempt,
				(value) => value?.attempt === asking && value.chose !== null,
				within("the person's answer", context),
			);
			assert.equal(answered?.chose?.option, "code", "the person's answer, told");
		});
	});

	// Page audit round 2 (auth-small-1 M3): pi-ai's English reached the page, which classified it again at every render.
	it("says pi-ai's texts as Auth's messages, a flow's own as it said them, never pi-ai's English in the attempt", async () => {
		s = await providersServer([], [{ name: "test-pi-ai-words", facet: PI_AI_WORDS }]);
		const ann = await s.person("Ann");
		const flow = own.flow("test.pi-ai-words");
		await s.signInAs(ann, async (sign, ctx) => {
			const attempt = await sign.start({ flow, method: "oauth", way: { kind: "ask" } }, ctx);
			const choosing = await until(
				sign.attempt,
				(value) => at(value, attempt, "working"),
				within("the choice", context),
			);
			const choice = choosing?.status === "working" ? choosing.prompt : null;
			assert.ok(choice?.type === "select");
			assert.deepEqual(
				[choice.said, choice.options.map(({ label }) => label)],
				[known("chooseMethod"), [known("withBrowser"), known("pasteCode")]],
			);
			await sign.answer({ prompt: choice.prompt, value: "code" }, ctx);
			const pasting = await until(
				sign.attempt,
				(value) => value?.attempt === attempt && value.status === "working" && value.prompt?.type === "manual_code",
				within("the code", context),
			);
			const asked = pasting?.status === "working" ? pasting.prompt : null;
			// pi-ai's `code#state` is no example the person reads, nor an address to go back to: neither is sent.
			assert.deepEqual(asked, { prompt: asked?.prompt, type: "manual_code", said: known("pasteProviderCode") });
			// The copy-code instructions repeat the question: not told.
			assert.deepEqual(pasting?.notices, [
				{ type: "auth_url", url: "https://example.com/sign-in" },
				{ type: "info", said: { kind: "theirs", text: "Your workspace's own note." } },
				{ type: "progress", said: known("finishing") },
			]);
			assert.deepEqual(pasting?.chose?.others, [{ option: "browser", label: known("withBrowser") }]);
			await sign.answer({ prompt: asked!.prompt, value: "old#state" }, ctx);
			const ended = await until(
				sign.attempt,
				(value) => at(value, attempt, "ended"),
				within("the failure", context),
			);
			// Said for a flow that asked for a code alone, Try again the same way.
			assert.deepEqual(ended?.status === "ended" ? ended.failure : undefined, {
				said: known("olderCode"),
				retry: "same",
			});
		});
	});

	it("lets only a person sign in", async () => {
		s = await providersServer();
		await refused(
			s.signInAs({ kind: "worker", session: ids.session("s1") }, async (sign) => sign.flows.value),
			"forbidden",
		);
	});

	it("lets a new sign-in start at once after cancelling one whose flow ignores its abort (Astra)", async () => {
		const running = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const slow = defineFacet((_host, self) =>
			self.contribute(CredentialFlows, [
				{
					flow: own.flow("test.slow"),
					methods: [{ method: "m", label: { namespace: "test", key: "m", params: [] } }],
					run: async () => {
						running.resolve();
						await finish.promise;
						return "ok";
					},
				},
			]),
		);
		s = await providersServer([], [{ name: "test-slow", facet: slow }]);
		const ann = await s.person("Ann");
		try {
			await s.signInAs(ann, async (sign, ctx) => {
				const attempt = await sign.start({ flow: own.flow("test.slow"), method: "m" }, ctx);
				await running.promise;
				await sign.cancel({ attempt }, ctx);
				const next = await sign.start({ flow: flowOf(Anthropic), method: "api_key" }, ctx);
				await until(sign.attempt, (value) => at(value, next, "working"), within("the next sign-in", context));
				// The cancelled flow ending late shows nothing and keeps nothing.
				finish.resolve();
				await until(sign.attempt, (value) => at(value, next, "working"), within("still the next one", context));
			});
		} finally {
			finish.resolve();
		}
	});

	describe("a failed flow's end", () => {
		/** What each test method's flow throws: words for the person, none, pi-ai's with a body, a status, a parser's. */
		const THROWN = {
			worded: " That code was wrong: 42. ",
			mute: "",
			token: 'OpenAI Codex token exchange failed (400): {"access_token":"tok-42"}',
			teapot: "Something failed. status=418; body=tok-42",
			parse: "Unexpected end of JSON input",
		} as const;
		type Thrown = keyof typeof THROWN;

		/** A flow named `name` whose failures are `failures` (none: left to the default), failing by its method. */
		const failing = (name: string, failures?: "own" | "pi-ai") =>
			defineFacet((_host, self) =>
				self.contribute(CredentialFlows, [
					{
						flow: own.flow(name),
						...(failures === undefined ? {} : { failures }),
						methods: Object.keys(THROWN).map((method) => ({
							method,
							label: { namespace: "test", key: method, params: [] },
						})),
						run: async (_interaction, { method }) => {
							throw new Error(THROWN[method as Thrown]);
						},
					},
				]),
			);

		/** How each of `expected`'s methods ends an attempt of flow `name`. */
		async function ends(name: string, expected: Readonly<Partial<Record<Thrown, Failure>>>) {
			const ann = await s!.person("Ann");
			await s!.signInAs(ann, async (sign, ctx) => {
				for (const [method, failure] of Object.entries(expected)) {
					const attempt = await sign.start({ flow: own.flow(name), method }, ctx);
					const ended = await until(sign.attempt, (value) => at(value, attempt, "ended"), within(method, context));
					assert.deepEqual(ended?.status === "ended" ? ended.failure : undefined, failure, method);
				}
			});
		}

		/** Signing in to the provider failing, with the status it held (`detail`) where there was one. */
		const failedTo = (detail?: string): Failure => ({
			said: known("failedTo"),
			...(detail === undefined ? {} : { detail }),
			retry: "choose",
		});

		/** pi-ai's token exchange failing, its words and status kept below. */
		const TOKEN: Failure = {
			said: known("notCompleted"),
			detail: "OpenAI Codex token exchange failed (400)",
			retry: "choose",
		};

		it("is a flow's own words as they are, else that signing in failed (`failures: own`)", async () => {
			s = await providersServer([], [{ name: "test-own", facet: failing("test.own", "own") }]);
			const theirs = (text: string): Failure => ({ said: { kind: "theirs", text }, retry: "choose" });
			await ends("test.own", {
				worded: theirs("That code was wrong: 42."),
				mute: { said: known("failed"), retry: "choose" },
				token: theirs(THROWN.token),
			});
		});

		it("is pi-ai's words without a provider's answer, any other failure general words with its status at most (`failures: pi-ai`; Astra)", async () => {
			s = await providersServer([], [{ name: "test-pi-ai", facet: failing("test.pi-ai", "pi-ai") }]);
			await ends("test.pi-ai", {
				token: TOKEN,
				teapot: failedTo("HTTP 418"),
				parse: failedTo(),
				worded: failedTo(),
				mute: failedTo(),
			});
		});

		it("is pi-ai's for a flow that doesn't say: the default fails closed", async () => {
			s = await providersServer([], [{ name: "test-default", facet: failing("test.default") }]);
			await ends("test.default", { token: TOKEN, worded: failedTo() });
		});
	});

	it("runs a sign-in its kind started for a thing: the flow gets it and the start's target, the attempt and the adopt name it", async () => {
		const seen: (string | null)[] = [];
		const targets: unknown[] = [];
		const forThing = defineFacet((_host, self) =>
			self.contribute(CredentialFlows, [
				{
					flow: own.flow("test.thing"),
					methods: [{ method: "oauth", label: { namespace: "test", key: "oauth", params: [] } }],
					run: async (_interaction, { thing, target }) => {
						seen.push(thing);
						targets.push(target);
						return {};
					},
				},
			]),
		);
		s = await providersServer([], [{ name: "test-thing", facet: forThing }]);
		const ann = await s.person("Ann");
		const thing = ids.thing("t1");
		const other = ids.thing("t2");
		const flow = own.flow("test.thing");
		// Server code (a kind, behind its thing's tick) starts it, with the person's own sign-ins.
		const sign = await s.host.get(CredentialSignIns, { person: ann.person }, context);
		try {
			const value = { alias: "web", url: "https://web.example/mcp" };
			const attempt = await sign.start({ flow, method: "oauth", thing, target: { key: "web", value } }, context);
			const done = await until(sign.attempt, (value) => at(value, attempt, "done"), within("done", context));
			assert.equal(done?.thing, thing);
			assert.equal(done?.target, "web", "the attempt names the target by its key");
			assert.deepEqual(targets, [value], "the flow gets the target's value, as it was given");
			await refused(sign.adopt({ attempt, flow, thing: other }, context), "invalid", "noAttempt");
			await refused(sign.adopt({ attempt, flow: own.flow("test.other"), thing }, context), "invalid", "noAttempt");
			assert.deepEqual(await sign.adopt({ attempt, flow, thing }, context), { flow, thing, credential: {} });
		} finally {
			sign.release();
		}
		assert.deepEqual(seen, [thing]);
	});

	it("starts no sign-in for a thing from a page: its flow runs for none", async () => {
		const seen: (string | null)[] = [];
		const forThing = defineFacet((_host, self) =>
			self.contribute(CredentialFlows, [
				{
					flow: own.flow("test.thing"),
					methods: [{ method: "oauth", label: { namespace: "test", key: "oauth", params: [] } }],
					run: async (_interaction, { thing }) => {
						seen.push(thing);
						return {};
					},
				},
			]),
		);
		s = await providersServer([], [{ name: "test-thing", facet: forThing }]);
		const ann = await s.person("Ann");
		const named = { flow: own.flow("test.thing"), method: "oauth", thing: ids.thing("t1") };
		await s.signInAs(ann, async (sign, ctx) => {
			const started = await sign.start(named, ctx).then(
				(attempt) => attempt,
				() => undefined,
			);
			if (started !== undefined) {
				const done = await until(sign.attempt, (value) => at(value, started, "done"), within("done", context));
				assert.equal(done?.thing, null);
			}
		});
		assert.ok(
			seen.every((thing) => thing === null),
			"a page's start names no thing",
		);
	});
});
