// The providers plugin reloaded while used (testing.md rule 5): a refresh in flight across the reload, ending only after
// the old store object is gone, has its rotated refresh token written by the next one (never lost), and the next request uses
// it without refreshing again; a prepared credential write survives reload and can be recovered after restart;
// a sign-in running across the reload goes with it and a new one runs; a session's
// model list held across the reload comes back complete with the same providers. The worker side across a reload of a
// kind's code: `end-to-end.test.ts`; the page's held objects heal through `useHeld` as every object's do.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type Provider, until } from "@earendil-works/p4/v1";
import { Secrets, withSecret } from "@earendil-works/p4/v1/server";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { within } from "../../../test/until.ts";
import { ModelProviderStore } from "../contract.server.ts";
import { BUILT_IN_MODEL_PROVIDERS, flowOf, SessionModels } from "../contract.ts";
import providersFacet from "../server.ts";
import { own } from "./own-ids.ts";
import { type ProvidersServer, providersServer, storedPendingCredentialCount, storedProvider } from "./server-world.ts";

const Anthropic = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "@earendil-works/p4-providers.anthropic")!;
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
		s = await providersServer([{ flow: own.flow("test.oauth"), provider: test.provider }]);
		const store = await s.host.get(ModelProviderStore, {}, context);
		const thing = await s.thing();
		await store.create(
			{
				provider: thing,
				providerType: own.providerType("test-oauth"),
				credential: { type: "oauth", access: "old", refresh: "faux-reload-original-token", expires: 1 },
			},
			context,
		);
		const first = store.authorize({ provider: thing }, context).catch(() => undefined);
		try {
			await test.state.started.promise;
			// The old object's drain bound passes before the provider answers. The replacement and metadata settle
			// through fresh references without the original call context.
			await s.w.reload(PLUGIN, context);
			// A request of the next object while the refresh still runs waits for its lease.
			const next = await s.host.get(ModelProviderStore, {}, context);
			const second = next.authorize({ provider: thing }, context);
			test.release();
			await first;
			assert.equal((await second).auth.apiKey, "a1");
			assert.equal((await next.authorize({ provider: thing }, context)).auth.apiKey, "a1");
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

	// ERNDL-1282: Astra's post-landing review.
	it("keeps a prepared credential write across reload until a restart can settle it", async (t) => {
		const { provider } = fauxProvider({ provider: "test-replacement" });
		s = await providersServer([{ flow: own.flow("test.replacement"), provider }]);
		const { host, w } = s;
		const store = await host.get(ModelProviderStore, {}, context);
		const thing = await s.thing();
		await store.create(
			{
				provider: thing,
				providerType: own.providerType(provider.id),
				credential: { type: "oauth", access: "old", refresh: "faux-refresh", expires: 1 },
			},
			context,
		);
		const before = storedProvider(w, thing);
		assert.ok(typeof before?.token === "string" && typeof before.revision === "string");

		const preparing = Promise.withResolvers<void>();
		const write = Promise.withResolvers<void>();
		const committed = Promise.withResolvers<void>();
		const deliver = Promise.withResolvers<void>();
		const root = host.root.bind(host);
		const gate = t.mock.method(host, "root", async (...args: Parameters<typeof root>) => {
			gate.mock.restore();
			preparing.resolve();
			await write.promise;
			const result = await root(...args);
			committed.resolve();
			await deliver.promise;
			return result;
		});
		const replacement = assert.rejects(
			store.replace(
				{
					provider: thing,
					providerType: own.providerType(provider.id),
					credential: { type: "api_key", key: "faux-new" },
				},
				context,
			),
		);
		try {
			await preparing.promise;
			assert.equal(storedPendingCredentialCount(w, thing), 1);
			await w.reload(PLUGIN, context);
			// Only the old call is cut off at the drain bound; its background write is still parked.
			await replacement;
			await host.get(ModelProviderStore, {}, within("the reloaded provider store", context));
			assert.equal(storedPendingCredentialCount(w, thing), 1, "reload discarded the live credential preparation");

			// End the store object, not the host: the next object must load the persisted checkpoint.
			await w.reload(
				PLUGIN,
				context,
				defineFacet(() => {}),
			);
			await w.reload(PLUGIN, context, providersFacet);
			await host.get(ModelProviderStore, {}, within("the reopened provider store", context));
			assert.equal(storedPendingCredentialCount(w, thing), 1, "reopening discarded the live credential preparation");

			write.resolve();
			await committed.promise;
			const secrets = await host.get(Secrets, {}, context);
			const revision = await withSecret(secrets, { thing, token: before.token }, (_, next) => next, context);
			assert.notEqual(revision, before.revision);
			assert.equal(storedProvider(w, thing)?.revision, before.revision);

			// Stop before the old writer receives the result and can settle the Provider row.
			await w.stop(context);
			deliver.resolve();
			s = await s.restart();
			const reopened = await s.host.get(ModelProviderStore, {}, context);
			assert.equal(storedPendingCredentialCount(s.w, thing), 0);
			assert.equal(storedProvider(s.w, thing)?.revision, revision);
			assert.equal((await reopened.rows.one.page({ provider: thing }, 1, context)).items[0]?.method, "api_key");
		} finally {
			write.resolve();
			deliver.resolve();
			await replacement;
		}
	});

	it("gives a session's held model list back complete with the same providers", async () => {
		s = await providersServer();
		const ann = await s.person("Ann");
		const session = await s.workspace("s1");
		const thing = await s.make(ann, session, Anthropic);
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
			const attempt = await sign.start({ flow: flowOf(Anthropic), method: "api_key" }, ctx);
			await until(
				sign.attempt,
				(value) => value?.attempt === attempt && value.status === "working",
				within("the question", context),
			);
			await s!.w.reload(PLUGIN, context);
		});
		// The reload ended the person's object with its flows: the page signs in again.
		assert.ok(await s.signIn(ann, flowOf(Anthropic), "api_key"));
	});
});
