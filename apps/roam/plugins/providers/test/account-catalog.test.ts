// A login's own model catalog (`account-catalog.ts`): an OpenRouter login shows its key's models (OpenRouter's
// `/models/user` over its provider's catalog, with the key's prices) once fetched; a sign-in again fetches again with
// the new key; a failed fetch keeps the last list, and a Refresh says why; a model it can't use is left out. A Radius
// login shows its gateway's models. The stand-ins (OpenRouter's address, its requests sent there through a mocked
// `fetch`; the Radius gateway, by `PI_ROAM_RADIUS_GATEWAY`) are one loopback server: no case reaches the internet.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock, type TestContext } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	epochNow,
	type PiRoamPrincipal,
	type PluginError,
	type Reference,
	until,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { getBuiltinModelDataGeneratedAt } from "@earendil-works/pi-roam/v1/server";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../../../test/until.ts";
import { OWN_REFRESH_MS } from "../account-catalog.ts";
import { builtInKindOf, type ModelInfo, type ProviderId } from "../contract.ts";
import { ModelProviderAccount, ModelProviderStore, ProviderCatalog } from "../own.server.ts";
import { type CatalogAnswer, type CatalogRequest, type CatalogStandIn, catalogStandIn } from "./catalog-stand-in.ts";
import { own } from "./own-ids.ts";
import {
	accountModels,
	accountModelsOf,
	holdProviderSignIn,
	type ProvidersServer,
	providersServer,
} from "./server-world.ts";

let stand: CatalogStandIn;
let s: ProvidersServer | undefined;

/** OpenRouter's address, from which every case's requests to OpenRouter go to the stand-in. */
const OPENROUTER = "https://openrouter.ai/api/v1";

/** `fetch` as the process has it: the cases send OpenRouter's requests to the stand-in through it. */
const realFetch = globalThis.fetch;

beforeEach(async () => {
	stand = await catalogStandIn();
	mock.method(globalThis, "fetch", (input: string | URL | Request, init?: RequestInit) => {
		const url = input instanceof Request ? input.url : String(input);
		return realFetch(url.startsWith(OPENROUTER) ? stand.origin + url.slice(OPENROUTER.length) : input, init);
	});
});

afterEach(async () => {
	await s?.close();
	s = undefined;
	mock.restoreAll();
	await stand.close();
	delete process.env.PI_ROAM_RADIUS_GATEWAY;
});

/** Starts the server (`options`: its catalogs' origin), and answers the first three of OpenRouter's chat models' ids. */
async function started(options: { readonly modelCatalogOrigin?: string } = {}): Promise<readonly string[]> {
	s = await providersServer([], [accountModels], options);
	const catalog = await s.host.get(ProviderCatalog, { providerType: own.providerType("openrouter") }, context);
	const now = catalog.models.value;
	assert.ok(now.kind === "listed");
	return now.models.slice(0, 3).map(({ info }) => info.model);
}

/** OpenRouter's `/models/user` by key: `k` the first two of `ids` (the first with its own prices), `k2` the third. */
function byKey(ids: readonly string[]) {
	const keys: Readonly<Record<string, readonly unknown[]>> = {
		"Bearer k": [
			{ id: ids[0], context_length: 1000, pricing: { prompt: "0.000003", completion: "0.000004" } },
			{ id: ids[1] },
		],
		"Bearer k2": [{ id: ids[2] }],
	};
	return (request: CatalogRequest) =>
		request.url.pathname === "/models/user"
			? { status: 200, body: { data: keys[String(request.headers.authorization)] ?? [] } }
			: { status: 404 };
}

/**
 * Signs a new OpenRouter login in with key `k`, and again with `k2` while `k`'s list is asked for; `k`'s answer comes
 * after (its list, or a failure: `first`). Only `k2`'s list is ever shown, at once; the old key's failure is none to
 * report; a save with the old key's secret is refused and changes nothing.
 */
async function signedInAgainDuringFetch(t: TestContext, ids: readonly string[], first: "answered" | "failed") {
	const answers = byKey(ids);
	const held = Promise.withResolvers<void>();
	const asked = Promise.withResolvers<void>();
	stand.answer = async (request) => {
		if (request.headers.authorization !== "Bearer k") return answers(request);
		asked.resolve();
		await held.promise;
		return first === "answered" ? answers(request) : { status: 503 };
	};
	const reported = t.mock.method(console, "error");
	const thing = await s!.thing();
	await holdingAccount(thing, "openrouter", async (_account, store, ctx) => {
		await signIn(thing, "openrouter", "k");
		const old = (await store.tokens.one.page({ provider: thing }, 1, ctx)).items[0]!.token;
		await asked.promise;
		await signInAgain(thing, "openrouter", "k2");
		// The account follows the new secret first, so the old key's answer comes after it.
		await new Promise((resolve) => setTimeout(resolve, 50));
		held.resolve();
		const rows = await accountModelsOf(s!, thing, "openrouter", (rows) => rows.length === 1);
		assert.deepEqual(idsOf(rows), [ids[2]], "the second key's list");
		const failures = reported.mock.calls.filter(({ arguments: [line] }) => String(line).includes("not refreshed"));
		assert.deepEqual(failures, [], "the old key's failure is none to report");
		const saved = async () => (await store.catalogs.one.page({ provider: thing }, 1, ctx)).items[0];
		const before = await saved();
		const stale = { models: [], checkedAt: Date.now() };
		const refused = await store.saveCatalog({ provider: thing, token: old, catalog: stale }, ctx);
		assert.equal(refused, false, "refused for the secret it no longer selects");
		assert.deepEqual(await saved(), before, "the saved list unchanged");
	});
}

/** A new login of model provider `provider` at `providerType` with API key `key`. */
async function signIn(provider: ProviderId, providerType: string, key: string) {
	const store = await s!.host.get(ModelProviderStore, {}, context);
	await store.create(await held(provider, providerType, key), context);
}

/** Model provider `provider` at `providerType` signs in again, with API key `key`. */
async function signInAgain(provider: ProviderId, providerType: string, key: string) {
	const store = await s!.host.get(ModelProviderStore, {}, context);
	await store.replace(await held(provider, providerType, key), context);
}

/** A finished sign-in of model provider `provider` at `providerType` with API key `key`. */
function held(provider: ProviderId, providerType: string, key: string) {
	return holdProviderSignIn(
		s!.host,
		{
			provider,
			providerType: own.providerType(providerType),
			flow: flowOf(builtInKindOf(providerType)!),
			credential: { type: "api_key", key },
		},
		context,
	);
}

/** Runs `fn` with model provider `provider`'s account at `providerType` held, and its store. */
function holdingAccount<T>(
	provider: ProviderId,
	providerType: string,
	fn: (
		account: Reference<typeof ModelProviderAccount>,
		store: Reference<typeof ModelProviderStore>,
		ctx: Ctx<PiRoamPrincipal>,
	) => Promise<T>,
): Promise<T> {
	return s!.host.root(async (ctx) => {
		const account = await ctx.get(ModelProviderAccount, { provider, providerType: own.providerType(providerType) });
		return fn(account, await ctx.get(ModelProviderStore, {}), ctx);
	}, context);
}

/** The requests for OpenRouter's key list so far. */
const keyLists = () => stand.requests.filter(({ url }) => url.pathname === "/models/user").length;

/** The models' ids, in their list's order. */
const idsOf = (rows: readonly ModelInfo[]) => rows.map(({ model }) => model);

/** The models' ids, sorted as a list shows them. */
const sorted = (ids: readonly (string | undefined)[]) => ids.toSorted();

describe("an OpenRouter login", () => {
	it("shows its key's models with the key's prices once fetched, and when it fetched them", async () => {
		const ids = await started();
		stand.answer = byKey(ids);
		const thing = await s!.thing();
		await signIn(thing, "openrouter", "k");
		const rows = await accountModelsOf(s!, thing, "openrouter", (rows) => rows.length === 2);
		assert.deepEqual(sorted(idsOf(rows)), sorted(ids.slice(0, 2)));
		const first = rows.find(({ model }) => model === ids[0]);
		assert.deepEqual(first?.cost, { input: 3, output: 4, cacheRead: 0, cacheWrite: 0 }, "the key's prices");
		assert.equal(first?.contextWindow, 1000, "the key's limit");
		assert.equal(stand.requests[0]?.headers.authorization, "Bearer k");
		const account = await s!.host.get(
			ModelProviderAccount,
			{ provider: thing, providerType: own.providerType("openrouter") },
			context,
		);
		assert.equal(account.refreshedAt.value.kind, "refreshed");
	});

	it("fetches again with the new key when it signs in again", async () => {
		const ids = await started();
		stand.answer = byKey(ids);
		const thing = await s!.thing();
		await signIn(thing, "openrouter", "k");
		await accountModelsOf(s!, thing, "openrouter", (rows) => rows.length === 2);
		await signInAgain(thing, "openrouter", "k2");
		const rows = await accountModelsOf(s!, thing, "openrouter", (rows) => rows.length === 1);
		assert.deepEqual(idsOf(rows), [ids[2]]);
	});

	it("never saves a list fetched with the key it had before a sign-in again", async (t) => {
		const ids = await started();
		await signedInAgainDuringFetch(t, ids, "answered");
	});

	it("fetches the new key's list at once when the old key's fetch fails meanwhile, reporting nothing", async (t) => {
		const ids = await started();
		await signedInAgainDuringFetch(t, ids, "failed");
	});

	it("keeps its list when a fetch fails, and a Refresh says why", async () => {
		const ids = await started();
		stand.answer = byKey(ids);
		const thing = await s!.thing();
		await signIn(thing, "openrouter", "k");
		await s!.host.root(async (ctx) => {
			const account = await ctx.get(ModelProviderAccount, {
				provider: thing,
				providerType: own.providerType("openrouter"),
			});
			await until(account.refreshedAt, ({ kind }) => kind === "refreshed", within("the first fetch", ctx));
			stand.answer = () => ({ status: 503, body: "down" });
			await assert.rejects(account.refresh({}, ctx), /503/);
		}, context);
		const rows = await accountModelsOf(s!, thing, "openrouter");
		assert.deepEqual(sorted(idsOf(rows)), sorted(ids.slice(0, 2)), "the last list kept");
	});

	it("leaves out a model it can't use, keeping the rest", async () => {
		const ids = await started();
		stand.answer = (request) =>
			request.url.pathname === "/models/user"
				? { status: 200, body: { data: [{ id: ids[0], context_length: "many" }, { id: ids[1] }] } }
				: { status: 404 };
		const thing = await s!.thing();
		await signIn(thing, "openrouter", "k");
		const rows = await accountModelsOf(s!, thing, "openrouter", (rows) => rows.length < 3);
		assert.deepEqual(idsOf(rows), [ids[1]]);
	});
});

describe("a Radius login", () => {
	it("shows its gateway's models", async () => {
		process.env.PI_ROAM_RADIUS_GATEWAY = stand.origin;
		stand.answer = (request) =>
			request.url.pathname === "/v1/config"
				? { status: 200, body: { baseUrl: `${stand.origin}/v1`, models: [gatewayModel("org-chat")] } }
				: { status: 404 };
		s = await providersServer([], [accountModels]);
		const thing = await s.thing();
		await signIn(thing, "radius", "k");
		const rows = await accountModelsOf(s, thing, "radius", (rows) => rows.length === 1);
		assert.deepEqual(idsOf(rows), ["org-chat"]);
		const config = stand.requests.find(({ url }) => url.pathname === "/v1/config");
		assert.equal(config?.headers.authorization, "Bearer k");
	});
});

describe("when a login's list is fetched again", () => {
	it("fetches at once when OpenRouter's pi.dev catalog is another than the one its list was built from", async () => {
		const ids = await started({ modelCatalogOrigin: stand.origin });
		const fresh = { ...(await definitionOf(ids[0]!)), id: "x/new", name: "x/new" };
		let piDev: CatalogAnswer = { status: 404 };
		stand.answer = (request) =>
			request.url.pathname === "/models/user"
				? { status: 200, body: { data: [{ id: ids[0] }, { id: "x/new" }] } }
				: piDev;
		const thing = await s!.thing();
		await signIn(thing, "openrouter", "k");
		await holdingAccount(thing, "openrouter", async (account, _store, ctx) => {
			await until(account.refreshedAt, ({ kind }) => kind === "refreshed", within("the first list", ctx));
			assert.deepEqual(idsOf(await accountModelsOf(s!, thing, "openrouter")), [ids[0]]);
			piDev = {
				status: 200,
				headers: { "last-modified": "Tue, 01 Dec 2099 12:00:00 GMT", etag: '"one"' },
				body: [fresh],
			};
			await (await ctx.get(ProviderCatalog, { providerType: own.providerType("openrouter") })).refresh({}, ctx);
			const rows = await accountModelsOf(s!, thing, "openrouter", (rows) => rows.length === 2);
			assert.ok(idsOf(rows).includes(own.model("x/new")), "the new model the key may use");
		});
	});
	it("fetches again when OpenRouter's pi.dev catalog changed during a fetch", async () => {
		const ids = await started({ modelCatalogOrigin: stand.origin });
		const fresh = { ...(await definitionOf(ids[0]!)), id: "x/new", name: "x/new" };
		const held = Promise.withResolvers<void>();
		const asked = Promise.withResolvers<void>();
		let piDev: CatalogAnswer = { status: 404 };
		let first = true;
		stand.answer = async (request) => {
			if (request.url.pathname !== "/models/user") return piDev;
			if (first) {
				first = false;
				asked.resolve();
				await held.promise;
			}
			return { status: 200, body: { data: [{ id: ids[0] }, { id: "x/new" }] } };
		};
		const thing = await s!.thing();
		await holdingAccount(thing, "openrouter", async (_account, _store, ctx) => {
			await signIn(thing, "openrouter", "k");
			await asked.promise;
			piDev = {
				status: 200,
				headers: { "last-modified": "Tue, 01 Dec 2099 12:00:00 GMT", etag: '"one"' },
				body: [fresh],
			};
			await (await ctx.get(ProviderCatalog, { providerType: own.providerType("openrouter") })).refresh({}, ctx);
			held.resolve();
			const rows = await accountModelsOf(s!, thing, "openrouter", (rows) => rows.length === 2);
			assert.ok(idsOf(rows).includes(own.model("x/new")), "built from the new catalog");
		});
	});
});

describe("a fetch when its account ends", () => {
	it("stops, a Refresh's too, so the server stops at once, and nothing is reported", async (t) => {
		const ids = await started();
		const answers = byKey(ids);
		const asked = Promise.withResolvers<void>();
		let stall = false;
		stand.answer = (request) => {
			if (!stall) return answers(request);
			asked.resolve();
			return new Promise(() => {});
		};
		const thing = await s!.thing();
		await signIn(thing, "openrouter", "k");
		await accountModelsOf(s!, thing, "openrouter", (rows) => rows.length === 2);
		stall = true;
		const refreshed = s!.host.root(async (ctx) => {
			const account = await ctx.get(ModelProviderAccount, {
				provider: thing,
				providerType: own.providerType("openrouter"),
			});
			return account.refresh({}, ctx);
		}, context);
		refreshed.catch(() => {});
		await asked.promise;
		const reported = t.mock.method(console, "error");
		const closing = performance.now();
		await s!.close();
		s = undefined;
		assert.ok(performance.now() - closing < 5_000, "the server stopped without waiting for the fetch");
		await assert.rejects(refreshed);
		const lines = reported.mock.calls.map(({ arguments: [line] }) => String(line));
		assert.deepEqual(
			lines.filter((line) => line.includes("models were not refreshed")),
			[],
			"no failure reported",
		);
	});
});

describe("a list built from another catalog", () => {
	it("is fetched again at once when OpenRouter's shipped models are another than the ones it was built from", async () => {
		const ids = await started();
		stand.answer = byKey(ids);
		const thing = await s!.thing();
		await signIn(thing, "openrouter", "k");
		await holdingAccount(thing, "openrouter", async (_account, store, ctx) => {
			await accountModelsOf(s!, thing, "openrouter", (rows) => rows.length === 2);
			const saved = async () => (await store.catalogs.one.page({ provider: thing }, 1, ctx)).items[0]!;
			const first = await saved();
			assert.equal(first.catalog.catalogAt, getBuiltinModelDataGeneratedAt(), "built from the shipped models");
			// A list saved before an update of the shipped models.
			const older = { ...first.catalog, catalogAt: 0, checkedAt: Date.now() };
			assert.ok(await store.saveCatalog({ provider: thing, token: first.token, catalog: older }, ctx));
			await eventually(saved, ({ catalog }) => catalog.catalogAt === getBuiltinModelDataGeneratedAt());
			assert.equal(keyLists(), 2, "fetched again");
		});
	});

	it("is built from the new pi.dev catalog when a Refresh's caller leaves during its pi.dev step", async () => {
		const ids = await started({ modelCatalogOrigin: stand.origin });
		const fresh = { ...(await definitionOf(ids[0]!)), id: "x/new", name: "x/new" };
		const asked = Promise.withResolvers<void>();
		const held = Promise.withResolvers<void>();
		let piDev: (request: CatalogRequest) => CatalogAnswer | Promise<CatalogAnswer> = () => ({ status: 404 });
		stand.answer = (request) =>
			request.url.pathname === "/models/user"
				? { status: 200, body: { data: [{ id: ids[0] }, { id: "x/new" }] } }
				: piDev(request);
		const thing = await s!.thing();
		await signIn(thing, "openrouter", "k");
		await holdingAccount(thing, "openrouter", async (account, _store, ctx) => {
			await until(account.refreshedAt, ({ kind }) => kind === "refreshed", within("the first list", ctx));
			piDev = async () => {
				asked.resolve();
				await held.promise;
				return {
					status: 200,
					headers: { "last-modified": "Tue, 01 Dec 2099 12:00:00 GMT", etag: '"one"' },
					body: [fresh],
				};
			};
			const caller = withCancel(ctx);
			const refreshed = account.refresh({}, caller.context);
			refreshed.catch(() => {});
			await asked.promise;
			const before = keyLists();
			caller.cancel();
			await new Promise((resolve) => setTimeout(resolve, 50));
			assert.equal(keyLists(), before, "the key's list waits for pi.dev's catalog");
			held.resolve();
			const rows = await accountModelsOf(s!, thing, "openrouter", (rows) => rows.length === 2);
			assert.ok(idsOf(rows).includes(own.model("x/new")), "built from the new catalog");
		});
	});
});

describe("a list of another secret", () => {
	it("is not shown once the login signed in again, goes as the store opens, and with its login", async () => {
		const ids = await started();
		const answers = byKey(ids);
		// The second key's list can't be fetched: only the first key's is saved.
		stand.answer = (request) => (request.headers.authorization === "Bearer k2" ? { status: 503 } : answers(request));
		const thing = await s!.thing();
		await signIn(thing, "openrouter", "k");
		await accountModelsOf(s!, thing, "openrouter", (rows) => rows.length === 2);
		await signInAgain(thing, "openrouter", "k2");
		const rows = await accountModelsOf(s!, thing, "openrouter", (rows) => rows.length > 2);
		assert.ok(rows.length > 2, "the provider's catalog again, not the first key's list");
		const saved = async () => {
			const store = await s!.host.get(ModelProviderStore, {}, context);
			return (await store.catalogs.one.page({ provider: thing }, 1, context)).items.length;
		};
		assert.equal(await saved(), 1, "left behind until the store opens");
		s = await s!.restart();
		assert.equal(await saved(), 0, "gone as the store opened");
		await signInAgain(thing, "openrouter", "k");
		await accountModelsOf(s!, thing, "openrouter", (rows) => rows.length === 2);
		await (await s!.host.get(ModelProviderStore, {}, context)).remove({ provider: thing }, context);
		assert.equal(await saved(), 0, "gone with its login");
	});
});

describe("a login that must sign in again", () => {
	it("keeps its list, fetches nothing when due and refuses a Refresh until it signs in again", async (t) => {
		const ids = await started();
		stand.answer = byKey(ids);
		const thing = await s!.thing();
		await signIn(thing, "openrouter", "k");
		await holdingAccount(thing, "openrouter", async (account, store, ctx) => {
			await until(account.refreshedAt, ({ kind }) => kind === "refreshed", within("the first list", ctx));
			const { token } = (await store.tokens.one.page({ provider: thing }, 1, ctx)).items[0]!;
			assert.ok(
				await store.settle({ provider: thing, expectedToken: token, change: { failedAt: epochNow() } }, ctx),
			);
			await until(account.refreshedAt, ({ kind }) => kind === "none", within("nothing to refresh", ctx));
			// Its list's four hours are over: due, but not while it must sign in again.
			const now = Date.now.bind(Date);
			t.mock.method(Date, "now", () => now() + OWN_REFRESH_MS + 60_000);
			const reported = t.mock.method(console, "error");
			// Another change of its row: the schedule looks again.
			await store.setPromptCache({ provider: thing, change: { warm: false } }, ctx);
			await new Promise((resolve) => setTimeout(resolve, 100));
			const asked = keyLists();
			const tried = { asked, reported: reported.mock.calls.length };
			assert.deepEqual(tried, { asked: 1, reported: 0 }, "no fetch while it must sign in again");
			await assert.rejects(
				account.refresh({}, ctx),
				(error: PluginError) => error.code === "pi.providers.sign-in-again",
			);
			assert.equal(keyLists(), asked, "no fetch");
			assert.equal((await accountModelsOf(s!, thing, "openrouter")).length, 2, "its list kept");
		});
	});
});

describe("a Radius login's failed fetch", () => {
	it("says why with no part of its key, also when the gateway's answer echoed it cut off", async () => {
		process.env.PI_ROAM_RADIUS_GATEWAY = stand.origin;
		// Long enough that pi-ai cuts the echoed body (512 characters) inside it.
		const key = `radius-sentinel-${"x".repeat(600)}`;
		stand.answer = (request) => ({
			status: 500,
			body: { error: "denied", request: { authorization: String(request.headers.authorization) } },
		});
		s = await providersServer([], [accountModels]);
		const thing = await s.thing();
		await signIn(thing, "radius", key);
		await holdingAccount(thing, "radius", async (account, _store, ctx) => {
			await assert.rejects(account.refresh({}, ctx), (error: Error) => {
				assert.match(error.message, /500/, "says why");
				assert.ok(!error.message.includes("radius-sentinel"), "no part of the key");
				return true;
			});
		});
	});
});

describe("a Radius login's list of another gateway", () => {
	it("is not shown after the server moved to another gateway", async () => {
		const gateway = (id: string) => (request: CatalogRequest) =>
			request.url.pathname === "/v1/config"
				? { status: 200, body: { baseUrl: `${stand.origin}/v1`, models: [gatewayModel(id)] } }
				: { status: 404 };
		process.env.PI_ROAM_RADIUS_GATEWAY = stand.origin;
		stand.answer = gateway("org-chat");
		s = await providersServer([], [accountModels]);
		const thing = await s.thing();
		await signIn(thing, "radius", "k");
		await accountModelsOf(s, thing, "radius", (rows) => rows.length === 1);
		const other = await catalogStandIn();
		try {
			other.answer = () => ({ status: 503 });
			process.env.PI_ROAM_RADIUS_GATEWAY = other.origin;
			s = await s.restart();
			// Held while the other gateway is asked (and fails): its first list is still the one of the gateway before.
			await holdingAccount(thing, "radius", async () => {
				await eventually(() => other.requests.some(({ url }) => url.pathname === "/v1/config"), Boolean);
				const rows = await accountModelsOf(s!, thing, "radius");
				assert.deepEqual(idsOf(rows), [], "the other gateway's models never shown");
			});
		} finally {
			await s.close();
			s = undefined;
			await other.close();
		}
	});
});

/** OpenRouter's shipped definition of model `id` (plain JSON), to make a pi.dev catalog's model of. */
async function definitionOf(id: string): Promise<Record<string, unknown>> {
	const catalog = await s!.host.get(ProviderCatalog, { providerType: own.providerType("openrouter") }, context);
	const now = catalog.models.value;
	assert.ok(now.kind === "listed");
	// pi-ai's model, as `ProviderCatalog` lists it.
	return { ...(now.models.find(({ info }) => info.model === id)!.model as Record<string, unknown>) };
}

/** A chat model as a Radius gateway's `/v1/config` lists it. */
function gatewayModel(id: string) {
	return {
		id,
		name: id,
		reasoning: false,
		input: ["text"],
		cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 100_000,
		maxTokens: 8_000,
	};
}

describe("an own list's key source", () => {
	// A reviewer's reproduction: a proxy's key was sent to OpenRouter's own address for the key's list.
	it("fetches at the configured address, never the default one, with a proxy's key", async () => {
		const ids = await started();
		const targets: string[] = [];
		mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
			targets.push(input instanceof Request ? input.url : String(input));
			return Response.json({ data: [{ id: ids[0] }] });
		});
		const provider = await s!.thing();
		await signIn(provider, "openrouter", "k");
		const store = await s!.host.get(ModelProviderStore, {}, context);
		const config = await store.setConnection(
			{ provider, owner: true, patch: { baseUrl: `${stand.origin}/proxy` } },
			context,
		);
		await store.signInAt(
			{ signIn: await held(provider, "openrouter", "test-proxy"), revision: config.revision },
			context,
		);
		await holdingAccount(provider, "openrouter", async (account, _store, ctx) => {
			await until(account.refreshedAt, ({ kind }) => kind === "refreshed", ctx);
			assert.deepEqual(targets, [`${stand.origin}/proxy/models/user`]);
		});
	});

	// A reviewer's reproduction: owners' key values have no secret token, so one's list stayed shown for the next.
	it("drops the list of an owner's former key value and fetches again", async () => {
		const ids = await started();
		stand.answer = byKey(ids);
		const provider = await s!.thing();
		await signIn(provider, "openrouter", "k");
		const store = await s!.host.get(ModelProviderStore, {}, context);
		const config = await store.setKeyValue({ provider, keyValue: "!echo k", revision: own.revision("") }, context);
		await holdingAccount(provider, "openrouter", async (account, _store, ctx) => {
			await until(account.refreshedAt, ({ kind }) => kind === "refreshed", ctx);
			const before = account.refreshedAt.value;
			await store.setKeyValue({ provider, keyValue: "!echo k2", revision: config.revision }, ctx);
			const rows = await accountModelsOf(s!, provider, "openrouter");
			assert.notDeepEqual(sorted(idsOf(rows)), sorted(ids.slice(0, 2)), "not the former key's list");
			await until(
				account.refreshedAt,
				(now) => now.kind === "refreshed" && now !== before,
				within("the new key's list", ctx),
			);
		});
	});
});

describe("an own list of an owner's key value", () => {
	// A reviewer's reproduction: the store's opening cleanup compared the list's key source with a Secrets token.
	it("is kept across a restart while that is still the key, and across a change elsewhere in the configuration", async () => {
		const ids = await started();
		stand.answer = byKey(ids);
		const provider = await s!.thing();
		await signIn(provider, "openrouter", "k");
		const store = await s!.host.get(ModelProviderStore, {}, context);
		const keyed = await store.setKeyValue({ provider, keyValue: "!echo k", revision: own.revision("") }, context);
		await holdingAccount(provider, "openrouter", async (account, _store, ctx) => {
			await until(account.refreshedAt, ({ kind }) => kind === "refreshed", ctx);
		});
		const old = (await store.catalogs.one.page({ provider }, 1, context)).items[0]!;
		assert.equal(old.catalog.models.length, 2);
		await store.setHeader({ provider, owner: true, name: "X-Plain", value: "p" }, context);
		assert.equal((await store.catalogAuth({ provider }, context)).keySource, old.token, "a header: the same key");
		assert.notEqual(keyed.revision, "");
		s = await s!.restart();
		const now = await s.host.get(ModelProviderStore, {}, context);
		assert.equal((await now.catalogAuth({ provider }, context)).keySource, old.token);
		assert.equal((await now.catalogs.one.page({ provider }, 1, context)).items[0]?.catalog.models.length, 2);
	});
});
