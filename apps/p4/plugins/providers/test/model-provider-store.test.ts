// The model providers' store: refresh leases, persisted rotation, refresh gated on settled credentials, explicit
// sign-in winning over a stale refresh, a refresh's write Secrets refuses as changed (its error code told apart),
// cooling, cancellation, sanitized failures, model cuts after rotation, and the serialized credential bound.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	NO_TIME,
	type Provider,
	type Reference,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/p4/v1";
import { MAX_SECRET_VALUE_BYTES, Secrets, withSecret } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { eventually } from "../../../test/until.ts";
import { ModelProviderStore } from "../contract.server.ts";
import { flowOf, ModelProviderInput, ModelProviderV1, type ProviderId } from "../contract.ts";
import { serveBuiltInKind } from "../model-provider.ts";
import { providersPlugin } from "../plugin.ts";
import { own } from "./own-ids.ts";
import {
	type Person,
	type ProvidersServer,
	providersServer,
	storedPendingCredentialCount,
	storedProvider,
} from "./server-world.ts";
import { workerWorld } from "./worker-world.ts";

const Kind = providersPlugin.thing("test-oauth", {
	implements: ModelProviderV1,
	version: 1,
	makers: "people",
	ticks: {},
	input: ModelProviderInput,
});

const EXPIRED = { type: "oauth", access: "old-access", refresh: "faux-refresh-old", expires: 1 } as const;
const WINNER = "faux-new-sign-in";
const DIAGNOSTIC = "faux-provider-private-diagnostic";

/** The test provider's pi-ai id. */
const TEST_OAUTH = own.providerType("test-oauth");

/** `provider` as the providers registry holds it, under the test's id. */
const testType = (provider: Provider) => ({
	providerType: TEST_OAUTH,
	name: provider.name,
	load: async () => provider,
});

/** An OAuth provider whose refresh the case scripts: each refresh's outcome, counted. */
function oauthProvider() {
	const faux = fauxProvider({ provider: "test-oauth", models: [{ id: "small" }, { id: "large" }, { id: "fresh" }] });
	type Pause = { started: PromiseWithResolvers<string>; release: PromiseWithResolvers<void> };
	const state: { refreshes: number; fail: boolean; failModelCut: boolean; pause?: Pause } = {
		refreshes: 0,
		fail: false,
		failModelCut: false,
	};
	const provider: Provider = {
		...faux.provider,
		auth: {
			apiKey: {
				name: "Test API key",
				login: async () => ({ type: "api_key", key: WINNER }),
				resolve: async ({ credential }) =>
					credential?.type === "api_key" ? { auth: { apiKey: credential.key } } : undefined,
			},
			oauth: {
				name: "Test OAuth",
				login: async () => EXPIRED,
				refresh: async (credential) => {
					state.refreshes++;
					if (state.pause === undefined) {
						// Slow enough for a second request to come while it runs.
						await new Promise((resolve) => setTimeout(resolve, 20));
					} else {
						state.pause.started.resolve(credential.refresh);
						await state.pause.release.promise;
					}
					if (state.fail) throw new Error(DIAGNOSTIC);
					return {
						...credential,
						access: `access-${state.refreshes}`,
						refresh: `faux-refresh-${state.refreshes}`,
						expires: Date.now() + 3_600_000,
					};
				},
				toAuth: async (credential) => ({ apiKey: credential.access }),
			},
		},
		filterModels: (models, credential) => {
			if (state.failModelCut) throw new Error(DIAGNOSTIC);
			const id =
				credential?.type === "api_key" ? "fresh" : credential?.expires === EXPIRED.expires ? "small" : "large";
			return models.filter((model) => model.id === id);
		},
	};
	return { provider, state };
}

let s: ProvidersServer;
let store: Reference<typeof ModelProviderStore>;
let test: ReturnType<typeof oauthProvider>;
let thing: ProviderId;

beforeEach(async () => {
	test = oauthProvider();
	s = await providersServer(
		[{ flow: flowOf(Kind), provider: test.provider }],
		[
			{
				name: "test-oauth-kind",
				facet: defineFacet((host) => serveBuiltInKind(host, Kind, testType(test.provider))),
			},
		],
	);
	store = await s.host.get(ModelProviderStore, {}, context);
	thing = await s.thing();
});

afterEach(async () => {
	mock.restoreAll();
	await s.close();
});

/** The refusal of a model provider that needs a sign-in again. */
const signInAgain = (error: { readonly code?: unknown }) => error.code === "@earendil-works/p4-providers.sign-in-again";

/** The row's status and model ids now. */
const rowOf = async (thing: ProviderId) => (await store.rows.one.page({ provider: thing }, 1, context)).items[0];

/** Reads the value and revision that Providers addresses by its private token. */
async function stored<T>(thing: ProviderId, read: (value: Uint8Array, revision: string) => T): Promise<T> {
	const token = storedProvider(s.w, thing)?.token;
	assert.ok(typeof token === "string");
	return withSecret(await s.host.get(Secrets, {}, context), { thing, token }, read, context);
}

/** Person `person` signs in again through the model provider interface. */
async function replaceThroughThing(person: Person, workspace: WorkspaceId, thing: ProviderId): Promise<void> {
	const attempt = await s.signIn(person, flowOf(Kind), "api_key");
	await s.host.root(
		async (ctx) => {
			const held = await ctx.get(Kind.contract, { workspace, thing });
			await held.signInAgain!({ attempt }, ctx);
		},
		context,
		{ principal: person },
	);
}

describe("refreshing", () => {
	it("refreshes an expired credential once for two requests at once; both get the rotated one, which is stored", async () => {
		await store.create(
			{ provider: thing, providerType: own.providerType("test-oauth"), credential: EXPIRED },
			context,
		);
		const [one, two] = await Promise.all([
			store.authorize({ provider: thing }, context),
			store.authorize({ provider: thing }, context),
		]);
		assert.equal(test.state.refreshes, 1);
		assert.deepEqual([one.auth.apiKey, two.auth.apiKey], ["access-1", "access-1"]);
		assert.deepEqual((await rowOf(thing))?.models, ["large"]);
		// The stored one: a later request needs no refresh.
		assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "access-1");
		assert.equal(test.state.refreshes, 1);
	});

	it("keeps an explicit sign-in and its metadata when an older refresh finishes later", async () => {
		const logged: string[] = [];
		mock.method(console, "error", (...args: unknown[]) => logged.push(args.map(String).join(" ")));
		const ann = await s.person("Ann");
		const workspace = await s.workspace("Session");
		const attempt = await s.signIn(ann, flowOf(Kind), "oauth");
		const made = await s.things.make(
			{ kind: Kind.name, name: "OAuth", workspace, input: { attempt }, by: { kind: "person", person: ann.person } },
			context,
		);
		const providerThing = ids.thing(made, Kind);
		const pause = { started: Promise.withResolvers<string>(), release: Promise.withResolvers<void>() };
		test.state.pause = pause;
		const stale = assert.rejects(store.authorize({ provider: providerThing }, context), {
			code: "@earendil-works/p4-providers.auth-failed",
		});
		try {
			assert.equal(await pause.started.promise, EXPIRED.refresh);
			const before = await stored(providerThing, (_value, revision) => revision);
			await replaceThroughThing(ann, workspace, providerThing);
			const winner = await stored(providerThing, (_value, revision) => revision);
			assert.notEqual(winner, before);
			pause.release.resolve();
			await stale;
			assert.ok(
				await stored(
					providerThing,
					(value, revision) => revision === winner && new TextDecoder().decode(value).includes(WINNER),
				),
				"stale refresh changed the explicit sign-in",
			);
			assert.deepEqual(await rowOf(providerThing), {
				provider: providerThing,
				providerType: TEST_OAUTH,
				method: "api_key",
				status: "signedIn",
				models: ["fresh"],
			});
			assert.ok(logged.every((line) => !line.includes(EXPIRED.refresh) && !line.includes(WINNER)));
			const worker = await workerWorld(s.host, workspace, context);
			try {
				const held = await worker.host.get(Kind.contract, { workspace, thing: providerThing }, context);
				assert.deepEqual(await held.authorize!({}, context), { auth: { apiKey: WINNER } });
				assert.equal(held.signInAgain, undefined);
			} finally {
				await worker.close(context);
			}
		} finally {
			pause.release.resolve();
			await stale;
		}
	});

	// ERNDL-1282: a sign-in can commit Secrets before its Provider metadata settles.
	it("does not refresh during a prepared sign-in and can rotate the credential once sign-in settles", async (t) => {
		await store.create({ provider: thing, providerType: TEST_OAUTH, credential: EXPIRED }, context);
		const prepared = Promise.withResolvers<void>();
		const write = Promise.withResolvers<void>();
		const committed = Promise.withResolvers<void>();
		const deliver = Promise.withResolvers<void>();
		const root = s.host.root.bind(s.host);
		const gate = t.mock.method(s.host, "root", async (...args: Parameters<typeof root>) => {
			gate.mock.restore();
			prepared.resolve();
			await write.promise;
			const result = await root(...args);
			committed.resolve();
			await deliver.promise;
			return result;
		});
		const signIn = store.replace(
			{ provider: thing, providerType: TEST_OAUTH, credential: { ...EXPIRED, refresh: "faux-reauth" } },
			context,
		);
		try {
			await prepared.promise;
			assert.equal(storedPendingCredentialCount(s.w, thing), 1);
			await assert.rejects(store.authorize({ provider: thing }, context), {
				code: "@earendil-works/p4-providers.auth-failed",
			});
			assert.equal(test.state.refreshes, 0, "refreshed while sign-in owned the pending row");

			write.resolve();
			await committed.promise;
			const revision = await stored(thing, (_, revision) => revision);
			assert.notEqual(storedProvider(s.w, thing)?.revision, revision);
			await assert.rejects(store.authorize({ provider: thing }, context), {
				code: "@earendil-works/p4-providers.auth-failed",
			});
			assert.equal(
				test.state.refreshes,
				0,
				"refreshed the newly written credential while sign-in was still pending",
			);
			assert.equal((await rowOf(thing))?.status, "signedIn");
		} finally {
			write.resolve();
			deliver.resolve();
			await signIn;
		}
		assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "access-1");
		assert.equal(test.state.refreshes, 1);
		assert.equal(await stored(thing, (_, revision) => revision), storedProvider(s.w, thing)?.revision);
	});

	it("does not refresh a newer Secrets revision even if no preparation remains", async () => {
		await store.create({ provider: thing, providerType: TEST_OAUTH, credential: EXPIRED }, context);
		const before = storedProvider(s.w, thing);
		assert.ok(typeof before?.token === "string" && typeof before.revision === "string");
		// An older build could lose the pending record across reload and leave the two stores at different revisions.
		const value = Buffer.from(JSON.stringify({ ...EXPIRED, refresh: "faux-unsettled" }));
		try {
			await (await s.host.get(Secrets, {}, context)).replace(
				{ thing, token: before.token, value, expectedRevision: before.revision },
				context,
			);
		} finally {
			value.fill(0);
		}
		await assert.rejects(
			store.authorize({ provider: thing }, context),
			{ code: "@earendil-works/p4-providers.auth-failed" },
			"authorization accepted an untracked Secrets revision",
		);
		assert.equal(test.state.refreshes, 0, "refreshed a credential not represented by the leased row");
		assert.equal(storedProvider(s.w, thing)?.holder, "", "the refused refresh stranded its lease");
		assert.equal((await rowOf(thing))?.status, "signedIn");
	});

	it("drops a refresh's preparation when Secrets refuses its write as changed: a write came in between", async () => {
		await store.create({ provider: thing, providerType: TEST_OAUTH, credential: EXPIRED }, context);
		const before = storedProvider(s.w, thing);
		assert.ok(typeof before?.token === "string" && typeof before.revision === "string");
		const pause = { started: Promise.withResolvers<string>(), release: Promise.withResolvers<void>() };
		test.state.pause = pause;
		const refresh = store.authorize({ provider: thing }, context);
		const value = Buffer.from(JSON.stringify({ ...EXPIRED, refresh: "faux-between" }));
		let between: string;
		try {
			assert.equal(await pause.started.promise, EXPIRED.refresh);
			between = await (await s.host.get(Secrets, {}, context)).replace(
				{ thing, token: before.token, value, expectedRevision: before.revision },
				context,
			);
		} finally {
			value.fill(0);
			pause.release.resolve();
		}
		await assert.rejects(refresh, { code: "@earendil-works/p4-providers.auth-failed" });
		// The secrets plugin's `changed` is told apart: a stale write leaves the metadata as it was, never settled at
		// the revision another writer made.
		assert.equal(storedProvider(s.w, thing)?.revision, before.revision);
		assert.equal(storedPendingCredentialCount(s.w, thing), 0);
		assert.equal(
			await stored(
				thing,
				(value, revision) => revision === between && new TextDecoder().decode(value).includes("faux-between"),
			),
			true,
		);
	});

	it("refuses at once for two minutes after a failed refresh, logging no provider text; then one request tries again", async () => {
		const logged: string[] = [];
		mock.method(console, "error", (...args: unknown[]) => logged.push(args.map(String).join(" ")));
		await store.create(
			{ provider: thing, providerType: own.providerType("test-oauth"), credential: EXPIRED },
			context,
		);
		test.state.fail = true;
		await assert.rejects(store.authorize({ provider: thing }, context), signInAgain);
		assert.equal((await rowOf(thing))?.status, "signInAgain");
		await assert.rejects(store.authorize({ provider: thing }, context), signInAgain);
		assert.equal(test.state.refreshes, 1);
		assert.ok(logged.length > 0 && logged.every((line) => !line.includes(DIAGNOSTIC)));
		test.state.fail = false;
		const now = Date.now();
		mock.method(Date, "now", () => now + 2 * 60_000 + 1);
		assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "access-2");
		assert.equal((await rowOf(thing))?.status, "signedIn");
	});

	it("keeps a rotated credential when its model cut fails without exposing provider diagnostics", async () => {
		const logged: string[] = [];
		mock.method(console, "error", (...args: unknown[]) => logged.push(args.map(String).join(" ")));
		await store.create(
			{ provider: thing, providerType: own.providerType("test-oauth"), credential: EXPIRED },
			context,
		);
		test.state.failModelCut = true;
		assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "access-1");
		assert.deepEqual((await rowOf(thing))?.models, ["small"]);
		assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "access-1");
		assert.equal(test.state.refreshes, 1);
		assert.ok(logged.length > 0 && logged.every((line) => !line.includes(DIAGNOSTIC)));
	});
});

describe("a refresh whose caller went away", () => {
	it("keeps the refresh token its provider rotated", async () => {
		await store.create(
			{ provider: thing, providerType: own.providerType("test-oauth"), credential: EXPIRED },
			context,
		);
		const caller = withCancel(context);
		const first = store.authorize({ provider: thing }, caller.context).catch(() => undefined);
		caller.cancel(new Error("the caller went away"));
		await first;
		// The refresh it started still ran and stored its rotation (written under a context nothing ends).
		await eventually(
			() => store.authorize({ provider: thing }, context),
			(auth) => auth.auth.apiKey === "access-1",
		);
		assert.equal(test.state.refreshes, 1);
	});
});

describe("a new credential", () => {
	it("clears a prepared replacement that did not reach Secrets before restart", async () => {
		await store.create(
			{ provider: thing, providerType: own.providerType("test-oauth"), credential: EXPIRED },
			context,
		);
		const before = storedProvider(s.w, thing);
		assert.ok(typeof before?.revision === "string");
		assert.deepEqual(
			await store.prepareCredential(
				{
					operation: own.operation("prepared-before-secrets"),
					kind: "signIn",
					provider: thing,
					expectedRevision: before.revision,
					change: { method: "api_key", models: [own.model("fresh")], failedAt: NO_TIME, holder: "" },
				},
				context,
			),
			{ kind: "prepared" },
		);
		assert.equal(storedPendingCredentialCount(s.w, thing), 1);

		s = await s.restart();
		store = await s.host.get(ModelProviderStore, {}, context);
		assert.equal(storedPendingCredentialCount(s.w, thing), 0);
		assert.equal(storedProvider(s.w, thing)?.revision, before.revision);
		assert.deepEqual(await rowOf(thing), {
			provider: thing,
			providerType: TEST_OAUTH,
			method: "oauth",
			status: "signedIn",
			models: ["small"],
		});
	});

	it("settles prepared metadata when restart finds the replacement in Secrets", async () => {
		await store.create(
			{ provider: thing, providerType: own.providerType("test-oauth"), credential: EXPIRED },
			context,
		);
		const before = storedProvider(s.w, thing);
		assert.ok(typeof before?.token === "string");
		assert.ok(typeof before.revision === "string");
		const operation = own.operation("prepared-after-secrets");
		const change = { method: "api_key" as const, models: [own.model("fresh")], failedAt: NO_TIME, holder: "" };
		assert.deepEqual(
			await store.prepareCredential(
				{ operation, kind: "signIn", provider: thing, expectedRevision: before.revision, change },
				context,
			),
			{ kind: "prepared" },
		);
		const value = Buffer.from(JSON.stringify({ type: "api_key", key: WINNER }), "utf8");
		let revision: string;
		try {
			revision = await (await s.host.get(Secrets, {}, context)).replace(
				{ thing, token: before.token, value, expectedRevision: before.revision },
				context,
			);
		} finally {
			value.fill(0);
		}
		assert.equal(storedPendingCredentialCount(s.w, thing), 1);
		assert.deepEqual((await rowOf(thing))?.models, ["small"]);

		s = await s.restart();
		store = await s.host.get(ModelProviderStore, {}, context);
		assert.equal(storedPendingCredentialCount(s.w, thing), 0);
		assert.equal(storedProvider(s.w, thing)?.revision, revision);
		assert.deepEqual(await rowOf(thing), {
			provider: thing,
			providerType: TEST_OAUTH,
			method: "api_key",
			status: "signedIn",
			models: ["fresh"],
		});
		assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, WINNER);
	});

	it("recovers a later committed replacement after an unreadable preparation", async () => {
		const other = await s.thing();
		const [unreadable, readable] = thing < other ? ([thing, other] as const) : ([other, thing] as const);
		const secrets = await s.host.get(Secrets, {}, context);
		let revision: string | undefined;
		for (const thing of [unreadable, readable]) {
			await store.create({ provider: thing, providerType: TEST_OAUTH, credential: EXPIRED }, context);
			const before = storedProvider(s.w, thing);
			assert.ok(typeof before?.token === "string" && typeof before.revision === "string");
			assert.deepEqual(
				await store.prepareCredential(
					{
						operation: own.operation("prepared-replacement"),
						kind: "signIn",
						provider: thing,
						expectedRevision: before.revision,
						change: { method: "api_key", models: [own.model("fresh")], failedAt: NO_TIME, holder: "" },
					},
					context,
				),
				{ kind: "prepared" },
			);
			if (thing === unreadable) {
				await secrets.remove({ thing, token: before.token }, context);
			} else {
				const value = Buffer.from(JSON.stringify({ type: "api_key", key: WINNER }));
				try {
					revision = await secrets.replace(
						{ thing, token: before.token, value, expectedRevision: before.revision },
						context,
					);
				} finally {
					value.fill(0);
				}
			}
		}

		s = await s.restart();
		store = await s.host.get(ModelProviderStore, {}, context);
		assert.equal(storedPendingCredentialCount(s.w, unreadable), 1);
		assert.equal(storedPendingCredentialCount(s.w, readable), 0, "recovery left a later readable preparation");
		assert.equal(storedProvider(s.w, readable)?.revision, revision);
		assert.deepEqual((await rowOf(readable))?.models, ["fresh"]);
		assert.equal((await store.authorize({ provider: readable }, context)).auth.apiKey, WINNER);
	});

	it("settles metadata when Secrets commits a replacement before result delivery fails", async () => {
		await store.create(
			{ provider: thing, providerType: own.providerType("test-oauth"), credential: EXPIRED },
			context,
		);
		const originalRoot = s.host.root.bind(s.host);
		let failDelivery = true;
		const mockedRoot = mock.method(s.host, "root", async (...args: Parameters<typeof s.host.root>) => {
			const result = await originalRoot(...args);
			if (failDelivery) {
				failDelivery = false;
				throw new Error("replacement result delivery failed");
			}
			return result;
		});
		try {
			await assert.rejects(
				store.replace(
					{ provider: thing, providerType: TEST_OAUTH, credential: { type: "api_key", key: WINNER } },
					context,
				),
				/replacement result delivery failed/,
			);
		} finally {
			mockedRoot.mock.restore();
		}
		assert.equal(storedPendingCredentialCount(s.w, thing), 0);
		assert.ok(
			await stored(thing, (value) => new TextDecoder().decode(value).includes(WINNER)),
			"the committed replacement was lost",
		);
		assert.deepEqual(await rowOf(thing), {
			provider: thing,
			providerType: TEST_OAUTH,
			method: "api_key",
			status: "signedIn",
			models: ["fresh"],
		});
	});

	it("accepts no workspace selector", async () => {
		await assert.rejects(
			store.create(
				{ provider: thing, workspace: s.pi, providerType: TEST_OAUTH, credential: EXPIRED } as Parameters<
					typeof store.create
				>[0],
				context,
			),
			/workspace: unknown field/,
		);
		assert.equal(await rowOf(thing), undefined);
	});

	it("cuts models to the account's when the credential is written", async () => {
		await store.create(
			{ provider: thing, providerType: own.providerType("test-oauth"), credential: EXPIRED },
			context,
		);
		assert.deepEqual((await rowOf(thing))?.models, ["small"]);
	});

	it("bounds serialized UTF-8 bytes and leaves the existing credential unchanged", async () => {
		await store.create(
			{ provider: thing, providerType: own.providerType("test-oauth"), credential: EXPIRED },
			context,
		);
		const original = await stored(thing, (_value, revision) => revision);
		await assert.rejects(
			store.replace(
				{
					provider: thing,
					providerType: TEST_OAUTH,
					credential: { type: "api_key", key: "é".repeat(MAX_SECRET_VALUE_BYTES / 2) },
				},
				context,
			),
			{ code: "invalid", message: "providers: the credential is too large" },
		);
		assert.ok(await stored(thing, (_value, revision) => revision === original));
		assert.deepEqual((await rowOf(thing))?.models, ["small"]);
	});
});
