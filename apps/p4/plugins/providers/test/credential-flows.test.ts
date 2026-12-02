// The sign-in flows (`credential-flows.ts`): one entry per flow, the first by plugin name keeping a name another plugin
// contributes too (reported); a model provider kind's flow offers OAuth first, then its API key, each labelled with the
// provider's own text, and only the methods its provider has a login for.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type Provider } from "@earendil-works/p4/v1";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { type CredentialFlow, CredentialFlows } from "../contract.server.ts";
import { modelProviderFlow } from "../credential-flows.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

let s: ProvidersServer | undefined;

afterEach(async () => {
	await s?.close();
	s = undefined;
});

/** A flow named `flow` of no model provider. */
const flowOf = (flow: string): CredentialFlow => ({
	flow,
	methods: [{ method: "token", label: { namespace: "test", key: "token", params: [] } }],
	run: async () => ({}),
});

describe("the flows registry", () => {
	it("keeps the first by plugin name of a flow two plugins contribute, and reports the second", async () => {
		const first = flowOf("test.twice");
		const second = flowOf("test.twice");
		s = await providersServer(
			[],
			[
				{ name: "test-a", facet: defineFacet((_host, self) => self.contribute(CredentialFlows, [first])) },
				{ name: "test-b", facet: defineFacet((_host, self) => self.contribute(CredentialFlows, [second])) },
			],
		);
		const flows = (await s.host.registry(CredentialFlows, context)).value;
		assert.equal(flows.get("test.twice")?.value, first);
		assert.equal(flows.get("test.twice")?.plugin, "test-a");
		assert.ok(s.w.errors.some((error) => JSON.stringify(error).includes("contributed twice")));
	});
});

describe("a model provider kind's flow", () => {
	const base = fauxProvider({ provider: "test" }).provider;
	const login = async () => ({ type: "api_key" as const, key: "k" });
	const oauth = {
		name: "Test account",
		loginLabel: "Sign in with Test",
		login: async () => ({ type: "oauth" as const, access: "a", refresh: "r", expires: 0 }),
		refresh: async <T>(credential: T) => credential,
		toAuth: async () => ({}),
	};

	it("offers OAuth first, then the API key, labelled with the provider's own text", () => {
		const provider: Provider = {
			...base,
			auth: { oauth, apiKey: { name: "Test API key", login, resolve: async () => undefined } },
		};
		const flow = modelProviderFlow("test.kind", provider);
		assert.deepEqual(
			flow.methods.map(({ method, label }) => [method, label.params[0]]),
			[
				["oauth", "Sign in with Test"],
				["api_key", "Test API key"],
			],
		);
	});

	it("offers only the methods its provider has a login for", () => {
		const provider: Provider = { ...base, auth: { apiKey: { name: "Ambient", resolve: async () => undefined } } };
		assert.deepEqual(modelProviderFlow("test.kind", provider).methods, []);
	});
});
