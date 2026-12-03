// The providers plugin reloaded while used (testing.md rule 4): a refresh in flight across the reload, ending only after
// the old store object is gone, has its rotated refresh token written by the next one (never lost), and the next request uses
// it without refreshing again; a sign-in running across the reload goes with it and a new one runs; a session's
// model list held across the reload comes back complete with the same providers. The worker side across a reload of a
// kind's code: `end-to-end.test.ts`; the page's held objects heal through `useHeld` as every object's do.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Provider, until } from "@earendil-works/p4/v1";
import { Secrets, withSecret } from "@earendil-works/p4/v1/server";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { within } from "../../../test/until.ts";
import { ModelProviderStore } from "../contract.server.ts";
import { BUILT_IN_MODEL_PROVIDERS, SessionModels } from "../contract.ts";
import { type ProvidersServer, providersServer, storedProvider } from "./server-world.ts";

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
					return {
						...credential,
						access: `a${state.refreshes}`,
						refresh: "faux-reload-rotated-token",
						expires: Date.now() + 3_600_000,
					};
				},
				toAuth: async (credential) => ({ apiKey: credential.access }),
			},
		},
	};
	return { provider, state, release: () => gate.resolve() };
}

describe("a reload of the providers plugin while used", () => {
	it("keeps a refresh in flight: its rotated refresh token stored, the next request waiting for it, not refreshing again", async () => {
		const test = slowOAuth();
		s = await providersServer([{ flow: "test.oauth", provider: test.provider }]);
		const store = await s.host.get(ModelProviderStore, {}, context);
		const thing = await s.thing();
		await store.create(
			{
				thing,
				workspace: s.pi,
				provider: "test-oauth",
				credential: { type: "oauth", access: "old", refresh: "faux-reload-original-token", expires: 1 },
			},
			context,
		);
		const first = store.authorize({ thing }, context).catch(() => undefined);
		try {
			await test.state.started.promise;
			// The old object's drain bound passes before the provider answers. The replacement and metadata settle
			// through fresh references without the original call context.
			await s.w.reload(PLUGIN, context);
			// A request of the next object while the refresh still runs waits for its lease.
			const next = await s.host.get(ModelProviderStore, {}, context);
			const second = next.authorize({ thing }, context);
			test.release();
			await first;
			assert.equal((await second).auth.apiKey, "a1");
			assert.equal((await next.authorize({ thing }, context)).auth.apiKey, "a1");
			assert.equal(test.state.refreshes, 1);
			const token = storedProvider(s.w, thing)?.token;
			assert.ok(typeof token === "string");
			const secrets = await s.host.get(Secrets, {}, context);
			assert.ok(
				await withSecret(
					secrets,
					{ thing, token },
					(value) => {
						const credential = new TextDecoder().decode(value);
						return (
							credential.includes("faux-reload-rotated-token") &&
							!credential.includes("faux-reload-original-token")
						);
					},
					context,
				),
				"the rotated refresh token did not survive reload in Secrets",
			);
		} finally {
			test.release();
			await first;
		}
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
				await until(list.state, (state) => state.kind === "live", within("the list after the reload", context));
				await until(list.complete, (complete) => complete, within("the list complete again", context));
				assert.deepEqual(list.providers.value, [thing]);
			},
			context,
			{ principal: { kind: "worker", session } },
		);
	});

	it("runs a new sign-in after a reload ended the one running", async () => {
		s = await providersServer();
		const ann = await s.person("Ann");
		await s.signInAs(ann, async (sign, ctx) => {
			const attempt = await sign.start({ flow: Anthropic.name, method: "api_key" }, ctx);
			await until(
				sign.attempt,
				(value) => value?.attempt === attempt && value.status === "working",
				within("the question", context),
			);
			await s!.w.reload(PLUGIN, context);
		});
		// The reload ended the person's object with its flows: the page signs in again.
		assert.ok(await s.signIn(ann, Anthropic.name, "api_key"));
	});
});
