// The sign-in flows (`credential-flows.ts`): one entry per flow, the first by plugin name keeping a name another plugin
// contributes too (reported); a model provider kind's flow offers OAuth first, then its API key, each labelled with the
// provider's own text (the built-in list's, pinned to pi-ai by `kinds.test.ts`), loads its provider only when a
// sign-in runs, and starts no login for a sign-in cancelled while its provider loaded; its failures are pi-ai's, so a
// login that fails ends with pi-ai's failure only as far as Auth's table passes it, any other in general words with at
// most its status (Copilot's real login on GitHub's stubbed answers).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type Provider, until } from "@earendil-works/pi-roam/v1";
import type { Failure, FlowName } from "@earendil-works/pi-roam/v1/auth";
import { loadProvider } from "@earendil-works/pi-roam/v1/server";
import { type CredentialFlow, CredentialFlows } from "@earendil-works/pi-roam/v1/server/auth";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { fauxProvider } from "@earendil-works/pi-roam/v1/worker";
import { labelsOf, piAiFlow } from "../credential-flows.ts";
import { own } from "./own-ids.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

let s: ProvidersServer | undefined;

afterEach(async () => {
	await s?.close();
	s = undefined;
});

/** A flow named `flow` of no model provider. */
const flowOf = (flow: FlowName): CredentialFlow => ({
	flow,
	methods: [{ method: "token", label: { namespace: "test", key: "token", params: [] } }],
	run: async () => ({}),
});

describe("the flows registry", () => {
	it("keeps the first by plugin name of a flow two plugins contribute, and reports the second", async () => {
		const first = flowOf(own.flow("test.twice"));
		const second = flowOf(own.flow("test.twice"));
		s = await providersServer(
			[],
			[
				{ name: "test-a", facet: defineFacet((_host, self) => self.contribute(CredentialFlows, [first])) },
				{ name: "test-b", facet: defineFacet((_host, self) => self.contribute(CredentialFlows, [second])) },
			],
		);
		const flows = (await s.host.registry(CredentialFlows, context)).value;
		assert.equal(flows.get(own.flow("test.twice"))?.value, first);
		assert.equal(flows.get(own.flow("test.twice"))?.plugin, "test-a");
		assert.ok(s.w.errors.some((error) => JSON.stringify(error).includes("contributed twice")));
	});
});

describe("a model provider kind's flow", () => {
	const login = async () => ({ type: "api_key" as const, key: "k" });
	const provider: Provider = {
		...fauxProvider({ provider: "test" }).provider,
		auth: { apiKey: { name: "Test API key", login, resolve: async () => undefined } },
	};
	const interaction = { signal: new AbortController().signal, prompt: async () => "", notify: () => {} };

	it("offers OAuth first, then the API key, labelled with the provider's own text", () => {
		const flow = piAiFlow(
			own.flow("test.kind"),
			labelsOf({ oauth: "Sign in with Test", apiKey: "Test API key" }),
			async () => {
				throw new Error("not loaded to list its methods");
			},
		);
		assert.deepEqual(
			flow.methods.map(({ method, label }) => [method, label.params[0]]),
			[
				["oauth", "Sign in with Test"],
				["api_key", "Test API key"],
			],
		);
		assert.deepEqual(piAiFlow(own.flow("test.kind"), labelsOf({}), async () => provider).methods, []);
	});

	it("loads its provider only when a sign-in runs, and runs that provider's login", async () => {
		let loads = 0;
		const flow = piAiFlow(own.flow("test.kind"), labelsOf({ apiKey: "Test API key" }), async () => {
			loads++;
			return provider;
		});
		assert.equal(loads, 0);
		s = await providersServer();
		const credential = await s.host.root(
			(ctx) => flow.run(interaction, { method: "api_key", thing: null }, ctx),
			context,
		);
		assert.deepEqual(credential, { type: "api_key", key: "k" });
		assert.equal(loads, 1);
	});

	it("starts no login for a sign-in cancelled while its provider loads", async () => {
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		let logins = 0;
		const recording: Provider = {
			...provider,
			auth: {
				apiKey: {
					name: "Test API key",
					login: async () => {
						logins++;
						return { type: "api_key", key: "k" };
					},
					resolve: async () => undefined,
				},
			},
		};
		const flow = piAiFlow(own.flow("test.gated"), labelsOf({ apiKey: "Test API key" }), async () => {
			entered.resolve();
			await release.promise;
			return recording;
		});
		s = await providersServer(
			[],
			[{ name: "test-gated", facet: defineFacet((_host, self) => self.contribute(CredentialFlows, [flow])) }],
		);
		const ann = await s.person("Ann");
		await s.signInAs(ann, async (sign, ctx) => {
			const attempt = await sign.start({ flow: own.flow("test.gated"), method: "api_key" }, ctx);
			await entered.promise;
			await sign.cancel({ attempt }, ctx);
		});
		release.resolve();
		for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
		assert.equal(logins, 0);
	});
});

describe("a model provider kind's failed login", () => {
	/** How the sign-in of a flow loading `load` ends (its questions answered blank). */
	async function ending(load: () => Promise<Provider>): Promise<Failure | undefined> {
		const flow = piAiFlow(own.flow("test.failing"), labelsOf({ oauth: "Sign in with Test" }), load);
		s = await providersServer(
			[],
			[{ name: "test-failing", facet: defineFacet((_host, self) => self.contribute(CredentialFlows, [flow])) }],
		);
		const ann = await s.person("Ann");
		let shown: Failure | undefined;
		await s.signInAs(ann, async (sign, ctx) => {
			const attempt = await sign.start({ flow: own.flow("test.failing"), method: "oauth" }, ctx);
			const answered = new Set<string>();
			for (;;) {
				const now = await until(
					sign.attempt,
					(value) =>
						value?.attempt === attempt &&
						(value.status === "ended" ||
							(value.status === "working" && value.prompt !== null && !answered.has(value.prompt.prompt))),
					within("a new question or the end", context),
				);
				if (now?.status === "ended") {
					shown = now.failure;
					return;
				}
				if (now?.status === "working" && now.prompt !== null) {
					answered.add(now.prompt.prompt);
					await sign.answer({ prompt: now.prompt.prompt, value: "" }, ctx);
				}
			}
		});
		return shown;
	}

	/** Signing in to the provider failing, with the status it held (`detail`) where there was one. */
	const failedTo = (detail?: string): Failure => ({
		said: { kind: "known", key: "failedTo" },
		...(detail === undefined ? {} : { detail }),
		retry: "choose",
	});

	/** A provider whose OAuth login throws `thrown`. */
	const throwing = (thrown: unknown): Provider => ({
		...fauxProvider({ provider: "test" }).provider,
		auth: {
			oauth: {
				name: "Test",
				login: async () => {
					throw thrown;
				},
				refresh: async (credential) => credential,
				toAuth: async (credential) => ({ apiKey: credential.access }),
			},
		},
	});

	it("says its failures are pi-ai's", () => {
		assert.equal(piAiFlow(own.flow("test.kind"), labelsOf({}), async () => throwing("")).failures, "pi-ai");
	});

	it("ends with pi-ai's failure as far as Auth's table passes it", async () => {
		const said = 'OpenAI Codex token exchange failed (400): {"access_token":"tok-SECRET"}';
		assert.deepEqual(await ending(async () => throwing(new Error(said))), {
			said: { kind: "known", key: "notCompleted" },
			detail: "OpenAI Codex token exchange failed (400)",
			retry: "choose",
		});
	});

	it("ends a failure no rule takes in general words, keeping only its status (Astra)", async () => {
		const said = 'Upstream failed: status=418; body={"access_token":"tok-SECRET"}';
		assert.deepEqual(await ending(async () => throwing(new Error(said))), failedTo("HTTP 418"));
	});

	it("ends a value thrown that is no Error in general words", async () => {
		assert.deepEqual(await ending(async () => throwing("a thrown text")), failedTo());
	});

	it("ends Copilot's real login on an empty answer from GitHub in general words (Astra: Unexpected end of JSON input)", async () => {
		const copilot = await loadProvider("github-copilot");
		assert.ok(copilot !== undefined);
		const real = globalThis.fetch;
		// GitHub's answers only; the test's own requests stay real.
		globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
			const url = new URL(input instanceof Request ? input.url : input);
			return url.hostname.endsWith("github.com") ? new Response("", { status: 200 }) : real(input, init);
		};
		try {
			assert.deepEqual(await ending(async () => copilot), failedTo());
		} finally {
			globalThis.fetch = real;
		}
	});
});
