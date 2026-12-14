// The providers plugin reloaded while used: a rotation outlives its original store and remains leased until written,
// a superseded refresh cannot release the new credential's lease, a sign-in ended by reload can run again, and
// a session's held model list comes back complete.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { setImmediate } from "node:timers/promises";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type Provider,
	until,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { CredentialFlows, CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { Secrets, withSecret } from "@earendil-works/p4/v1/server/secrets";
import { refused, within } from "@earendil-works/p4/v1/testing";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { BUILT_IN_MODEL_PROVIDERS, SessionModels } from "../contract.ts";
import { ModelProviderStore } from "../own.server.ts";
import { own } from "./own-ids.ts";
import { holdProviderSignIn, type ProvidersServer, providersServer, storedProvider } from "./server-world.ts";

const Anthropic = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "pi.providers.anthropic")!;
const PLUGIN = "pi.providers";
const TEST_FLOW = own.flow("test.oauth");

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
		s = await providersServer([{ flow: TEST_FLOW, provider: test.provider }]);
		const store = await s.host.get(ModelProviderStore, {}, context);
		const thing = await s.thing();
		const signIn = await holdProviderSignIn(
			s.host,
			{
				provider: thing,
				providerType: own.providerType("test-oauth"),
				flow: TEST_FLOW,
				credential: { type: "oauth", access: "old", refresh: "faux-reload-original-token", expires: 1 },
			},
			context,
		);
		await store.create(signIn, context);
		const first = store.authorize({ provider: thing }, context).catch(() => undefined);
		try {
			await test.state.started.promise;
			// The old object's drain bound passes before the provider answers. The replacement and metadata settle
			// through fresh references without the original call context.
			await s.w.reload(PLUGIN, context);
			await first;
			// A request of the next object while the refresh still runs waits for its lease.
			const next = await s.host.get(ModelProviderStore, {}, context);
			const second = next.authorize({ provider: thing }, context);
			test.release();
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

	it("does not release the new secret's refresh lease when the superseded refresh ends after reload", async (t) => {
		const old = slowOAuth();
		const fresh = slowOAuth();
		const provider: Provider = {
			...old.provider,
			auth: {
				oauth: {
					...old.provider.auth.oauth!,
					refresh: async (credential, signal) => {
						if (credential.refresh === "old-refresh") {
							await old.provider.auth.oauth!.refresh(credential, signal);
							throw new Error("old refresh refused");
						}
						return fresh.provider.auth.oauth!.refresh(credential, signal);
					},
				},
			},
		};
		s = await providersServer([{ flow: TEST_FLOW, provider }]);
		const { host, w } = s;
		const store = await host.get(ModelProviderStore, {}, context);
		const thing = await s.thing();
		const args = { provider: thing, providerType: own.providerType(provider.id), flow: TEST_FLOW };
		const signIn = await holdProviderSignIn(
			host,
			{ ...args, credential: { type: "oauth", access: "old", refresh: "old-refresh", expires: 1 } },
			context,
		);
		await store.create(signIn, context);
		const first = store.authorize({ provider: thing }, context).catch(() => undefined);
		try {
			await old.state.started.promise;
			const again = await holdProviderSignIn(
				host,
				{ ...args, credential: { type: "oauth", access: "new", refresh: "new-refresh", expires: 1 } },
				context,
			);
			await store.replace(again, context);
			await w.reload(PLUGIN, context);
			await first;
			const next = await host.get(ModelProviderStore, {}, context);
			const second = next.authorize({ provider: thing }, context);
			try {
				await fresh.state.started.promise;
				const held = storedProvider(w, thing);
				assert.ok(held?.holder);
				const settled = Promise.withResolvers<void>();
				const root = host.root.bind(host);
				const gate = t.mock.method(host, "root", async (...args: Parameters<typeof root>) => {
					gate.mock.restore();
					const result = await root(...args);
					settled.resolve();
					return result;
				});
				old.release();
				await settled.promise;
				assert.equal(storedProvider(w, thing)?.holder, held.holder, "stale refresh released the new lease");
				assert.equal(storedProvider(w, thing)?.failedAt, 0, "stale refresh cooled the new credential");
				fresh.release();
				assert.equal((await second).auth.apiKey, "a1");
				assert.equal(fresh.state.refreshes, 1);
			} finally {
				fresh.release();
				await second.catch(() => undefined);
			}
		} finally {
			old.release();
			await first;
		}
	});

	it("gives a session's held model list back complete with the same providers", async () => {
		s = await providersServer();
		const ann = await s.person("Ann");
		const session = await s.workspace("s1");
		const thing = await s.make(ann, session, Anthropic);
		await s.host.root(
			async (ctx) => {
				const list = await ctx.get(SessionModels, { workspace: session, agents: "own" });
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
			const ended = await until(sign.attempt, (value) => value?.status === "ended", within("interrupted", context));
			assert.deepEqual(ended?.status === "ended" ? ended.failure.said : undefined, {
				kind: "known",
				key: "stopped",
			});
		});
		// Auth interrupted the attempt using the replaced flow: the page signs in again.
		assert.ok(await s.signIn(ann, flowOf(Anthropic), "api_key"));
	});

	it("withdraws a replaced flow's unadopted result, keeping a server hold and its source", async () => {
		s = await providersServer();
		const ann = await s.person("Ann");
		const flow = flowOf(Anthropic);
		const done = await s.signIn(ann, flow, "api_key");
		await s.signInAs(ann, async (sign, ctx) => {
			const local = await ctx.get(CredentialSignIns, { person: ann.person });
			const source = { kind: "env", variable: "ANTHROPIC_API_KEY" } as const;
			const held = await local.hold({ flow, credential: "imported-key", source }, ctx);
			await s!.w.reload(PLUGIN, context);
			const ended = await until(
				sign.attempt,
				(value) => value?.attempt === done && value.status === "ended",
				within("the withdrawn result", ctx),
			);
			assert.deepEqual(ended?.status === "ended" ? ended.failure.said : undefined, {
				kind: "known",
				key: "stopped",
			});
			await refused(local.adopt({ attempt: done }, ctx), "invalid", "noAttempt");
			assert.deepEqual(await local.adopt({ attempt: held }, ctx), {
				flow,
				thing: null,
				credential: "imported-key",
				source,
			});
			assert.equal(sign.attempt.value?.attempt, done, "adopting the import does not touch the shown attempt");
		});
	});

	it("starts the current implementation after waiting out a replaced attempt, skipping an aborted queued start", async () => {
		const gate = Promise.withResolvers<void>();
		const running = Promise.withResolvers<void>();
		const replacing = Promise.withResolvers<void>();
		const slow = own.flow("test.slow");
		const target = own.flow("test.target");
		const method = { method: "login", label: { namespace: "test", key: "login", params: [] } };
		const slowFacet = defineFacet((_host, self) =>
			self.contribute(CredentialFlows, [
				{
					flow: slow,
					methods: [method],
					run: async ({ signal }) => {
						signal.addEventListener("abort", () => replacing.resolve(), { once: true });
						running.resolve();
						await gate.promise;
						return "retired";
					},
				},
			]),
		);
		const targetFacet = (credential: string) =>
			defineFacet((_host, self) =>
				self.contribute(CredentialFlows, [{ flow: target, methods: [method], run: async () => credential }]),
			);
		s = await providersServer(
			[],
			[
				{ name: "test-slow", facet: slowFacet },
				{ name: "test-target", facet: targetFacet("old") },
			],
		);
		const ann = await s.person("Ann");
		try {
			await s.signInAs(ann, async (sign, ctx) => {
				const local = await ctx.get(CredentialSignIns, { person: ann.person });
				await local.start({ flow: slow, method: method.method }, ctx);
				await running.promise;
				const args = { flow: target, method: method.method };
				const next = local.start(args, ctx);
				await replacing.promise;
				const cancel = new AbortController();
				const refusedStart = assert.rejects(local.start(args, withAbortSignal(cancel.signal, ctx)));
				await setImmediate(); // The second start enters the call while the first still waits on the gate.
				cancel.abort();
				await s!.w.reload("test-target", context, targetFacet("new"));
				gate.resolve();
				const attempt = await next;
				await refusedStart;
				await until(
					sign.attempt,
					(value) => value?.attempt === attempt && value.status === "done",
					within("the surviving start's result", ctx),
				);
				assert.deepEqual(await local.adopt({ attempt }, ctx), { flow: target, thing: null, credential: "new" });
			});
		} finally {
			gate.resolve();
		}
	});
});
