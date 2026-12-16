// The model providers' store with an app-made configuration (`model-provider-store.ts`, `provider-request.ts`): each
// setter answers the configuration committed under a new revision, checked whole; a change of the route clears a
// stored credential (its secret gone, a sign-in needed) and another change keeps it; a sign-in again needs the default
// route, a sign-in at a revision is for the route then (`signedFor`); edits bound to a revision refuse a stale one; a
// "$NAME" or "!command" value is refused where it is set (a header, a model's header). A request: the configured
// headers (the provider's, a model's over them) and `Authorization` when `authHeader`; a stale revision refused. (A key
// or header value stored before such values were unsupported: `model-provider-store.test.ts`, "an old store".)

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Credential,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type Provider,
	type Reference,
} from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import type { ProviderId } from "../contract.ts";
import { serveBuiltInKind } from "../model-provider.ts";
import { ModelProviderStore } from "../own.server.ts";
import { own } from "./own-ids.ts";
import {
	holdProviderSignIn,
	type ProvidersServer,
	providersServer,
	storedProvider,
	testProviderKind,
} from "./server-world.ts";

/** A provider signing in with an API key, resolved as the key alone. */
function keyProvider(id: string): Provider {
	const faux = fauxProvider({ provider: id, models: [{ id: "small" }] });
	return {
		...faux.provider,
		auth: {
			apiKey: {
				name: "Test API key",
				login: async () => ({ type: "api_key", key: "typed" }),
				resolve: async ({ credential }) =>
					credential?.type === "api_key" ? { auth: { apiKey: credential.key } } : undefined,
			},
		},
	};
}

const KINDS = {
	key: { Kind: testProviderKind("test-key"), provider: keyProvider("test-key") },
} as const;

type KindKey = keyof typeof KINDS;

let s: ProvidersServer;
let store: Reference<typeof ModelProviderStore>;
let folder: string;

beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "p4-store-configuration-"));
	s = await providersServer(
		Object.values(KINDS).map(({ Kind, provider }) => ({ flow: flowOf(Kind), provider })),
		[
			...Object.entries(KINDS).map(([key, { Kind, provider }]) => ({
				name: `${key}-kind`,
				facet: defineFacet((host) =>
					serveBuiltInKind(host, Kind, {
						providerType: own.providerType(provider.id),
						name: provider.name,
						load: async () => provider,
					}),
				),
			})),
		],
	);
	store = await s.host.get(ModelProviderStore, {}, context);
});

afterEach(async () => {
	await s.close();
	await rm(folder, { recursive: true, force: true });
});

/** A sign-in of `credential` held for model provider `provider` of kind `kind`. */
function signInOf(provider: ProviderId, credential: Credential, kind: KindKey = "key") {
	const { Kind, provider: pi } = KINDS[kind];
	return holdProviderSignIn(
		s.host,
		{ provider, providerType: own.providerType(pi.id), flow: flowOf(Kind), credential },
		context,
	);
}

/** A model provider of kind `kind` signed in with `credential`. */
async function login(credential: Credential = { type: "api_key", key: "sk-a" }, kind: KindKey = "key") {
	const provider = await s.thing();
	await store.create(await signInOf(provider, credential, kind), context);
	return provider;
}

/** Model provider `provider`'s row as its holders read it. */
const rowOf = async (provider: ProviderId) => (await store.rows.one.page({ provider }, 1, context)).items[0];

/** Model provider `provider`'s configuration's revision now (`""`: none). */
const revisionOf = async (provider: ProviderId) =>
	(await store.configs.one.page({ provider }, 1, context)).items[0]?.revision ?? own.revision("");

/** The API key a request of `provider` gets now. */
const keyOf = async (provider: ProviderId) => (await store.authorize({ provider }, context)).auth.apiKey;

/** Whether `error` is the providers plugin's refusal `code`. */
const coded = (code: string) => (error: { readonly code?: unknown }) => error.code === `pi.providers.${code}`;

describe("a configuration write", () => {
	it("answers the configuration committed under a new revision; a route change clears the stored credential", async () => {
		const provider = await login();
		const first = await store.setOverride(
			{ provider, owner: false, model: own.model("small"), patch: { contextWindow: 1000 } },
			context,
		);
		assert.notEqual(first.revision, "");
		assert.deepEqual(first.overrides, { small: { contextWindow: 1000 } });
		assert.equal(await keyOf(provider), "sk-a", "no route change: the key stays");
		const token = storedProvider(s.w, provider)?.token;
		const second = await store.setConnection(
			{ provider, owner: false, patch: { baseUrl: "https://proxy.example/v1" } },
			context,
		);
		assert.notEqual(second.revision, first.revision);
		assert.deepEqual(second.connection, { baseUrl: "https://proxy.example/v1" });
		const row = await rowOf(provider);
		assert.equal(row?.keyFrom, "none");
		assert.equal(row?.status, "signInAgain");
		assert.equal(row?.method, "api_key");
		assert.equal(storedProvider(s.w, provider)?.token, "");
		assert.equal(
			s.w.rows("secrets").some((one) => one.thing === provider && one.token === token),
			false,
			"its secret is gone",
		);
		await assert.rejects(keyOf(provider), coded("sign-in-again"));
	});

	it("is checked whole: a key, headers or a mismatched model id refused, a variable or a command in a header too", async () => {
		const provider = await login();
		const revision = await revisionOf(provider);
		await assert.rejects(
			store.replaceConfig({ provider, owner: true, config: { apiKey: "sk-x" }, revision }, context),
			(error: { readonly code?: unknown }) => error.code === "invalid",
		);
		await assert.rejects(
			store.setModel({ provider, owner: true, model: own.model("mine"), definition: { id: "other" } }, context),
			(error: { readonly code?: unknown }) => error.code === "invalid",
		);
		for (const value of ["$TOKEN", "Bearer $TOKEN", "!pass show token"]) {
			await assert.rejects(
				store.setHeader({ provider, owner: true, name: "X-Token", value }, context),
				coded("value-unsupported"),
				value,
			);
		}
		await assert.rejects(
			store.setOverride(
				{ provider, owner: true, model: own.model("small"), patch: { headers: { "X-Token": "$TOKEN" } } },
				context,
			),
			(error: { readonly code?: unknown }) => error.code === "invalid",
			"a model's header too",
		);
		const escaped = await store.setHeader({ provider, owner: true, name: "X-Cost", value: "cost $5" }, context);
		assert.deepEqual(escaped.headers, [{ name: "X-Cost", kind: "plain", value: "cost $5" }], "a lone $ is literal");
		await store.setHeader({ provider, owner: true, name: "X-Cost", value: null }, context);
		const plain = await store.setHeader({ provider, owner: false, name: "X-Plain", value: "p" }, context);
		assert.deepEqual(plain.headers, [{ name: "X-Plain", kind: "plain", value: "p" }]);
		const replaced = await store.setHeader({ provider, owner: false, name: "x-plain", value: "q" }, context);
		assert.deepEqual(replaced.headers, [{ name: "x-plain", kind: "plain", value: "q" }], "names in any case");
	});

	it("bound to a revision refuses a stale one: two edits from one revision, the second refused", async () => {
		const provider = await login();
		const revision = await revisionOf(provider);
		await store.replaceConfig({ provider, owner: false, config: { modelOverrides: {} }, revision }, context);
		await assert.rejects(
			store.replaceConfig({ provider, owner: false, config: {}, revision }, context),
			coded("changed-meanwhile"),
		);
	});
});

describe("a sign-in", () => {
	it("again needs the default route; one at the configuration's revision is for its route", async () => {
		const provider = await login();
		await store.setConnection({ provider, owner: false, patch: { baseUrl: "https://proxy.example/v1" } }, context);
		await assert.rejects(
			store.replace(await signInOf(provider, { type: "api_key", key: "sk-b" }), context),
			coded("changed-meanwhile"),
		);
		await assert.rejects(
			store.signInAt(
				{ signIn: await signInOf(provider, { type: "api_key", key: "sk-b" }), revision: own.revision("old") },
				context,
			),
			coded("changed-meanwhile"),
		);
		await store.signInAt(
			{ signIn: await signInOf(provider, { type: "api_key", key: "sk-b" }), revision: await revisionOf(provider) },
			context,
		);
		const row = await rowOf(provider);
		assert.deepEqual(row?.signedFor, { baseUrl: "https://proxy.example/v1", models: [] });
		assert.equal(row?.keyFrom, "secret");
		assert.equal(await keyOf(provider), "sk-b");
	});
});

describe("a request", () => {
	it("carries the provider's headers, a model's over them, and Authorization when authHeader is set", async () => {
		const provider = await login();
		await store.setHeader({ provider, owner: false, name: "X-Plain", value: "p" }, context);
		await store.setOverride(
			{ provider, owner: false, model: own.model("small"), patch: { headers: { "X-Plain": "m", "X-Model": "o" } } },
			context,
		);
		const config = await store.setConnection({ provider, owner: false, patch: { authHeader: true } }, context);
		assert.equal(await keyOf(provider), "sk-a", "authHeader is no route: the key stays");
		assert.deepEqual((await store.authorize({ provider }, context)).auth.headers, {
			"X-Plain": "p",
			Authorization: "Bearer sk-a",
		});
		const bound = await store.request({ provider, model: own.model("small"), revision: config.revision }, context);
		assert.deepEqual(bound.auth.headers, { "X-Plain": "m", "X-Model": "o", Authorization: "Bearer sk-a" });
	});

	it("bound to a revision is refused stale once the configuration moved", async () => {
		const provider = await login();
		const config = await store.setHeader({ provider, owner: false, name: "X-Plain", value: "p" }, context);
		await store.setHeader({ provider, owner: false, name: "X-Plain", value: "q" }, context);
		await assert.rejects(
			store.request({ provider, model: own.model("small"), revision: config.revision }, context),
			coded("stale"),
		);
	});
});
