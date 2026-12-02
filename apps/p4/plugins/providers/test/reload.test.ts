// The providers plugin reloaded while used (testing.md rule 4): a refresh in flight across the reload stores its
// rotated token (written under a context nothing ends) and the next store's request waits for its lease instead of
// refreshing again; a session's model list held across the reload comes back complete with the same providers.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Provider, until } from "@earendil-works/p4/v1";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { within } from "../../../test/until.ts";
import { ModelProviderStore } from "../contract.server.ts";
import { BUILT_IN_MODEL_PROVIDERS, SessionModels } from "../contract.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

const Anthropic = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "providers.anthropic")!;
const PLUGIN = "@earendil-works/p4-providers";

let s: ProvidersServer | undefined;

afterEach(async () => {
	await s?.close();
	s = undefined;
});

/** An OAuth provider whose refresh waits until the case lets it end, counted. */
function slowOAuth() {
	const gate = Promise.withResolvers<void>();
	const state = { refreshes: 0, started: Promise.withResolvers<void>() };
	const provider: Provider = {
		...fauxProvider({ provider: "test-oauth" }).provider,
		auth: {
			oauth: {
				name: "Test OAuth",
				login: async () => ({ type: "oauth", access: "a0", refresh: "r0", expires: 1 }),
				refresh: async (credential) => {
					state.refreshes++;
					state.started.resolve();
					await gate.promise;
					return { ...credential, access: `a${state.refreshes}`, expires: Date.now() + 3_600_000 };
				},
				toAuth: async (credential) => ({ apiKey: credential.access }),
			},
		},
	};
	return { provider, state, release: () => gate.resolve() };
}

describe("a reload of the providers plugin while used", () => {
	it("keeps a refresh in flight: its rotated token stored, the next request waiting for it, not refreshing again", async () => {
		const test = slowOAuth();
		s = await providersServer([{ flow: "test.oauth", provider: test.provider }]);
		const store = await s.host.get(ModelProviderStore, {}, context);
		await store.create(
			{
				thing: "t1",
				provider: "test-oauth",
				credential: { type: "oauth", access: "old", refresh: "r", expires: 1 },
			},
			context,
		);
		const first = store.authorize({ thing: "t1" }, context).catch((error: unknown) => error);
		await test.state.started.promise;
		const reloading = s.w.reload(PLUGIN, context);
		test.release();
		await reloading;
		await first;
		const next = await s.host.get(ModelProviderStore, {}, context);
		assert.equal((await next.authorize({ thing: "t1" }, context)).auth.apiKey, "a1");
		assert.equal(test.state.refreshes, 1);
	});

	it("gives a session's held model list back complete with the same providers", async () => {
		s = await providersServer();
		const ann = await s.person("Ann");
		const session = await s.workspace("s1");
		const thing = await s.make(ann, session, Anthropic.name);
		await s.host.root(
			async (ctx) => {
				const list = await ctx.get(SessionModels, { session });
				await until(list.complete, (complete) => complete, within("the list", context));
				await s!.w.reload(PLUGIN, context);
				await until(
					list.state,
					(state) => state.kind === "live",
					within("the list after the reload", context, 5000),
				);
				await until(list.complete, (complete) => complete, within("the list complete again", context));
				assert.deepEqual(list.providers.value, [thing]);
			},
			context,
			{ principal: { kind: "worker", session } },
		);
	});
});
