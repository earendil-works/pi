// The sign-in flows (`credential-flows.ts`): one entry per flow, the first by plugin name keeping a name another plugin
// contributes too (reported); a model provider kind's flow offers OAuth first, then its API key, each labelled with the
// provider's own text (the built-in list's, pinned to pi-ai by `kinds.test.ts`), loads its provider only when a
// sign-in runs, and starts no login for a sign-in cancelled while its provider loaded.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type Provider } from "@earendil-works/p4/v1";
import type { FlowName } from "@earendil-works/p4/v1/auth";
import { type CredentialFlow, CredentialFlows } from "@earendil-works/p4/v1/server/auth";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { modelProviderFlow } from "../credential-flows.ts";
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
		const flow = modelProviderFlow(
			own.flow("test.kind"),
			{ oauth: "Sign in with Test", apiKey: "Test API key" },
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
		assert.deepEqual(modelProviderFlow(own.flow("test.kind"), {}, async () => provider).methods, []);
	});

	it("loads its provider only when a sign-in runs, and runs that provider's login", async () => {
		let loads = 0;
		const flow = modelProviderFlow(own.flow("test.kind"), { apiKey: "Test API key" }, async () => {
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
		const flow = modelProviderFlow(own.flow("test.gated"), { apiKey: "Test API key" }, async () => {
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
