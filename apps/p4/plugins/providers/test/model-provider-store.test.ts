// The model providers' store (`model-provider-store.ts`, p3's store cases carried): one refresh at a time per model
// provider (two requests of an expired token refresh once and both get the rotated one); a rotated token is stored
// over the version it read; a failed refresh refuses at once for two minutes (status `signInAgain`), then one request
// tries again; no provider text reaches the log; the account's model ids are cut at a credential write.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context, type Provider, type Reference, withCancel } from "@earendil-works/p4/v1";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { eventually } from "../../../test/until.ts";
import { ModelProviderStore } from "../contract.server.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

/** An OAuth provider whose refresh the case scripts: each refresh's outcome, counted. */
function oauthProvider() {
	const faux = fauxProvider({ provider: "test-oauth", models: [{ id: "small" }, { id: "large" }] });
	const state = { refreshes: 0, fail: false };
	const provider: Provider = {
		...faux.provider,
		auth: {
			oauth: {
				name: "Test OAuth",
				login: async () => ({ type: "oauth", access: "a0", refresh: "r0", expires: Date.now() + 3_600_000 }),
				refresh: async (credential) => {
					state.refreshes++;
					// Slow enough for a second request to come while it runs.
					await new Promise((resolve) => setTimeout(resolve, 20));
					if (state.fail) throw new Error("the provider said: secret-text");
					return {
						...credential,
						access: `a${state.refreshes}`,
						refresh: `r${state.refreshes}`,
						expires: Date.now() + 3_600_000,
					};
				},
				toAuth: async (credential) => ({ apiKey: credential.access }),
			},
		},
		// An account with the small model only (as Copilot's cut by plan).
		filterModels: (models) => models.filter(({ id }) => id === "small"),
	};
	return { provider, state };
}

let s: ProvidersServer;
let store: Reference<typeof ModelProviderStore>;
let test: ReturnType<typeof oauthProvider>;

beforeEach(async () => {
	test = oauthProvider();
	s = await providersServer([{ flow: "test.oauth", provider: test.provider }]);
	store = await s.host.get(ModelProviderStore, {}, context);
});

afterEach(async () => {
	mock.restoreAll();
	await s.close();
});

/** An OAuth credential that expired a while ago. */
const EXPIRED = { type: "oauth", access: "old", refresh: "r-old", expires: 1 } as const;

/** The refusal of a model provider that needs a sign-in again. */
const signInAgain = (error: { readonly code?: unknown }) => error.code === "providers.signInAgain";

/** The row's status and model ids now. */
const rowOf = async (thing: string) => (await store.rows.one.page({ thing }, 1, context)).items[0];

describe("refreshing", () => {
	it("refreshes an expired token once for two requests at once; both get the rotated one, which is stored", async () => {
		await store.create({ thing: "t1", provider: "test-oauth", credential: EXPIRED }, context);
		const [one, two] = await Promise.all([
			store.authorize({ thing: "t1" }, context),
			store.authorize({ thing: "t1" }, context),
		]);
		assert.equal(test.state.refreshes, 1);
		assert.deepEqual([one.auth.apiKey, two.auth.apiKey], ["a1", "a1"]);
		// The stored one: a later request needs no refresh.
		assert.equal((await store.authorize({ thing: "t1" }, context)).auth.apiKey, "a1");
		assert.equal(test.state.refreshes, 1);
	});

	it("refuses at once for two minutes after a failed refresh, logging no provider text; then one request tries again", async () => {
		const logged: string[] = [];
		mock.method(console, "error", (...args: unknown[]) => logged.push(args.map(String).join(" ")));
		await store.create({ thing: "t1", provider: "test-oauth", credential: EXPIRED }, context);
		test.state.fail = true;
		await assert.rejects(store.authorize({ thing: "t1" }, context), signInAgain);
		assert.equal((await rowOf("t1"))?.status, "signInAgain");
		await assert.rejects(store.authorize({ thing: "t1" }, context), signInAgain);
		assert.equal(test.state.refreshes, 1);
		assert.ok(logged.length > 0 && logged.every((line) => !line.includes("secret-text")));
		test.state.fail = false;
		const now = Date.now();
		mock.method(Date, "now", () => now + 2 * 60_000 + 1);
		assert.equal((await store.authorize({ thing: "t1" }, context)).auth.apiKey, "a2");
		assert.equal((await rowOf("t1"))?.status, "signedIn");
	});
});

describe("a refresh whose caller went away", () => {
	it("keeps the token its provider rotated", async () => {
		await store.create({ thing: "t1", provider: "test-oauth", credential: EXPIRED }, context);
		const caller = withCancel(context);
		const first = store.authorize({ thing: "t1" }, caller.context).catch(() => undefined);
		caller.cancel(new Error("the caller went away"));
		await first;
		// The refresh it started still ran and stored its rotation (written under a context nothing ends).
		await eventually(
			() => store.authorize({ thing: "t1" }, context),
			(auth) => auth.auth.apiKey === "a1",
		);
		assert.equal(test.state.refreshes, 1);
	});
});

describe("the account's models", () => {
	it("are cut to the account's at a credential write", async () => {
		await store.create({ thing: "t1", provider: "test-oauth", credential: EXPIRED }, context);
		assert.deepEqual((await rowOf("t1"))?.models, ["small"]);
	});
});
