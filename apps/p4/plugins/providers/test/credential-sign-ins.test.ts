// The people's sign-ins (`credential-sign-ins.ts`): a key flow and an OAuth flow run to a finished
// attempt through the person's `CredentialSignIn` (questions, their answers, the flow's notices), the credential in no
// value the page gets; a cancel ends the attempt; a new start replaces the running one (the old id adopts nothing); a
// flow of no model provider runs through the same attempts, and adopting it into a model provider is refused; a sign-in
// for a thing hands the thing to its flow and names it in its attempt; only a person signs in; a failure ends the
// attempt in the flow's own words (`failures: "own"`) or, pi-ai's (the default), without what a provider's server
// answered: a failure no rule takes in general words with at most its status.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type JsonValue,
	type Provider,
	until,
} from "@earendil-works/p4/v1";
import { type Attempt, type AttemptId, flowOf } from "@earendil-works/p4/v1/auth";
import { CredentialFlows, CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { ids, refused, within } from "@earendil-works/p4/v1/testing";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { BUILT_IN_MODEL_PROVIDERS } from "../contract.ts";
import { own } from "./own-ids.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

const Anthropic = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "pi.providers.anthropic")!;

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
				others: [{ option: "code", label: "With a code" }],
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

		/** How each of `expected`'s methods ends an attempt of flow `name`: the message's key and params. */
		async function ends(
			name: string,
			expected: Readonly<Partial<Record<Thrown, readonly [string, readonly string[]]>>>,
		) {
			const ann = await s!.person("Ann");
			await s!.signInAs(ann, async (sign, ctx) => {
				for (const [method, [key, params]] of Object.entries(expected)) {
					const attempt = await sign.start({ flow: own.flow(name), method }, ctx);
					const ended = await until(sign.attempt, (value) => at(value, attempt, "ended"), within(method, context));
					const shown = ended?.status === "ended" ? ended.message : undefined;
					assert.deepEqual([shown?.key, shown?.params], [key, params], method);
				}
			});
		}

		it("is a flow's own words as they are, else that signing in failed (`failures: own`)", async () => {
			s = await providersServer([], [{ name: "test-own", facet: failing("test.own", "own") }]);
			await ends("test.own", {
				worded: ["failedWith", ["That code was wrong: 42."]],
				mute: ["failed", []],
				token: ["failedWith", [THROWN.token]],
			});
		});

		it("is pi-ai's words without a provider's answer, any other failure general words with its status at most (`failures: pi-ai`; Astra)", async () => {
			s = await providersServer([], [{ name: "test-pi-ai", facet: failing("test.pi-ai", "pi-ai") }]);
			await ends("test.pi-ai", {
				token: ["failedPiAi", ["OpenAI Codex token exchange failed (400)"]],
				teapot: ["failedPiAi", ["HTTP 418"]],
				parse: ["failedPiAi", [""]],
				worded: ["failedPiAi", [""]],
				mute: ["failedPiAi", [""]],
			});
		});

		it("is pi-ai's for a flow that doesn't say: the default fails closed", async () => {
			s = await providersServer([], [{ name: "test-default", facet: failing("test.default") }]);
			await ends("test.default", {
				token: ["failedPiAi", ["OpenAI Codex token exchange failed (400)"]],
				worded: ["failedPiAi", [""]],
			});
		});
	});

	it("runs a sign-in its kind started for a thing: the flow gets it, the attempt and the adopt name it", async () => {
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
		const thing = ids.thing("t1");
		const other = ids.thing("t2");
		const flow = own.flow("test.thing");
		// Server code (a kind, behind its thing's tick) starts it, with the person's own sign-ins.
		const sign = await s.host.get(CredentialSignIns, { person: ann.person }, context);
		try {
			const attempt = await sign.start({ flow, method: "oauth", thing }, context);
			const done = await until(sign.attempt, (value) => at(value, attempt, "done"), within("done", context));
			assert.equal(done?.thing, thing);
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
