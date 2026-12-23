// The model providers' store with an app-made configuration (`model-provider-store.ts`, `provider-request.ts`): each
// setter answers the configuration committed under a new revision, checked whole; a change of the route clears a
// stored credential (its secret gone, a sign-in needed) and another change keeps it; a sign-in again needs the default
// route, a sign-in at a revision is for the route then (`signedFor`); edits bound to a revision refuse a stale one; a
// provider whose key or a header is an owner's value takes owners' changes only; an owner's header value keeps the
// selected key. A request: an owner's "$NAME" key read now from the login shell, a "!command" run once per request,
// a missing, empty or stopped variable refused and kept as the provider's problem (never cooling the login) until a
// request with the same inputs works or the inputs change; a variable not read yet waited for, a withdrawn one ending
// the wait; the configured headers (the provider's, a model's over them) and `Authorization` when `authHeader`; a
// stale revision refused; a key switched during the resolution resolved once more; an OAuth-only provider's key value
// as plain key auth; a provider needing more than a key refused. A key value's row survives a restart with no secret.
// A kept provider's row has no key; its entry applied drops a credential signed in for another route, fenced by the
// file's generation.
// A reload of the plugin while a key's command runs ends that request and stops the command; the variables are followed
// again after it.

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Credential,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type Provider,
	type Reference,
	until,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { fauxProvider, mergeHeaders } from "@earendil-works/pi-roam/v1/worker";
import { eventually } from "../../../test/until.ts";
import type { ConfigRevision, ProviderId } from "../contract.ts";
import { serveBuiltInKind } from "../model-provider.ts";
import { type BoundDefinition, ModelProviderAccount, ModelProviderStore, ProviderVariables } from "../own.server.ts";
import { REQUEST_BUDGET_MS } from "../own.ts";
import { VARIABLES_FOLLOWER } from "../provider-variables.ts";
import { own } from "./own-ids.ts";
import {
	holdProviderSignIn,
	type ProvidersServer,
	providersServer,
	storedProvider,
	testProviderKind,
} from "./server-world.ts";
import { type ShellStandIn, shellStandIn } from "./shell-stand-in.ts";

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

/** A provider signing in with OAuth only. */
function oauthOnlyProvider(): Provider {
	const faux = fauxProvider({ provider: "test-oauth-only", models: [{ id: "small" }] });
	return {
		...faux.provider,
		auth: {
			oauth: {
				name: "Test OAuth",
				login: async () => ({ type: "oauth", access: "a", refresh: "r", expires: Date.now() + 3_600_000 }),
				refresh: async (credential) => credential,
				toAuth: async (credential) => ({ apiKey: credential.access }),
			},
		},
	};
}

/** A provider whose key needs an account id beside it (as Cloudflare's), which only its sign-in stores. */
function accountProvider(): Provider {
	const faux = fauxProvider({ provider: "test-account", models: [{ id: "small" }] });
	return {
		...faux.provider,
		auth: {
			apiKey: {
				name: "Test API key",
				login: async () => ({ type: "api_key", key: "typed", env: { ACCOUNT: "acct" } }),
				resolve: async ({ credential }) =>
					credential?.type === "api_key" && credential.env?.ACCOUNT !== undefined
						? { auth: { apiKey: credential.key }, env: { ACCOUNT: credential.env.ACCOUNT } }
						: undefined,
			},
		},
	};
}

const KINDS = {
	key: { Kind: testProviderKind("test-key"), provider: keyProvider("test-key") },
	oauth: { Kind: testProviderKind("test-oauth-only"), provider: oauthOnlyProvider() },
	account: { Kind: testProviderKind("test-account"), provider: accountProvider() },
} as const;

type KindKey = keyof typeof KINDS;

let s: ProvidersServer;
let store: Reference<typeof ModelProviderStore>;
let shell: ShellStandIn;
let folder: string;

beforeEach(async () => {
	shell = shellStandIn();
	folder = await mkdtemp(join(tmpdir(), "pi-roam-store-configuration-"));
	s = await providersServer(
		Object.values(KINDS).map(({ Kind, provider }) => ({ flow: flowOf(Kind), provider })),
		[
			shell.plugin,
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

/** The auth a request of `provider` from its configuration now gets (its own catalog's fetch's). */
const authOf = async (provider: ProviderId) => (await store.catalogAuth({ provider }, context)).auth;

/** The API key a request of `provider` gets now. */
const keyOf = async (provider: ProviderId) => (await authOf(provider)).auth.apiKey;

/** Model `small` of `provider` as its account binds it, once `ready` holds it. */
async function boundNow(provider: ProviderId, ready: (bound: BoundDefinition) => boolean): Promise<BoundDefinition> {
	const account = await s.host.get(
		ModelProviderAccount,
		{ provider, providerType: own.providerType("test-key") },
		context,
	);
	const found = await eventually(
		() => account.bound({ model: own.model("small") }, context),
		(bound) => bound !== null && ready(bound),
	);
	return found!;
}

/** A request of `provider`'s model `small` at configuration revision `revision`, as the kind makes it. */
async function requestAt(provider: ProviderId, revision: ConfigRevision) {
	const bound = await boundNow(provider, (now) => now.setup === revision);
	return store.request({ provider, model: own.model("small"), modelRevision: bound.revision }, context);
}

/** Whether `error` is the providers plugin's refusal `code`. */
const coded = (code: string) => (error: { readonly code?: unknown }) => error.code === `pi.providers.${code}`;

/** Sets owner's key value `keyValue` on `provider` at its revision now. */
const setKeyValue = async (provider: ProviderId, keyValue: string) =>
	store.setKeyValue({ provider, keyValue, revision: await revisionOf(provider) }, context);

/** Sets owner's header value `value` (`null`: removes it) of header `name` on `provider` at its revision now. */
const setHeaderValue = async (provider: ProviderId, name: string, value: string | null) =>
	store.setHeaderValue({ provider, name, value, revision: await revisionOf(provider) }, context);

/** Waits until the providers plugin follows `name`. */
const followed = (name: string) =>
	eventually(
		async () => shell.followed.get(VARIABLES_FOLLOWER) ?? [],
		(names) => names.includes(name),
	);

/** The problem kept for `provider` now. */
const problemOf = async (provider: ProviderId) => {
	const now = await until(store.problems, () => true, context);
	return Object.hasOwn(now, provider) ? now[provider] : undefined;
};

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
			s.w.rows("records").some((one) => one.thing === provider && one.token === token),
			false,
			"its secret is gone",
		);
		await assert.rejects(keyOf(provider), coded("sign-in-again"));
	});

	it("is checked whole: a key, headers or a mismatched model id refused, a header value that reads a variable too", async () => {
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
		await assert.rejects(
			store.setHeader({ provider, owner: true, name: "X-Token", value: "$TOKEN" }, context),
			coded("owners-only"),
		);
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
		await store.setKeyValue({ provider, keyValue: "$A_KEY", revision: await revisionOf(provider) }, context);
		await assert.rejects(
			store.setKeyValue({ provider, keyValue: "$B_KEY", revision }, context),
			coded("changed-meanwhile"),
		);
		await assert.rejects(setKeyValue(provider, "sk-literal"), coded("key-value-literal"));
	});

	it("of a provider whose key or a header is an owner's value takes owners' changes only", async () => {
		const provider = await login();
		const patch = { contextWindow: 5 };
		await store.setOverride({ provider, owner: false, model: own.model("small"), patch }, context);
		await setHeaderValue(provider, "X-Token", "$TOKEN");
		await assert.rejects(
			store.setOverride({ provider, owner: false, model: own.model("small"), patch }, context),
			coded("owners-only"),
		);
		await store.setOverride({ provider, owner: true, model: own.model("small"), patch }, context);
	});
});

describe("a kept provider", () => {
	it("is made with a row of no key, and a make tried again finds it", async () => {
		const provider = await s.thing();
		const providerType = own.providerType("test-key");
		await store.createKept({ provider, providerType }, context);
		await store.createKept({ provider, providerType }, context);
		const row = await rowOf(provider);
		assert.equal(row?.keyFrom, "none");
		assert.equal(row?.status, "signInAgain");
		assert.equal(row?.signedFor, undefined);
	});

	it("drops a stored credential signed in for another route than its entry's, fenced by the file's generation", async () => {
		const provider = await login();
		const token = storedProvider(s.w, provider)?.token;
		const proxy = { baseUrl: "https://proxy.example/v1", models: [] };
		// The stand-in reader's one generation is 1: a later one is not the current state.
		await assert.rejects(
			store.settleKept({ provider, generation: 2, route: proxy }, context),
			(error: { readonly message?: string }) => error.message?.includes("changed since") === true,
		);
		assert.equal((await rowOf(provider))?.keyFrom, "secret", "a stale generation writes nothing");
		await store.settleKept({ provider, generation: 1, route: { models: [] } }, context);
		assert.equal((await rowOf(provider))?.keyFrom, "secret", "the route it was signed in for: kept");
		assert.equal(await keyOf(provider), "sk-a");
		await store.settleKept({ provider, generation: 1, route: proxy }, context);
		const row = await rowOf(provider);
		assert.equal(row?.keyFrom, "none");
		assert.equal(row?.method, "api_key");
		assert.equal(storedProvider(s.w, provider)?.token, "");
		assert.equal(
			s.w.rows("records").some((one) => one.thing === provider && one.token === token),
			false,
			"its secret is gone",
		);
	});
});

describe("a sign-in", () => {
	it("again needs the default route; one at the configuration's revision is for its route", async () => {
		const provider = await login();
		await store.setConnection({ provider, owner: false, patch: { baseUrl: "https://proxy.example/v1" } }, context);
		// Its own refusal: no race, the route is a configured one.
		await assert.rejects(
			store.replace(await signInOf(provider, { type: "api_key", key: "sk-b" }), context),
			coded("sign-in-at"),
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

	it("keeps its key, token and route when an owner's header value is set, replaced or removed", async () => {
		const provider = await login();
		await store.setConnection({ provider, owner: false, patch: { baseUrl: "https://proxy.example/v1" } }, context);
		await store.signInAt(
			{ signIn: await signInOf(provider, { type: "api_key", key: "sk-b" }), revision: await revisionOf(provider) },
			context,
		);
		const token = storedProvider(s.w, provider)?.token;
		assert.ok(token, "the sign-in stored a token");
		shell.held.set("TOKEN", "t1");
		for (const value of ["$TOKEN", "$TOKEN-2", null]) {
			await setHeaderValue(provider, "X-Token", value);
			assert.equal(storedProvider(s.w, provider)?.token, token);
			assert.deepEqual((await rowOf(provider))?.signedFor, { baseUrl: "https://proxy.example/v1", models: [] });
		}
		assert.equal(await keyOf(provider), "sk-b");
	});
});

describe("a request", () => {
	it("reads an owner's $NAME key from the login shell now, through the provider's own resolve", async () => {
		const provider = await login();
		shell.held.set("OWNER_KEY", "sk-owner");
		await setKeyValue(provider, "$OWNER_KEY");
		const row = await rowOf(provider);
		assert.deepEqual([row?.keyFrom, row?.keyVariables, row?.keyCommand], ["config-value", ["OWNER_KEY"], false]);
		assert.equal(storedProvider(s.w, provider)?.token, "", "the stored credential is gone");
		await followed("OWNER_KEY");
		assert.equal(await keyOf(provider), "sk-owner");
		await shell.set("OWNER_KEY", "sk-owner-2");
		assert.equal(await keyOf(provider), "sk-owner-2");
	});

	it("runs an owner's !command once per request", async () => {
		const provider = await login();
		const counter = join(folder, "runs");
		await setKeyValue(provider, `!echo x >> '${counter}'; echo sk-command`);
		assert.equal((await rowOf(provider))?.keyCommand, true);
		assert.equal(await keyOf(provider), "sk-command");
		assert.equal(await keyOf(provider), "sk-command");
		assert.equal((await readFile(counter, "utf8")).split("\n").filter(Boolean).length, 2);
	});

	it("refuses a missing or empty variable, kept as its problem without cooling, until a request works", async () => {
		const provider = await login();
		await setKeyValue(provider, "$NOPE");
		await followed("NOPE");
		await assert.rejects(keyOf(provider), coded("key-missing"));
		assert.deepEqual(await problemOf(provider), {
			problem: { in: "key", kind: "missing", variables: ["NOPE"] },
			revision: await revisionOf(provider),
		});
		assert.equal(storedProvider(s.w, provider)?.failedAt, 0, "a problem never cools the login");
		await shell.set("NOPE", "");
		await assert.rejects(keyOf(provider), coded("key-missing"));
		await shell.set("NOPE", "sk-now");
		assert.equal(await keyOf(provider), "sk-now");
		assert.equal(await problemOf(provider), undefined);
	});

	it("refuses a header's missing variable; a change of the header drops its problem", async () => {
		const provider = await login();
		await setHeaderValue(provider, "X-Token", "$HDR");
		await followed("HDR");
		await assert.rejects(keyOf(provider), coded("key-missing"));
		assert.deepEqual((await problemOf(provider))?.problem, {
			in: "header",
			header: "X-Token",
			kind: "missing",
			variables: ["HDR"],
		});
		await setHeaderValue(provider, "X-Token", "$HDR2");
		assert.equal(await problemOf(provider), undefined);
		await followed("HDR2");
		await shell.set("HDR2", "h");
		assert.deepEqual((await authOf(provider)).auth.headers, { "X-Token": "h" });
	});

	it("refuses while the login shell's variables can't be read", async () => {
		const provider = await login();
		shell.held.set("OWNER_KEY", "sk-owner");
		await setKeyValue(provider, "$OWNER_KEY");
		await followed("OWNER_KEY");
		await shell.stop();
		await assert.rejects(keyOf(provider), coded("key-stopped"));
		assert.equal((await problemOf(provider))?.problem.kind, "stopped");
	});

	it("waits for a variable not read yet; a withdrawn one ends the wait as missing", async () => {
		const provider = await login();
		shell.held.set("LATE", "sk-late");
		shell.pause();
		await setKeyValue(provider, "$LATE");
		let settled = false;
		const key = keyOf(provider).finally(() => {
			settled = true;
		});
		await followed("LATE");
		assert.equal(settled, false, "it waits while the variable is not read");
		await shell.resume();
		assert.equal(await key, "sk-late");
		const variables = await s.host.get(ProviderVariables, {}, context);
		const other = await login();
		shell.pause();
		await setKeyValue(other, "$GONE");
		await followed("GONE");
		const read = variables.read({ names: ["GONE"] }, context);
		await store.remove({ provider: other }, context);
		assert.deepEqual(await read, { values: {}, missing: ["GONE"], stopped: [] });
		const { context: cancelled, cancel } = withCancel(context);
		const never = variables.read({ names: ["NEVER_NAMED"] }, cancelled);
		cancel(new Error("budget"));
		await assert.rejects(never);
		await shell.resume();
	});

	it("carries the provider's headers, a model's over them, and Authorization when authHeader is set", async () => {
		const provider = await login();
		await store.setHeader({ provider, owner: false, name: "X-Plain", value: "p" }, context);
		await store.setOverride(
			{ provider, owner: false, model: own.model("small"), patch: { headers: { "X-Plain": "m", "X-Model": "o" } } },
			context,
		);
		const config = await store.setConnection({ provider, owner: false, patch: { authHeader: true } }, context);
		assert.equal(await keyOf(provider), "sk-a", "authHeader is no route: the key stays");
		assert.deepEqual((await authOf(provider)).auth.headers, {
			"X-Plain": "p",
			Authorization: "Bearer sk-a",
		});
		const bound = await requestAt(provider, config.revision);
		assert.deepEqual(bound.auth.headers, { "X-Plain": "m", "X-Model": "o", Authorization: "Bearer sk-a" });
	});

	it("bound to a model's revision is refused stale once that model's definition moved, not for another change", async () => {
		const provider = await login();
		const before = await boundNow(provider, () => true);
		const header = await store.setHeader({ provider, owner: false, name: "X-Plain", value: "q" }, context);
		await boundNow(provider, (now) => now.setup === header.revision);
		const args = { provider, model: own.model("small"), modelRevision: before.revision };
		assert.deepEqual(
			(await store.request(args, context)).auth.headers,
			{ "X-Plain": "q" },
			"a header: the same model",
		);
		const moved = await store.setOverride(
			{ provider, owner: false, model: own.model("small"), patch: { contextWindow: 1234 } },
			context,
		);
		await boundNow(provider, (now) => now.setup === moved.revision);
		await assert.rejects(store.request(args, context), coded("stale"));
	});

	it("resolves once more when its key switched during the resolution", async () => {
		const provider = await login();
		const started = join(folder, "started");
		await setKeyValue(provider, `!touch '${started}'; sleep 0.5; echo sk-slow`);
		const revision = await revisionOf(provider);
		const key = requestAt(provider, revision);
		await eventually(
			() =>
				readFile(started).then(
					() => true,
					() => false,
				),
			(found) => found,
		);
		await store.signInAt(
			{ signIn: await signInOf(provider, { type: "api_key", key: "sk-signed" }), revision },
			context,
		);
		assert.equal((await key).auth.apiKey, "sk-signed");
	});

	it("gives an OAuth-only provider's key value as plain key auth, and refuses a provider needing more than a key", async () => {
		const oauth = await login({ type: "oauth", access: "a", refresh: "r", expires: Date.now() + 3_600_000 }, "oauth");
		await setKeyValue(oauth, "!echo sk-oauth-key");
		assert.deepEqual(await authOf(oauth), {
			auth: { apiKey: "sk-oauth-key" },
			source: "configured key",
		});
		const account = await login({ type: "api_key", key: "typed", env: { ACCOUNT: "acct" } }, "account");
		assert.equal(await keyOf(account), "typed");
		await setKeyValue(account, "!echo sk-account");
		await assert.rejects(keyOf(account), coded("key-not-enough"));
	});
});

describe("a key value's row", () => {
	it("survives a restart without a secret of its own", async () => {
		const provider = await login();
		await setKeyValue(provider, "!echo sk-command");
		s = await s.restart();
		store = await s.host.get(ModelProviderStore, {}, context);
		assert.equal((await rowOf(provider))?.keyFrom, "config-value");
		assert.equal(
			s.w.rows("records").some((one) => one.thing === provider),
			false,
		);
		assert.equal(await keyOf(provider), "sk-command");
	});
});

describe("a request that names no model", () => {
	// A reviewer's reproduction: a configuration landing while its key resolved still handed out the new key.
	it("is refused needs-model when a configuration lands while its key resolves", async (t) => {
		const maker = await s.person("Ana");
		const session = await s.workspace("S");
		const provider = await s.make(maker, session, KINDS.key.Kind);
		const start = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const method = KINDS.key.provider.auth.apiKey!;
		const original = method.resolve!;
		t.mock.method(method, "resolve", async (args: Parameters<typeof original>[0]) => {
			start.resolve();
			await finish.promise;
			return original(args);
		});
		await s.host.root(
			async (ctx) => {
				const ref = await ctx.get(KINDS.key.Kind.contract, { workspace: session, thing: provider });
				const pending = ref.authorize!({}, ctx);
				try {
					await start.promise;
					await setKeyValue(provider, "!echo test-new");
				} finally {
					finish.resolve();
				}
				await assert.rejects(pending, coded("needs-model"));
				await assert.rejects(
					ref.authorize!({ model: own.model("small") }, ctx),
					(error: { readonly code?: unknown }) => error.code === "invalid",
				);
			},
			context,
			{ principal: { kind: "worker", session } },
		);
	});
});

describe("a carried login's place", () => {
	// A reviewer's reproduction: an owner's key value has no secret token, and read as an unusable login.
	it("is never a provider whose key is an owner's value", async () => {
		const provider = await login();
		await setKeyValue(provider, "!echo test-owner");
		const credential = { type: "api_key", key: "test-carried" };
		const place = await store.placeOf(
			{ providerType: own.providerType("test-key"), credential, among: [provider] },
			context,
		);
		assert.equal(place.kind, "none");
	});
});

describe("a request's budget", () => {
	// A reviewer's reproduction: a stored credential's resolution waited past the budget and kept the provider's turn.
	it("ends the wait for a stored credential's auth at its end, freeing the turn", async (t) => {
		const provider = await login();
		const start = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const method = KINDS.key.provider.auth.apiKey!;
		const original = method.resolve!;
		t.mock.method(method, "resolve", async (args: Parameters<typeof original>[0]) => {
			start.resolve();
			await finish.promise;
			return original(args);
		});
		const real = AbortSignal.timeout.bind(AbortSignal);
		const end = new AbortController();
		t.mock.method(AbortSignal, "timeout", (ms: number) => (ms === REQUEST_BUDGET_MS ? end.signal : real(ms)));
		let settled = false;
		const pending = keyOf(provider).catch(() => {
			settled = true;
		});
		try {
			await start.promise;
			end.abort();
			await eventually(
				async () => settled,
				(done) => done,
			);
			// The turn is free: the next request resolves while the first one's resolver is still paused.
			t.mock.restoreAll();
			assert.equal(await keyOf(provider), "sk-a");
		} finally {
			finish.resolve();
			await pending;
		}
	});
});

describe("a request's configured headers", () => {
	// A reviewer's reproduction: a lower-case name of an earlier layer kept its place over the Bearer header.
	it("are merged case-insensitively at each layer: the Bearer header wins over any case of Authorization", async () => {
		const provider = await login();
		await store.setHeader({ provider, owner: true, name: "Authorization", value: "provider" }, context);
		await store.setOverride(
			{ provider, owner: true, model: own.model("small"), patch: { headers: { authorization: "model" } } },
			context,
		);
		const config = await store.setConnection({ provider, owner: true, patch: { authHeader: true } }, context);
		const auth = await requestAt(provider, config.revision);
		assert.deepEqual(Object.values(mergeHeaders(undefined, auth.auth.headers) ?? {}), ["Bearer sk-a"]);
		assert.deepEqual(auth.auth.headers, { Authorization: "Bearer sk-a" }, "one Authorization, the Bearer one");
	});

	it("take a model's override's over its definition's, as pi does, names in any case", async () => {
		const provider = await login();
		await store.setHeader({ provider, owner: true, name: "X-Ordinary", value: "p" }, context);
		await store.setOverride(
			{ provider, owner: true, model: own.model("small"), patch: { headers: { "x-ordinary": "o" } } },
			context,
		);
		const config = await store.setModel(
			{
				provider,
				owner: true,
				model: own.model("small"),
				definition: { id: "small", headers: { "X-Ordinary": "d" } },
			},
			context,
		);
		const answer = await requestAt(provider, config.revision);
		assert.deepEqual(answer.auth.headers, { "x-ordinary": "o" });
	});
});

describe("the review's smaller cases", () => {
	// A reviewer's reproduction: the second of two pending names was never seen, so its withdrawal kept the wait.
	it("ends a wait for two pending variables when both are withdrawn", async () => {
		const provider = await login();
		const vars = await s.host.get(ProviderVariables, {}, context);
		shell.pause();
		await setKeyValue(provider, "$ONE$TWO");
		await followed("TWO");
		const { context: cancelable, cancel } = withCancel(context);
		let result: unknown;
		const pending = vars.read({ names: ["ONE", "TWO"] }, cancelable).then(
			(value) => {
				result = value;
			},
			() => {},
		);
		try {
			await store.remove({ provider }, context);
			await eventually(
				async () => shell.followed.get(VARIABLES_FOLLOWER) ?? [],
				(names) => !names.includes("TWO"),
			);
			await eventually(
				async () => result,
				(now) => now !== undefined,
			);
			assert.deepEqual(result, { values: {}, missing: ["ONE", "TWO"], stopped: [] });
		} finally {
			cancel();
			await pending;
		}
	});

	// A reviewer's reproduction: `models: null` was read as no models and cleared the stored list.
	it("refuses a replacement whose pieces aren't pi's entry, before it is converted", async () => {
		const provider = await login();
		await store.setModel({ provider, owner: true, model: own.model("mine"), definition: { id: "mine" } }, context);
		await assert.rejects(
			store.replaceConfig(
				{ provider, owner: true, config: { models: null }, revision: await revisionOf(provider) },
				context,
			),
		);
		assert.deepEqual(
			(await store.configs.one.page({ provider }, 1, context)).items[0]?.models.map(({ id }) => id),
			["mine"],
		);
	});
});

describe("a queued request", () => {
	// A reviewer's case: a model whose definition changed while its request waited was caught only after its key ran.
	it("whose model's definition moved while it waited is refused in its turn, before its key's command runs", async () => {
		const provider = await login();
		const counter = join(folder, "runs");
		const ready = join(folder, "ready");
		await setKeyValue(
			provider,
			`!echo run >> '${counter}'; while ! test -f '${ready}'; do sleep 0.02; done; echo sk-q`,
		);
		const revision = await revisionOf(provider);
		const first = requestAt(provider, revision);
		await eventually(
			() =>
				readFile(counter, "utf8").then(
					(text) => text,
					() => "",
				),
			(text) => text.includes("run"),
		);
		// Queued behind the first: bound to a definition its account no longer has.
		const args = { provider, model: own.model("small"), modelRevision: "a-former-revision" };
		const second = store.request(args, context);
		await writeFile(ready, "");
		assert.equal((await first).auth.apiKey, "sk-q");
		const outcome = await second.then(
			() => "answered",
			(error: { readonly code?: unknown }) => error.code,
		);
		assert.equal((await readFile(counter, "utf8")).split("\n").filter(Boolean).length, 1, "its command never ran");
		assert.equal(outcome, "pi.providers.stale");
	});
});

describe("a configured key's request budget", () => {
	// A reviewer's reproduction: an owner's key value's resolver held the provider's turn past the budget.
	it("frees the turn at its end while the provider's resolver is still busy", async (t) => {
		const provider = await login();
		await setKeyValue(provider, "!echo configured");
		const start = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const method = KINDS.key.provider.auth.apiKey!;
		const original = method.resolve!;
		t.mock.method(method, "resolve", async (args: Parameters<typeof original>[0]) => {
			start.resolve();
			await finish.promise;
			return original(args);
		});
		const real = AbortSignal.timeout.bind(AbortSignal);
		const end = new AbortController();
		t.mock.method(AbortSignal, "timeout", (ms: number) => (ms === REQUEST_BUDGET_MS ? end.signal : real(ms)));
		let settled = "waiting";
		const pending = keyOf(provider).then(
			() => {
				settled = "answered";
			},
			(error: { readonly code?: unknown }) => {
				settled = String(error.code);
			},
		);
		try {
			await start.promise;
			end.abort();
			await eventually(
				async () => settled,
				(now) => now !== "waiting",
			);
			assert.equal(settled, "pi.providers.key-slow");
		} finally {
			finish.resolve();
			await pending;
		}
	});
});

describe("a request whose configuration moves while it resolves", () => {
	// A reviewer's reproduction: two key-only changes ended as `stale`, a model change the worker would wait for.
	it("ends key-switched after a second key change, its model unchanged", async (t) => {
		const maker = await s.person("Probe");
		const session = await s.workspace("S");
		const provider = await s.make(maker, session, KINDS.key.Kind);
		await setKeyValue(provider, "!echo first");
		const first = await boundNow(provider, (now) => now.setup !== "");
		const method = KINDS.key.provider.auth.apiKey!;
		const original = method.resolve!;
		let runs = 0;
		t.mock.method(method, "resolve", async (args: Parameters<typeof original>[0]) => {
			runs++;
			if (runs <= 2) await setKeyValue(provider, runs === 1 ? "!echo second" : "!echo third");
			return original(args);
		});
		await s.host.root(
			async (ctx) => {
				const ref = await ctx.get(KINDS.key.Kind.contract, { workspace: session, thing: provider });
				const code = await ref.authorize!({ model: own.model("small"), revision: first.revision }, ctx).then(
					() => "answered",
					(error: { readonly code?: unknown }) => error.code,
				);
				assert.equal(code, "pi.providers.key-switched");
				assert.equal(runs, 2, "resolved twice: once more after the first change");
			},
			context,
			{ principal: { kind: "worker", session } },
		);
	});

	// A reviewer's reproduction: a header's variable withdrawn while the key's command ran was waited for until the
	// budget's end, holding the turn.
	it("never waits for a variable the newest configuration no longer names", async () => {
		const maker = await s.person("Probe");
		const session = await s.workspace("S");
		const provider = await s.make(maker, session, KINDS.key.Kind);
		const start = join(folder, "start");
		const ready = join(folder, "ready");
		await setKeyValue(
			provider,
			`!echo started > '${start}'; while ! test -f '${ready}'; do sleep 0.02; done; echo test-output`,
		);
		await setHeaderValue(provider, "X-Team", "$FORMER_TEAM");
		await followed("FORMER_TEAM");
		await shell.set("FORMER_TEAM", "test-header");
		const revision = await revisionOf(provider);
		const first = await boundNow(provider, (now) => now.setup === revision);
		await s.host.root(
			async (ctx) => {
				const ref = await ctx.get(KINDS.key.Kind.contract, { workspace: session, thing: provider });
				const pending = ref.authorize!({ model: own.model("small"), revision: first.revision }, ctx).then(
					(auth) => auth.auth.apiKey,
					(error: { readonly code?: unknown }) => error.code,
				);
				try {
					await eventually(
						() => readFile(start, "utf8").catch(() => ""),
						(text) => text.includes("started"),
					);
					await setHeaderValue(provider, "X-Team", null);
					await eventually(
						async () => shell.followed.get(VARIABLES_FOLLOWER) ?? [],
						(names) => !names.includes("FORMER_TEAM"),
					);
				} finally {
					await writeFile(ready, "");
				}
				assert.equal(await pending, "test-output", "resolved again from the newest, no wait for the withdrawn");
			},
			context,
			{ principal: { kind: "worker", session } },
		);
	});
});

describe("a reload of the plugin while a key's command runs", () => {
	it("ends that request and stops its command; afterwards its variables are followed again", async () => {
		const provider = await login();
		const ready = join(folder, "ready");
		const started = join(folder, "started");
		await setKeyValue(
			provider,
			`!echo $$ > '${started}'; while ! test -f '${ready}'; do sleep 0.02; done; echo late`,
		);
		const pending = keyOf(provider).then(
			() => "answered",
			() => "ended",
		);
		await eventually(
			() => readFile(started, "utf8").catch(() => ""),
			(text) => text.trim() !== "",
		);
		const pid = Number(await readFile(started, "utf8"));
		await s.w.reload("pi.providers", context);
		assert.equal(await pending, "ended");
		await eventually(
			async () => {
				try {
					process.kill(pid, 0);
					return true;
				} catch {
					return false;
				}
			},
			(running) => !running,
		);
		store = await s.host.get(ModelProviderStore, {}, context);
		await setKeyValue(provider, "$RELOADED_KEY");
		await followed("RELOADED_KEY");
		await shell.set("RELOADED_KEY", "sk-reloaded");
		assert.equal(await keyOf(provider), "sk-reloaded");
		await writeFile(ready, "");
	});
});
