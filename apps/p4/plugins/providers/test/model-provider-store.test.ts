// The model providers' store: refresh leases, persisted rotation, sign-in selecting a new secret, stale refresh
// results, cooling, an OAuth auth refused outside a refresh asking for a sign-in again, cancellation, interrupted token
// switches and their recovery on activation, sanitized failures and the serialized credential bound; a login following
// an environment variable: its key in Secrets as pi-ai's API key and its variable as the row's source (`rows.following`
// answering it), a new key taken in a new secret selected under the compared token (a sign-in again meanwhile keeps its
// own) and logged by the variable's name only, the same key or another variable's changing nothing, a stored key that
// can't be read (a restored Pi's) replaced by a new secret, a sign-in again with a typed key ending the following; and
// rows version 1 wrote read as stored; version 3's rows that were no login (linked providers, the Radius plugin's
// credential) dropped, the logins kept with pi's prompt cache settings; version 5's rows read as keys from Secrets for
// the default route.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import {
	bool,
	type Credential,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	method,
	NO_TIME,
	obj,
	type Provider,
	type Reference,
	str,
	until,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/p4/v1";
import { flowOf, type LoginSource } from "@earendil-works/p4/v1/auth";
import { FileVaultKind } from "@earendil-works/p4/v1/secrets";
import { OneThing, openNodeSqliteDatabase, ThingRecords } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { MAX_SECRET_VALUE_BYTES, Secrets, withSecret } from "@earendil-works/p4/v1/server/secrets";
import { ids } from "@earendil-works/p4/v1/testing";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { RecordWrites, THINGS_STORE } from "../../../test/things/faults.ts";
import { world } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { fileVaultKeyPath, gateKeyRead } from "../../../test/vault-key.ts";
import { DEFAULT_PROMPT_CACHE, ModelProviderV2, ProviderId, ProviderTypeId } from "../contract.ts";
import { serveBuiltInKind } from "../model-provider.ts";
import { RowsV1, RowsV3, RowsV4, RowsV5 } from "../model-provider-store.ts";
import { ModelProviderStore } from "../own.server.ts";
import { providersPlugin } from "../plugin.ts";
import { own } from "./own-ids.ts";
import {
	holdProviderSignIn,
	type Person,
	type ProvidersServer,
	providersServer,
	providersServerIn,
	storedProvider,
	testProviderKind,
} from "./server-world.ts";
import { workerWorld } from "./worker-world.ts";

/** The secrets plugin's records' owner on the things store: its name. */
const SECRETS_OWNER = ids.plugin("pi.secrets");

const Kind = testProviderKind("test-oauth");

const EXPIRED = { type: "oauth", access: "old-access", refresh: "faux-refresh-old", expires: 1 } as const;
const WINNER = "faux-new-sign-in";
const WINNING_KEY = { type: "api_key", key: WINNER } as const;
const DIAGNOSTIC = "faux-provider-private-diagnostic";

/** The test provider's pi-ai id. */
const TEST_OAUTH = own.providerType("test-oauth");
const TEST_FLOW = flowOf(Kind);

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
	const state: { refreshes: number; fail: boolean; failModelCut: boolean; refuseAuth: boolean; pause?: Pause } = {
		refreshes: 0,
		fail: false,
		failModelCut: false,
		refuseAuth: false,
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
				toAuth: async (credential) => {
					// As pi-ai's Radius flow refuses a credential of another gateway, before anything is sent.
					if (state.refuseAuth) throw new Error(DIAGNOSTIC);
					return { apiKey: credential.access };
				},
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
		[{ flow: TEST_FLOW, provider: test.provider }],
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

/** Holds a test sign-in for this provider kind, before the case chooses when to adopt it. */
function holdSignIn(provider: ProviderId, credential: Credential, source?: LoginSource) {
	return holdProviderSignIn(
		s.host,
		{ provider, providerType: TEST_OAUTH, flow: TEST_FLOW, credential, source },
		context,
	);
}

/** The refusal of a model provider that needs a sign-in again. */
const signInAgain = (error: { readonly code?: unknown }) => error.code === "pi.providers.sign-in-again";

/** The row's status and model ids now. */
const rowOf = async (thing: ProviderId) => (await store.rows.one.page({ provider: thing }, 1, context)).items[0];

/** The token currently selected by Providers. */
function tokenOf(thing: ProviderId): string {
	const token = storedProvider(s.w, thing)?.token;
	assert.ok(typeof token === "string");
	return token;
}

/** Counts persisted bindings and ciphertext without reading any secret values. */
function credentialCounts(provider: ProviderId) {
	const bindings = s.w.rows("secrets").filter((row) => row.thing === provider);
	using db = new DatabaseSync(s.w.path, { readOnly: true });
	const encrypted = db
		.prepare(
			'SELECT COUNT(*) AS n FROM "pi.secrets.encrypted-value-store:pi.secrets.encrypted-values" WHERE thing = ?',
		)
		.get(provider)!.n;
	return {
		committed: bindings.filter((row) => row.committed === 1).length,
		pending: bindings.filter((row) => row.committed === 0).length,
		encrypted,
	};
}

const ONE_CREDENTIAL = { committed: 1, pending: 0, encrypted: 1 } as const;

/** Damages a synthetic credential's authentication tag without reading its contents. */
function corruptCredential(provider: ProviderId, token: string): void {
	using db = new DatabaseSync(s.w.path);
	assert.equal(
		db
			.prepare(`UPDATE "pi.secrets.encrypted-value-store:pi.secrets.encrypted-values"
			SET tag = (CASE substr(tag, 1, 1) WHEN 'A' THEN 'B' ELSE 'A' END) || substr(tag, 2)
			WHERE thing = ? AND token = ?`)
			.run(provider, token).changes,
		1,
	);
}

/** Reads the value addressed by the private token. */
async function stored<T>(thing: ProviderId, read: (value: Uint8Array) => T): Promise<T> {
	return withSecret(await s.host.get(Secrets, {}, context), { thing, token: tokenOf(thing) }, read, context);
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
		await store.create(await holdSignIn(thing, EXPIRED), context);
		const before = tokenOf(thing);
		const [one, two] = await Promise.all([
			store.authorize({ provider: thing }, context),
			store.authorize({ provider: thing }, context),
		]);
		assert.equal(test.state.refreshes, 1);
		assert.deepEqual([one.auth.apiKey, two.auth.apiKey], ["access-1", "access-1"]);
		assert.deepEqual((await rowOf(thing))?.models, ["large"]);
		assert.equal(tokenOf(thing), before, "refresh selected a different secret");
		// The stored one: a later request needs no refresh.
		assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "access-1");
		assert.equal(test.state.refreshes, 1);
	});

	it("keeps an explicit sign-in and its metadata when an older refresh finishes later", async () => {
		const logged: string[] = [];
		mock.method(console, "error", (...args: unknown[]) => logged.push(args.map(String).join(" ")));
		const ann = await s.person("Ann");
		const workspace = await s.session("Session");
		const attempt = await s.signIn(ann, flowOf(Kind), "oauth");
		const made = await s.things.make(
			{ kind: Kind.name, name: "OAuth", workspace, input: { attempt }, by: { kind: "person", person: ann.person } },
			context,
		);
		const providerThing = ids.thing(made, Kind);
		const pause = { started: Promise.withResolvers<string>(), release: Promise.withResolvers<void>() };
		test.state.pause = pause;
		const stale = assert.rejects(store.authorize({ provider: providerThing }, context), {
			code: "pi.providers.auth-failed",
		});
		try {
			assert.equal(await pause.started.promise, EXPIRED.refresh);
			const before = tokenOf(providerThing);
			await replaceThroughThing(ann, workspace, providerThing);
			const winner = tokenOf(providerThing);
			assert.notEqual(winner, before);
			pause.release.resolve();
			await stale;
			assert.ok(
				tokenOf(providerThing) === winner &&
					(await stored(providerThing, (value) => new TextDecoder().decode(value).includes(WINNER))),
				"stale refresh changed the explicit sign-in",
			);
			assert.deepEqual(await rowOf(providerThing), {
				provider: providerThing,
				providerType: TEST_OAUTH,
				method: "api_key",
				status: "signedIn",
				models: ["fresh"],
				source: { kind: "stored" },
				promptCache: DEFAULT_PROMPT_CACHE,
				keyFrom: "secret",
				keyVariables: [],
				keyCommand: false,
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

	it("does not refresh the new secret on a request that read the old one", async (t) => {
		await store.create(await holdSignIn(thing, EXPIRED), context);
		const again = await holdSignIn(thing, { ...EXPIRED, refresh: "faux-new-refresh" });
		const reached = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		gateKeyRead(t, async () => {
			reached.resolve();
			await release.promise;
		});
		const stale = assert.rejects(store.authorize({ provider: thing }, context), { code: "pi.providers.auth-failed" });
		try {
			await reached.promise;
			await store.replace(again, context);
			const selected = tokenOf(thing);
			release.resolve();
			await stale;
			assert.equal(test.state.refreshes, 0, "the old authorization refreshed the new secret");
			assert.equal(tokenOf(thing), selected);
			assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "access-1");
		} finally {
			release.resolve();
			await stale;
		}
	});

	it("does not settle an older rotation's metadata after a new sign-in", async (t) => {
		await store.create(await holdSignIn(thing, EXPIRED), context);
		const again = await holdSignIn(thing, WINNING_KEY);
		const written = Promise.withResolvers<void>();
		const deliver = Promise.withResolvers<void>();
		const root = s.host.root.bind(s.host);
		const gate = t.mock.method(s.host, "root", async (...args: Parameters<typeof root>) => {
			gate.mock.restore();
			const result = await root(...args);
			written.resolve();
			await deliver.promise;
			return result;
		});
		const stale = assert.rejects(
			store.authorize({ provider: thing }, context),
			{ code: "pi.providers.auth-failed" },
			"a superseded rotation returned authorization",
		);
		try {
			await written.promise;
			assert.ok(await stored(thing, (value) => new TextDecoder().decode(value).includes("access-1")));
			await store.replace(again, context);
			const winner = tokenOf(thing);
			deliver.resolve();
			await stale;
			assert.equal(tokenOf(thing), winner);
			assert.equal((await rowOf(thing))?.method, "api_key");
			assert.deepEqual((await rowOf(thing))?.models, ["fresh"], "stale refresh changed the new model list");
			assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, WINNER);
		} finally {
			deliver.resolve();
			await stale;
		}
	});

	it("does not cool a new sign-in when the old refresh fails", async () => {
		await store.create(await holdSignIn(thing, EXPIRED), context);
		const pause = { started: Promise.withResolvers<string>(), release: Promise.withResolvers<void>() };
		test.state.pause = pause;
		test.state.fail = true;
		const stale = assert.rejects(store.authorize({ provider: thing }, context), { code: "pi.providers.auth-failed" });
		try {
			assert.equal(await pause.started.promise, EXPIRED.refresh);
			await store.replace(await holdSignIn(thing, WINNING_KEY), context);
			pause.release.resolve();
			await stale;
			assert.equal((await rowOf(thing))?.status, "signedIn", "a stale failure cooled the new sign-in");
			assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, WINNER);
		} finally {
			pause.release.resolve();
			await stale;
		}
	});

	it("uses a stored rotation even if delivery of its write result fails", async (t) => {
		await store.create(await holdSignIn(thing, EXPIRED), context);
		const before = tokenOf(thing);
		const root = s.host.root.bind(s.host);
		const gate = t.mock.method(s.host, "root", async (...args: Parameters<typeof root>) => {
			gate.mock.restore();
			await root(...args);
			throw new Error("rotation result delivery failed");
		});
		await assert.rejects(store.authorize({ provider: thing }, context), { code: "pi.providers.auth-failed" });
		assert.equal(tokenOf(thing), before);
		assert.equal(storedProvider(s.w, thing)?.holder, "");
		assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "access-1");
		assert.equal(test.state.refreshes, 1);
	});

	it("reuses a rotation committed before a crash and takes a new lease on the restarted host", async (t) => {
		await store.create(await holdSignIn(thing, EXPIRED), context);
		const before = tokenOf(thing);
		const written = Promise.withResolvers<void>();
		const deliver = Promise.withResolvers<void>();
		const root = s.host.root.bind(s.host);
		const gate = t.mock.method(s.host, "root", async (...args: Parameters<typeof root>) => {
			gate.mock.restore();
			const result = await root(...args);
			written.resolve();
			await deliver.promise;
			return result;
		});
		const first = store.authorize({ provider: thing }, context).catch(() => undefined);
		try {
			await written.promise;
			assert.ok(storedProvider(s.w, thing)?.holder);
			assert.deepEqual((await rowOf(thing))?.models, ["small"]);
			// The crash closes the store at once; the rotation's delivery, let go then, finds it closed: the delivery is
			// lost, and the call ends before the host's close drains it (held, it would wait out the drain's bound).
			const crashed = s.w.crash(context);
			deliver.resolve();
			await crashed;
			await first;
			s = await s.restart();
			store = await s.host.get(ModelProviderStore, {}, context);
			assert.equal(tokenOf(thing), before);
			assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "access-1");
			assert.equal(test.state.refreshes, 1);
			// The old model cut can lag after a crash between rotation and metadata.
			assert.deepEqual((await rowOf(thing))?.models, ["small"]);
			const now = Date.now();
			t.mock.method(Date, "now", () => now + 3_600_000 + 1);
			assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "access-2");
			assert.equal(storedProvider(s.w, thing)?.holder, "");
			assert.deepEqual((await rowOf(thing))?.models, ["large"]);
		} finally {
			deliver.resolve();
			await first;
		}
	});

	it("refuses at once for two minutes after a failed refresh, logging no provider text; then one request tries again", async () => {
		const logged: string[] = [];
		mock.method(console, "error", (...args: unknown[]) => logged.push(args.map(String).join(" ")));
		await store.create(await holdSignIn(thing, EXPIRED), context);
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

	it("asks for a sign-in again when pi-ai refuses a credential's auth outside a refresh, logging no provider text", async () => {
		const logged: string[] = [];
		mock.method(console, "error", (...args: unknown[]) => logged.push(args.map(String).join(" ")));
		const valid = {
			type: "oauth",
			access: "valid-access",
			refresh: "faux-refresh-valid",
			expires: 4_000_000_000_000,
		} as const;
		await store.create(await holdSignIn(thing, valid), context);
		test.state.refuseAuth = true;
		await assert.rejects(store.authorize({ provider: thing }, context), signInAgain, "refused as needing a sign-in");
		assert.equal((await rowOf(thing))?.status, "signInAgain");
		assert.equal(test.state.refreshes, 0, "no refresh");
		await assert.rejects(store.authorize({ provider: thing }, context), signInAgain, "refused at once meanwhile");
		assert.ok(logged.length > 0 && logged.every((line) => !line.includes(DIAGNOSTIC)));
	});

	it("keeps a rotated credential when its model cut fails without exposing provider diagnostics", async () => {
		const logged: string[] = [];
		mock.method(console, "error", (...args: unknown[]) => logged.push(args.map(String).join(" ")));
		await store.create(await holdSignIn(thing, EXPIRED), context);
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
		await store.create(await holdSignIn(thing, EXPIRED), context);
		const pause = { started: Promise.withResolvers<string>(), release: Promise.withResolvers<void>() };
		test.state.pause = pause;
		const caller = withCancel(context);
		const first = assert.rejects(store.authorize({ provider: thing }, caller.context));
		try {
			assert.equal(await pause.started.promise, EXPIRED.refresh);
			caller.cancel(new Error("the caller went away"));
			await first;
			pause.release.resolve();
			// Observe the rotation before another authorization could perform a refresh of its own.
			await eventually(
				() => stored(thing, (value) => new TextDecoder().decode(value).includes("faux-refresh-1")),
				(rotated) => rotated,
			);
			assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "access-1");
			assert.equal(test.state.refreshes, 1);
		} finally {
			pause.release.resolve();
			await first;
		}
	});
});

describe("a new credential", () => {
	it("signs in again when the previous secret is missing but the vault works", async () => {
		await store.create(await holdSignIn(thing, EXPIRED), context);
		const before = tokenOf(thing);
		await (await s.host.get(Secrets, {}, context)).remove({ thing, token: before }, context);
		await assert.rejects(store.authorize({ provider: thing }, context), { code: "pi.providers.auth-failed" });
		assert.equal((await rowOf(thing))?.status, "signedIn");
		await store.replace(await holdSignIn(thing, WINNING_KEY), context);
		assert.notEqual(tokenOf(thing), before);
		assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, WINNER);
		assert.deepEqual((await rowOf(thing))?.models, ["fresh"]);
	});

	for (const failure of ["missing ciphertext", "unreadable ciphertext", "invalid credential"] as const) {
		it(`requires sign-in again for ${failure} and recovers with a new secret`, async () => {
			await store.create(await holdSignIn(thing, EXPIRED), context);
			const before = tokenOf(thing);
			if (failure === "missing ciphertext") {
				using db = new DatabaseSync(s.w.path);
				assert.equal(
					db
						.prepare('DELETE FROM "pi.secrets.encrypted-value-store:pi.secrets.encrypted-values" WHERE token = ?')
						.run(before).changes,
					1,
				);
			} else if (failure === "unreadable ciphertext") {
				corruptCredential(thing, before);
			} else {
				await (await s.host.get(Secrets, {}, context)).replace(
					{ thing, token: before, value: Uint8Array.of(0xff) },
					context,
				);
			}
			await assert.rejects(store.authorize({ provider: thing }, context), signInAgain);
			assert.equal((await rowOf(thing))?.status, "signInAgain");
			assert.equal(test.state.refreshes, 0);
			await store.replace(await holdSignIn(thing, WINNING_KEY), context);
			assert.notEqual(tokenOf(thing), before);
			assert.equal((await rowOf(thing))?.status, "signedIn");
			assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, WINNER);
			assert.deepEqual((await rowOf(thing))?.models, ["fresh"]);
			assert.deepEqual(credentialCounts(thing), ONE_CREDENTIAL);
		});
	}

	it("does not ask for a new sign-in when the vault is unavailable or its access is refused", async () => {
		await store.create(await holdSignIn(thing, EXPIRED), context);
		const vault = await s.host.get(OneThing, { kind: FileVaultKind.name }, context);
		const path = fileVaultKeyPath(dirname(s.w.path), vault.thing.value);
		for (const failure of ["missing", "access denied"] as const) {
			if (failure === "missing") await rename(path, `${path}.unavailable`);
			else await chmod(path, 0o644);
			try {
				await assert.rejects(store.authorize({ provider: thing }, context), { code: "pi.providers.auth-failed" });
				assert.equal((await rowOf(thing))?.status, "signedIn");
				assert.equal(storedProvider(s.w, thing)?.failedAt, 0);
				assert.equal(test.state.refreshes, 0);
			} finally {
				if (failure === "missing") await rename(`${path}.unavailable`, path);
				else await chmod(path, 0o600);
			}
		}
		assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "access-1");
	});

	it("releases the refresh lease when the selected credential becomes unreadable", async (t) => {
		await store.create(await holdSignIn(thing, EXPIRED), context);
		const token = tokenOf(thing);
		gateKeyRead(t, async () => {
			// The first read has its authentic row; the read under the lease sees the damaged one.
			corruptCredential(thing, token);
		});
		await assert.rejects(store.authorize({ provider: thing }, context), signInAgain);
		assert.equal(test.state.refreshes, 0);
		assert.equal((await rowOf(thing))?.status, "signInAgain");
		assert.equal(storedProvider(s.w, thing)?.holder, "");
	});

	it("does not mark a newer sign-in failed when an older credential is unreadable", async (t) => {
		await store.create(await holdSignIn(thing, EXPIRED), context);
		const again = await holdSignIn(thing, WINNING_KEY);
		corruptCredential(thing, tokenOf(thing));
		const reached = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		gateKeyRead(t, async () => {
			reached.resolve();
			await release.promise;
		});
		const stale = assert.rejects(store.authorize({ provider: thing }, context), { code: "pi.providers.auth-failed" });
		try {
			await reached.promise;
			await store.replace(again, context);
			release.resolve();
			await stale;
			assert.equal((await rowOf(thing))?.status, "signedIn");
			assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, WINNER);
		} finally {
			release.resolve();
			await stale;
		}
	});

	it("keeps credential and metadata together when two sign-ins finish in the opposite order: the later refused", async (t) => {
		await store.create(await holdSignIn(thing, EXPIRED), context);
		const firstSignIn = await holdSignIn(thing, WINNING_KEY);
		const secondSignIn = await holdSignIn(thing, { ...EXPIRED, expires: Date.now() + 3_600_000 });
		const reached = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		gateKeyRead(t, async () => {
			reached.resolve();
			await release.promise;
		});
		const first = store.replace(firstSignIn, context);
		try {
			await reached.promise;
			await store.replace(secondSignIn, context);
			const second = tokenOf(thing);
			assert.deepEqual((await rowOf(thing))?.models, ["large"]);
			assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, EXPIRED.access);
			release.resolve();
			// Its key source changed after it read it: a sign-in selects only over the key it saw.
			await assert.rejects(
				first,
				{ code: "pi.providers.changed-meanwhile" },
				"a sign-in over a key source that changed is refused",
			);
			assert.equal(tokenOf(thing), second);
			assert.deepEqual((await rowOf(thing))?.models, ["large"]);
			assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, EXPIRED.access);
			const bindings = s.w.rows("secrets").filter((row) => row.thing === thing);
			assert.equal(bindings.length, 1, "concurrent sign-ins retained a displaced secret");
			assert.equal(bindings[0]?.token, tokenOf(thing));
		} finally {
			release.resolve();
			await first.catch(() => undefined);
		}
	});

	for (const stage of ["new secret", "token switch"] as const) {
		for (const interruption of ["restart", "reload"] as const) {
			it(`${interruption} after the ${stage} commit keeps the selected credential and reconciles unused secrets`, async (t) => {
				const ann = await s.person("Ann");
				const provider = await s.make(ann, s.pi, Kind);
				const before = tokenOf(provider);
				const flow = flowOf(Kind);
				const credential = { ...EXPIRED, expires: Date.now() + 3_600_000, accountId: "faux-account" };
				const attempt = await s.host.root(async (ctx) => {
					const signIns = await ctx.get(CredentialSignIns, { person: ann.person });
					return signIns.hold({ flow, credential }, ctx);
				}, context);
				const caller = withCancel(context);
				const exec = DatabaseSync.prototype.exec;
				const gate = t.mock.method(DatabaseSync.prototype, "exec", function (this: DatabaseSync, sql: string) {
					exec.call(this, sql);
					if (sql !== "COMMIT") return;
					const bindings = s.w.rows("secrets").filter((row) => row.thing === provider && row.committed === 1);
					if (bindings.length !== 2 || (tokenOf(provider) === before) !== (stage === "new secret")) return;
					gate.mock.restore();
					caller.cancel(new Error("interrupted after commit"));
				});
				await assert.rejects(
					store.replace({ provider, providerType: TEST_OAUTH, person: ann.person, flow, attempt }, caller.context),
				);
				assert.deepEqual(credentialCounts(provider), { committed: 2, pending: 0, encrypted: 2 });
				if (interruption === "restart") {
					await s.w.crash(context);
					s = await s.restart();
				} else await s.w.reload("pi.providers", context);
				store = await s.host.get(ModelProviderStore, {}, context);
				const selected = stage === "token switch";
				assert.equal(tokenOf(provider) !== before, selected);
				assert.deepEqual((await rowOf(provider))?.models, [selected ? "large" : "fresh"]);
				assert.equal((await rowOf(provider))?.method, selected ? "oauth" : "api_key");
				assert.equal(
					(await store.authorize({ provider }, context)).auth.apiKey,
					selected ? EXPIRED.access : WINNER,
				);
				assert.deepEqual(credentialCounts(provider), ONE_CREDENTIAL, "activation retained an unused credential");
				if (selected) {
					const saved = await s.host.root(async (ctx) => {
						const secrets = await ctx.get(Secrets, {});
						return withSecret(
							secrets,
							{ thing: provider, token: tokenOf(provider) },
							(value) => JSON.parse(new TextDecoder().decode(value)),
							ctx,
						);
					}, context);
					assert.deepEqual(saved, credential, "the handoff preserved the provider's extra OAuth fields");
				}
				await s.things.remove({ workspace: s.pi, thing: provider }, context);
				await eventually(
					() => ({
						provider: storedProvider(s.w, provider) !== undefined,
						bindings: s.w.rows("secrets").filter((row) => row.thing === provider).length,
					}),
					(state) => !state.provider && state.bindings === 0,
				);
			});
		}
	}

	it("waits for a cancelled sign-in's queued promotion before admitting another sign-in", async (t) => {
		await store.create(await holdSignIn(thing, WINNING_KEY), context);
		const firstSignIn = await holdSignIn(thing, { ...EXPIRED, expires: Date.now() + 3_600_000 });
		const nextSignIn = await holdSignIn(thing, { type: "api_key", key: "faux-winner" });
		const queued = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		let armed = false;
		const promote = RecordWrites.prototype.commit;
		const promoteGate = t.mock.method(
			RecordWrites.prototype,
			"commit",
			async function (this: RecordWrites, ...args: Parameters<typeof promote>) {
				const result = await promote.apply(this, args);
				if (result.kind === "committed") {
					armed = true;
					promoteGate.mock.restore();
				}
				return result;
			},
		);
		// Use the public SQLite adapter, including in mutation copies without Chord source files.
		const adapter = await openNodeSqliteDatabase(":memory:");
		const sqlite = Object.getPrototypeOf(adapter) as typeof adapter;
		await adapter.close();
		const transaction = sqlite.transaction;
		const commitGate = t.mock.method(
			sqlite,
			"transaction",
			async function (this: typeof adapter, ...args: Parameters<typeof transaction>) {
				if (armed) {
					commitGate.mock.restore();
					// Pause the real promotion after its abort check, before SQLite begins the transaction.
					queued.resolve();
					await release.promise;
				}
				return transaction.apply(this, args);
			},
		);
		const caller = withCancel(context);
		const refused = assert.rejects(store.replace(firstSignIn, caller.context));
		void refused.catch(() => {});
		let reloading: Promise<void> | undefined;
		let competing: Promise<unknown> | undefined;
		try {
			await queued.promise;
			assert.deepEqual(credentialCounts(thing), { committed: 1, pending: 1, encrypted: 2 });
			caller.cancel(new Error("the caller went away"));
			await refused;

			// Observe the successor's pending Things call, or its readiness if it missed the barrier.
			let recorder: InMemoryTelemetryContext | undefined;
			const startSpan = InMemoryTelemetryContext.prototype.startSpan;
			t.mock.method(
				InMemoryTelemetryContext.prototype,
				"startSpan",
				function (this: InMemoryTelemetryContext, ...args: Parameters<typeof startSpan>) {
					if (args[0].name === "chord.activate" && args[0].attributes?.type === ModelProviderStore.name)
						recorder = this;
					return startSpan.apply(this, args);
				},
			);
			const starting = until(store.state, (state) => state.kind !== "live", context);
			reloading = s.w.reload("pi.providers", context);
			void reloading.catch(() => {});
			await Promise.race([starting, reloading]);
			const getting = s.host.get(ModelProviderStore, {}, context);
			void getting.catch(() => {});
			await eventually(
				() =>
					store.state.value.kind === "live" ||
					recorder
						?.getSpans()
						.some(
							(span) =>
								span.name === "chord.method" &&
								!span.settled &&
								span.attributes.type === THINGS_STORE &&
								span.attributes.member === "pendingRecord",
						),
				Boolean,
			);
			competing = store.replace(nextSignIn, context);
			void competing.catch(() => {});
			release.resolve();
			await reloading;
			const next = await getting;
			await (await s.host.get(ThingRecords, {}, context)).pending({ owner: SECRETS_OWNER }, context);
			await competing;
			assert.equal((await next.authorize({ provider: thing }, context)).auth.apiKey, "faux-winner");
			assert.deepEqual(credentialCounts(thing), ONE_CREDENTIAL, "activation missed a queued credential promotion");
		} finally {
			caller.cancel();
			release.resolve();
			await Promise.allSettled([refused, reloading, competing]);
		}
	});

	it("does not promote an old sign-in whose key delivery was pending at reload", async (t) => {
		await store.create(await holdSignIn(thing, WINNING_KEY), context);
		const firstSignIn = await holdSignIn(thing, EXPIRED);
		const nextSignIn = await holdSignIn(thing, { type: "api_key", key: "faux-winner" });
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		gateKeyRead(t, async () => {
			entered.resolve();
			await release.promise;
		});
		const caller = withCancel(context);
		const refused = assert.rejects(store.replace(firstSignIn, caller.context));
		void refused.catch(() => {});
		try {
			await entered.promise;
			assert.deepEqual(credentialCounts(thing), { committed: 1, pending: 1, encrypted: 1 });
			caller.cancel(new Error("the caller went away"));
			await refused;
			await s.w.reload("pi.providers", context);
			const next = await s.host.get(ModelProviderStore, {}, context);
			await next.replace(nextSignIn, context);
			release.resolve();
			await eventually(
				() => credentialCounts(thing),
				({ pending }) => pending === 0,
			);
			assert.deepEqual(credentialCounts(thing), ONE_CREDENTIAL);
			assert.equal((await next.authorize({ provider: thing }, context)).auth.apiKey, "faux-winner");
		} finally {
			caller.cancel();
			release.resolve();
			await refused;
		}
	});

	it("reconciles every page without the vault key and leaves another Thing's secrets alone", async () => {
		const secrets = await s.host.get(Secrets, {}, context);
		const another = await s.thing();
		await secrets.put({ thing: another, value: Uint8Array.of(1) }, context);
		await store.create(await holdSignIn(thing, WINNING_KEY), context);
		for (let i = 0; i < 52; i++) await secrets.put({ thing, value: Uint8Array.of(2) }, context);
		const vault = await s.host.get(OneThing, { kind: FileVaultKind.name }, context);
		const path = fileVaultKeyPath(dirname(s.w.path), vault.thing.value);
		await rename(path, `${path}.unavailable`);
		try {
			s = await s.restart();
			store = await s.host.get(ModelProviderStore, {}, context);
			assert.deepEqual(credentialCounts(thing), ONE_CREDENTIAL, "activation skipped unused credentials in a page");
			assert.deepEqual(credentialCounts(another), ONE_CREDENTIAL, "activation removed another Thing's secret");
		} finally {
			await rename(`${path}.unavailable`, path);
		}
		assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, WINNER);
	});

	it("accepts no workspace selector", async () => {
		const signIn = await holdSignIn(thing, EXPIRED);
		const withWorkspace = { ...signIn, workspace: s.pi };
		await assert.rejects(store.create(withWorkspace, context), /workspace: unknown field/);
		assert.equal(await rowOf(thing), undefined);
	});

	it("cuts models to the account's when the credential is written", async () => {
		await store.create(await holdSignIn(thing, EXPIRED), context);
		assert.deepEqual((await rowOf(thing))?.models, ["small"]);
	});

	it("bounds serialized UTF-8 bytes and leaves the existing credential unchanged", async () => {
		await store.create(await holdSignIn(thing, EXPIRED), context);
		const original = tokenOf(thing);
		const again = await holdSignIn(thing, { type: "api_key", key: "é".repeat(MAX_SECRET_VALUE_BYTES / 2) });
		await assert.rejects(store.replace(again, context), {
			code: "invalid",
			message: "auth: the credential is too large",
		});
		assert.equal(tokenOf(thing), original);
		assert.deepEqual((await rowOf(thing))?.models, ["small"]);
	});
});

describe("a login following an environment variable", () => {
	/** The lines the store logged. */
	let logged: string[];

	beforeEach(() => {
		logged = [];
		mock.method(console, "info", (line: string) => logged.push(line));
	});

	/** The variables the rows following one follow now, each once (`rows.following`). */
	const variablesNow = async () => [
		...new Set(
			(await store.rows.following.page({}, 100, context)).items.flatMap(({ source }) =>
				source.kind === "env" ? [source.variable] : [],
			),
		),
	];

	/** Hands `key` as `variable`'s new value: whether a login took it. */
	const keyChanged = async (variable: string, key: string) =>
		(await store.keyChanged({ variable, key }, context)).changed;

	/** The key Secrets holds for `provider` now. */
	const keyOf = (provider: ProviderId) =>
		stored(provider, (value) => (JSON.parse(new TextDecoder().decode(value)) as { key?: string }).key);

	/** Makes `provider` a login following `TEST_KEY`, holding `key`. */
	const following = async (provider: ProviderId, key = "sk-env-1") =>
		store.create(
			await holdSignIn(provider, { type: "api_key", key }, { kind: "env", variable: "TEST_KEY" }),
			context,
		);

	it("keeps pi-ai's API key and its variable as the row's source; the variables answer it", async () => {
		await following(thing);
		assert.deepEqual(await stored(thing, (value) => JSON.parse(new TextDecoder().decode(value))), {
			type: "api_key",
			key: "sk-env-1",
		});
		assert.deepEqual((await rowOf(thing))?.source, { kind: "env", variable: "TEST_KEY" });
		assert.deepEqual(await variablesNow(), ["TEST_KEY"]);
		assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "sk-env-1");
	});

	it("takes a variable's new key in a new secret, never over the old one, logging the variable's name only", async () => {
		await following(thing);
		const token = tokenOf(thing);
		assert.equal(await keyChanged("TEST_KEY", "sk-env-2"), true);
		assert.equal(await keyOf(thing), "sk-env-2");
		assert.notEqual(tokenOf(thing), token, "a new secret, selected under the old token");
		assert.deepEqual(credentialCounts(thing), ONE_CREDENTIAL, "the old one removed");
		assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "sk-env-2");
		assert.ok(logged.some((line) => line.endsWith("providers: TEST_KEY changed")));
		assert.equal(logged.join("\n").includes("sk-env"), false, "no key logged");
	});

	it("changes nothing for the key it holds already, or another variable's", async () => {
		await following(thing);
		const token = tokenOf(thing);
		assert.equal(await keyChanged("TEST_KEY", "sk-env-1"), false);
		assert.equal(await keyChanged("OTHER_KEY", "sk-other"), false);
		assert.equal(await keyOf(thing), "sk-env-1");
		assert.equal(tokenOf(thing), token);
		assert.deepEqual(logged, []);
	});

	it("refuses an empty variable, the column of a key used as stored: typed and OAuth logins keep their credentials", async () => {
		const typed = await s.thing();
		await store.create(await holdSignIn(typed, { type: "api_key", key: "typed" }), context);
		await store.create(await holdSignIn(thing, EXPIRED), context);
		const tokens = [tokenOf(typed), tokenOf(thing)];
		await assert.rejects(store.keyChanged({ variable: "", key: "sk-everyone" }, context), { code: "invalid" });
		assert.equal(await keyOf(typed), "typed");
		assert.deepEqual(
			await stored(thing, (value) => JSON.parse(new TextDecoder().decode(value))),
			EXPIRED,
			"the OAuth login's credential untouched",
		);
		assert.deepEqual([tokenOf(typed), tokenOf(thing)], tokens);
		await assert.rejects(holdSignIn(thing, { type: "api_key", key: "sk" }, { kind: "env", variable: "" }), {
			code: "invalid",
		});
	});

	it("follows no more once a sign-in again with a typed key replaces it", async () => {
		await following(thing);
		await store.replace(await holdSignIn(thing, { type: "api_key", key: "typed" }), context);
		assert.deepEqual((await rowOf(thing))?.source, { kind: "stored" });
		assert.deepEqual(await variablesNow(), []);
		assert.equal(await keyChanged("TEST_KEY", "sk-env-2"), false);
		assert.equal(await keyOf(thing), "typed", "the typed key stays");
	});

	for (const failure of ["missing ciphertext", "unreadable ciphertext"] as const) {
		it(`takes the variable's key with a new secret when the stored one is a ${failure} (a restored Pi's)`, async () => {
			await following(thing);
			const before = tokenOf(thing);
			if (failure === "missing ciphertext") {
				using db = new DatabaseSync(s.w.path);
				db.prepare(
					'DELETE FROM "pi.secrets.encrypted-value-store:pi.secrets.encrypted-values" WHERE token = ?',
				).run(before);
			} else {
				corruptCredential(thing, before);
			}
			await assert.rejects(store.authorize({ provider: thing }, context), signInAgain);
			assert.equal((await rowOf(thing))?.status, "signInAgain");
			assert.equal(await keyChanged("TEST_KEY", "sk-env-1"), true);
			assert.notEqual(tokenOf(thing), before, "a new secret");
			assert.equal((await rowOf(thing))?.status, "signedIn", "working again");
			assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "sk-env-1");
			assert.deepEqual(credentialCounts(thing), ONE_CREDENTIAL);
			assert.equal(logged.join("\n").includes("sk-env"), false, "no key logged");
		});
	}

	it("keeps a sign-in again made while it compared the key: the new secret is selected under the old token only", async (t) => {
		await following(thing);
		const again = await holdSignIn(thing, { type: "api_key", key: "typed" });
		// The variable's key is about to be compared when the sign-in again lands.
		gateKeyRead(t, async () => {
			await store.replace(again, context);
		});
		assert.equal(await keyChanged("TEST_KEY", "sk-env-2"), false, "the variable's key replaced nothing");
		assert.equal(await keyOf(thing), "typed", "the sign-in again's key stays");
		assert.deepEqual((await rowOf(thing))?.source, { kind: "stored" });
		assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "typed");
		assert.deepEqual(credentialCounts(thing), ONE_CREDENTIAL, "the losing secret removed");
	});

	it("answers each variable once, for every login following it", async () => {
		const second = await s.thing();
		await following(thing);
		await following(second);
		assert.deepEqual(await variablesNow(), ["TEST_KEY"]);
		assert.equal(await keyChanged("TEST_KEY", "sk-env-2"), true);
		assert.deepEqual([await keyOf(thing), await keyOf(second)], ["sk-env-2", "sk-env-2"]);
	});
});

describe("an old store", () => {
	/** Version 1's store: an object of the store's own name writing its table at version 1. */
	const OldStore = providersPlugin.local("model-providers", {
		version: 4,
		params: {},
		members: { put: method(obj({ provider: ProviderId, providerType: ProviderTypeId, token: str() })) },
	});

	it("reads the rows version 1 wrote with their credential's source as stored", async () => {
		const root = await mkdtemp(join(tmpdir(), "p4-providers-old-"));
		await mkdir(join(root, "data"), { recursive: true });
		const old = await world(
			context,
			[
				{
					name: "pi.providers",
					facet: defineFacet((host) =>
						host.serve(OldStore, (_params, self) => {
							const rows = self.table(RowsV1);
							return {
								put: (row, ctx) =>
									self.tx((tx) => {
										tx.put(rows, { ...row, method: "api_key", failedAt: NO_TIME, models: null, holder: "" });
										return null;
									}, ctx),
							};
						}),
					),
				},
			],
			{ at: join(root, "data", "store.sqlite") },
		);
		const provider = ids.thing("old", ModelProviderV2);
		await (await old.host.get(OldStore, {}, context)).put(
			{ provider, providerType: TEST_OAUTH, token: "t" },
			context,
		);
		await old.stop(context);
		const opened = await providersServerIn(root);
		try {
			const read = await opened.host.get(ModelProviderStore, {}, context);
			const row = (await read.rows.one.page({ provider }, 1, context)).items[0];
			assert.deepEqual(row?.source, { kind: "stored" });
			assert.equal(row?.method, "api_key");
		} finally {
			await opened.close();
		}
	});

	/** Version 3's store: an object of the store's own name writing its table at version 3. */
	const OldStoreV3 = providersPlugin.local("model-providers", {
		version: 8,
		params: {},
		members: {
			put: method(
				obj({ provider: ProviderId, providerType: ProviderTypeId, token: str(), linked: bool(), signIn: str() }),
			),
		},
	});

	it("drops the rows version 3 kept that were no login: linked providers and the Radius plugin's credential", async () => {
		const root = await mkdtemp(join(tmpdir(), "p4-providers-old-"));
		await mkdir(join(root, "data"), { recursive: true });
		const old = await world(
			context,
			[
				{
					name: "pi.providers",
					facet: defineFacet((host) =>
						host.serve(OldStoreV3, (_params, self) => {
							const rows = self.table(RowsV3);
							return {
								put: (row, ctx) =>
									self.tx((tx) => {
										tx.put(rows, {
											...row,
											method: "oauth",
											failedAt: NO_TIME,
											models: null,
											holder: "",
											variable: "",
										});
										return null;
									}, ctx),
							};
						}),
					),
				},
			],
			{ at: join(root, "data", "store.sqlite") },
		);
		const login = ids.thing("login", ModelProviderV2);
		const linked = ids.thing("linked", ModelProviderV2);
		// The Radius plugin's credential was keyed by the Radius thing's id.
		const radius = ids.thing("radius-account", ModelProviderV2);
		const RADIUS = own.providerType("radius");
		const store = await old.host.get(OldStoreV3, {}, context);
		await store.put({ provider: login, providerType: TEST_OAUTH, token: "t", linked: false, signIn: "" }, context);
		await store.put({ provider: linked, providerType: RADIUS, token: "", linked: true, signIn: "" }, context);
		await store.put({ provider: radius, providerType: RADIUS, token: "r", linked: false, signIn: "s" }, context);
		await old.stop(context);
		const opened = await providersServerIn(root);
		try {
			const read = await opened.host.get(ModelProviderStore, {}, context);
			const one = async (provider: ProviderId) => (await read.rows.one.page({ provider }, 1, context)).items[0];
			assert.deepEqual(await one(login), {
				provider: login,
				providerType: TEST_OAUTH,
				method: "oauth",
				status: "signedIn",
				models: null,
				source: { kind: "stored" },
				// Version 4's rows have pi's defaults.
				promptCache: DEFAULT_PROMPT_CACHE,
				// Version 5's rows take their key from Secrets, signed in for the default route.
				keyFrom: "secret",
				keyVariables: [],
				keyCommand: false,
			});
			assert.equal(storedProvider(opened.w, login)?.token, "t", "a login keeps its credential");
			assert.equal(await one(linked), undefined, "a linked provider's row goes");
			assert.equal(await one(radius), undefined, "the Radius plugin's credential goes");
			assert.equal(storedProvider(opened.w, radius), undefined);
		} finally {
			await opened.close();
		}
	});

	/** Version 4's store: an object of the store's own name writing its table at version 4. */
	const OldStoreV4 = providersPlugin.local("model-providers", {
		version: 9,
		params: {},
		members: { put: method(obj({ provider: ProviderId, providerType: ProviderTypeId, token: str() })) },
	});

	it("gives the rows version 4 wrote pi's prompt cache defaults, and keeps settings changed after across a restart", async () => {
		const root = await mkdtemp(join(tmpdir(), "p4-providers-old-"));
		await mkdir(join(root, "data"), { recursive: true });
		const old = await world(
			context,
			[
				{
					name: "pi.providers",
					facet: defineFacet((host) =>
						host.serve(OldStoreV4, (_params, self) => {
							const rows = self.table(RowsV4);
							return {
								put: (row, ctx) =>
									self.tx((tx) => {
										const kept = { method: "api_key", failedAt: NO_TIME, models: null, holder: "" } as const;
										tx.put(rows, { ...row, ...kept, variable: "FOO" });
										return null;
									}, ctx),
							};
						}),
					),
				},
			],
			{ at: join(root, "data", "store.sqlite") },
		);
		const provider = ids.thing("old", ModelProviderV2);
		await (await old.host.get(OldStoreV4, {}, context)).put(
			{ provider, providerType: own.providerType("anthropic"), token: "t" },
			context,
		);
		await old.stop(context);
		let opened = await providersServerIn(root);
		try {
			const one = async (server: typeof opened) =>
				(await (await server.host.get(ModelProviderStore, {}, context)).rows.one.page({ provider }, 1, context))
					.items[0];
			const row = await one(opened);
			assert.deepEqual(row?.promptCache, DEFAULT_PROMPT_CACHE);
			assert.deepEqual(row?.source, { kind: "env", variable: "FOO" });
			assert.equal(storedProvider(opened.w, provider)?.token, "t", "the login keeps its credential");
			const store = await opened.host.get(ModelProviderStore, {}, context);
			await store.setPromptCache({ provider, change: { retention: "long", warm: false } }, context);
			opened = await opened.restart();
			assert.deepEqual((await one(opened))?.promptCache, { retention: "long", warm: false });
		} finally {
			await opened.close();
		}
	});

	/** Version 5's store: an object of the store's own name writing its table at version 5. */
	const OldStoreV5 = providersPlugin.local("model-providers", {
		version: 12,
		params: {},
		members: { put: method(obj({ provider: ProviderId, providerType: ProviderTypeId, token: str() })) },
	});

	it("reads the rows version 5 wrote as keys from Secrets for the default route, their settings and variable kept", async () => {
		const root = await mkdtemp(join(tmpdir(), "p4-providers-old-"));
		await mkdir(join(root, "data"), { recursive: true });
		const old = await world(
			context,
			[
				{
					name: "pi.providers",
					facet: defineFacet((host) =>
						host.serve(OldStoreV5, (_params, self) => {
							const rows = self.table(RowsV5);
							return {
								put: (row, ctx) =>
									self.tx((tx) => {
										const kept = { method: "api_key", failedAt: NO_TIME, models: null, holder: "" } as const;
										tx.put(rows, { ...row, ...kept, variable: "FOO", longCache: true, warmCache: false });
										return null;
									}, ctx),
							};
						}),
					),
				},
			],
			{ at: join(root, "data", "store.sqlite") },
		);
		const provider = ids.thing("old", ModelProviderV2);
		await (await old.host.get(OldStoreV5, {}, context)).put(
			{ provider, providerType: own.providerType("anthropic"), token: "t" },
			context,
		);
		await old.stop(context);
		const opened = await providersServerIn(root);
		try {
			const read = await opened.host.get(ModelProviderStore, {}, context);
			const row = (await read.rows.one.page({ provider }, 1, context)).items[0];
			assert.deepEqual(row, {
				provider,
				providerType: own.providerType("anthropic"),
				method: "api_key",
				status: "signedIn",
				models: null,
				source: { kind: "env", variable: "FOO" },
				promptCache: { retention: "long", warm: false },
				keyFrom: "secret",
				keyVariables: [],
				keyCommand: false,
			});
			assert.equal(storedProvider(opened.w, provider)?.token, "t", "the login keeps its credential");
			assert.equal((await read.configs.one.page({ provider }, 1, context)).items.length, 0, "no configuration");
		} finally {
			await opened.close();
		}
	});
});
