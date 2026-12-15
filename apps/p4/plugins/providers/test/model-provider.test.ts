// A built-in model provider kind on the server (`model-provider.ts`; target §7, §15): made by a person with their own
// finished sign-in of the kind's flow, adopted once (another flow's refused, another person's finds nothing); its
// `info` for everyone let in (provider, its name, how it signed in, status, whether its models can be listed) and its
// `models` list, never the credential; `authorize` only for agents with Use (a person and an agent without Use lack
// it); `signInAgain` only with Manage (at Admin: its maker and the owner). Providers persists the Secrets token instead
// of the credential; deleting the thing clears provider metadata before Things runs generic Secrets cleanup. A sign-in
// server code held with a source (an environment variable its key follows) makes a login with that `source`, followed;
// the maker's sign-in again makes it stored; while the variable is not followed (the store's `notFollowed`) its source
// says so and the login keeps its key. A holder of version 1 of the interface (a page from before) reads its info with
// no models.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type P4Principal,
	type PersonId,
	type Reference,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { thingServer } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { Secrets, withSecret } from "@earendil-works/p4/v1/server/secrets";
import { ids, refused, within } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { BUILT_IN_MODEL_PROVIDERS, ModelProviderV2, type ModelProviderV4, type ProviderId } from "../contract.ts";
import { ModelProviderStore } from "../own.server.ts";
import { providersPlugin } from "../plugin.ts";
import { own } from "./own-ids.ts";
import { holdProviderSignIn, type ProvidersServer, providersServer, storedProvider } from "./server-world.ts";

/** The Anthropic kind (an API key or OAuth). */
const Anthropic = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "pi.providers.anthropic")!;
const OpenAI = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "pi.providers.openai")!;
const RefusedProvider = providersPlugin.thing("test-refused", { version: 1, ticks: {} });

let s: ProvidersServer;

beforeEach(async () => {
	s = await providersServer();
});

afterEach(() => s.close());

/** Runs `fn` with `principal`'s model provider `thing` held in `workspace`, as the interface's contract. */
const holding = <T>(
	principal: P4Principal,
	workspace: WorkspaceId,
	thing: ProviderId,
	fn: (ref: Reference<typeof ModelProviderV4.contract>) => Promise<T>,
) =>
	s.host.root(
		async (ctx) => fn(await ctx.get(Anthropic.contract, { workspace, thing }, { readyTimeout: 2000 })),
		context,
		{ principal },
	);

/** Who writes the cases' rows. */
const BY_MAKER = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

describe("making a model provider", () => {
	it("adopts the maker's sign-in and persists a Secrets token instead of the credential", async () => {
		const ann = await s.person("Ann");
		const marker = "sk-faux-provider-plaintext-not-in-sqlite";
		const attempt = await s.signIn(ann, flowOf(Anthropic), "api_key", marker);
		const made = await s.things.make(
			{
				kind: Anthropic.name,
				name: "Anna's work key",
				workspace: s.pi,
				input: { attempt },
				by: { kind: "person", person: ann.person },
			},
			context,
		);
		const thing = ids.thing(made, Anthropic);
		const stored = storedProvider(s.w, thing);
		assert.ok(stored !== undefined && !Object.hasOwn(stored, "credential"));
		const token = stored.token;
		assert.ok(typeof token === "string" && token.length > 0 && token !== marker);
		assert.equal(Object.hasOwn(stored, "revision"), false);
		assert.equal(
			await withSecret(
				await s.host.get(Secrets, {}, context),
				{ thing, token },
				(value) => new TextDecoder().decode(value).includes(marker),
				context,
			),
			true,
		);
		assert.ok(s.w.rows("secrets").some((secret) => secret.thing === thing && secret.token === token));

		const { info, models } = await holding(ann, s.pi, thing, async (ref) => {
			const watch = await ref.models.watch(context);
			const read = { info: ref.info.value, models: watch.value.rows };
			await watch.stop();
			return read;
		});
		assert.equal(info.providerType, "anthropic");
		assert.equal(info.providerName, "Anthropic");
		assert.equal(info.method, "api_key");
		assert.equal(info.status, "signedIn");
		assert.ok(models.length > 0);
		for (const shown of [info, models])
			assert.ok(!JSON.stringify(shown).includes(marker) && !JSON.stringify(shown).includes(token));
		const provider = await s.host.get(ModelProviderStore, {}, context);
		const visible = (await provider.rows.one.page({ provider: thing }, 1, context)).items[0]!;
		assert.deepEqual(Object.keys(visible).sort(), [
			"keyCommand",
			"keyFrom",
			"keyVariables",
			"method",
			"models",
			"promptCache",
			"provider",
			"providerType",
			"source",
			"status",
		]);
		assert.deepEqual(visible.source, { kind: "stored" }, "a typed key is used as stored");
		for (const path of [s.w.path, `${s.w.path}-wal`]) {
			assert.equal((await readFile(path)).indexOf(Buffer.from(marker)), -1, "provider plaintext reached SQLite");
		}
	});

	it("refuses used, foreign and wrong-flow attempts, leaving a wrong-flow attempt usable", async () => {
		const ann = await s.person("Ann");
		const bob = await s.person("Bob");
		const attempt = await s.signIn(ann, flowOf(Anthropic), "api_key");
		const make = (by: PersonId, kind = Anthropic.name, input: Record<string, string> = { attempt }) =>
			s.things.make({ kind, name: "M", workspace: s.pi, input, by: { kind: "person", person: by } }, context);
		await refused(make(ann.person, Anthropic.name, { attempt, credential: "not make input" }), "invalid");
		await refused(make(bob.person), "invalid", "noAttempt");
		await make(ann.person);
		await refused(make(ann.person), "invalid", "noAttempt");
		const openai = await s.signIn(ann, flowOf(OpenAI), "api_key");
		await refused(make(ann.person, Anthropic.name, { attempt: openai }), "invalid", "noAttempt");
		await make(ann.person, OpenAI.name, { attempt: openai });
	});

	it("cleans provider metadata and its secret when the Thing commit is refused", async () => {
		const entered = Promise.withResolvers<ThingId>();
		const release = Promise.withResolvers<void>();
		await s.close();
		s = await providersServer(
			[],
			[
				{
					name: "test-refused-provider",
					facet: defineFacet((host) =>
						thingServer(host, RefusedProvider, {
							implement: () => ({}),
							making: async ({ thing }, ctx) => {
								const store = await ctx.get(ModelProviderStore, {});
								// The store keys its rows by any thing's id: this kind's thing stands for a model provider.
								const signIn = await holdProviderSignIn(
									s.host,
									{
										provider: ids.thing(thing, ModelProviderV2),
										providerType: own.providerType("anthropic"),
										flow: flowOf(Anthropic),
										credential: { type: "api_key", key: "sk-faux-refused" },
									},
									ctx,
								);
								await store.create(signIn, ctx);
								entered.resolve(thing);
								await release.promise;
							},
							deleted: async (thing, ctx) => {
								const store = await ctx.get(ModelProviderStore, {});
								await store.remove({ provider: ids.thing(thing, ModelProviderV2) }, ctx);
							},
						}),
					),
				},
			],
		);
		const workspace = await s.workspace("Refused");
		const making = s.things.make(
			{
				kind: RefusedProvider.name,
				name: "Refused",
				workspace,
				input: {},
				by: { kind: "plugin", plugin: ids.plugin("test.maker") },
			},
			context,
		);
		const thing = ids.thing(await entered.promise, ModelProviderV2);
		try {
			await s.things.setArchived({ parent: s.pi, workspace: workspace, archived: true }, context);
			release.resolve();
			await assert.rejects(making);
		} finally {
			release.resolve();
			await Promise.allSettled([making]);
		}
		await eventually(
			() => ({
				metadata: storedProvider(s.w, thing),
				secret: s.w.rows("secrets").some((row) => row.thing === thing),
			}),
			(state) => state.metadata === undefined && !state.secret,
		);
	});
});

describe("ticks", () => {
	it("refuses a Thing-bound attempt both for Make and for the bound provider's Manage", async () => {
		const ann = await s.person("Ann");
		const workspace = await s.workspace("s1");
		const thing = await s.make(ann, workspace, Anthropic);
		const flow = flowOf(Anthropic);
		const sign = await s.host.get(CredentialSignIns, { person: ann.person }, context);
		try {
			const attempt = await sign.start({ flow, method: "api_key", thing }, context);
			const asked = await until(
				sign.attempt,
				(value) => value?.attempt === attempt && value.status === "working" && value.prompt !== null,
				within("the bound attempt's prompt", context),
			);
			assert.ok(asked?.status === "working" && asked.prompt !== null);
			await sign.answer({ prompt: asked.prompt.prompt, value: "sk-bound" }, context);
			await until(
				sign.attempt,
				(value) => value?.attempt === attempt && value.status === "done",
				within("the bound attempt finishes", context),
			);
			await refused(
				s.things.make(
					{
						kind: Anthropic.name,
						name: "Another",
						workspace,
						input: { attempt },
						by: { kind: "person", person: ann.person },
					},
					context,
				),
				"invalid",
				"noAttempt",
			);
			await refused(
				holding(ann, workspace, thing, (ref) => ref.signInAgain!({ attempt }, context)),
				"invalid",
				"noAttempt",
			);
			assert.equal((await sign.adopt({ attempt, flow, thing }, context)).thing, thing);
		} finally {
			sign.release();
		}
	});

	it("gives authorize to agents with Use only: a person lacks it, a withheld Use takes it", async () => {
		const ann = await s.person("Ann");
		const ws = await s.workspace("s1");
		const thing = await s.make(ann, ws, Anthropic);
		const agent: P4Principal = { kind: "worker", session: ws };
		const auth = await holding(agent, ws, thing, async (ref) => ref.authorize!({}, context));
		assert.equal(auth.auth.apiKey, "sk-test");
		await holding(ann, ws, thing, async (ref) => assert.equal(ref.authorize, undefined));
		// The agents' None row on it, where it lives: no Use.
		await s.things.setRole(
			{
				workspace: ws,
				thing: thing,
				party: { kind: "agent", session: ws },
				role: "none",
				source: BY_MAKER,
				by: BY_MAKER,
			},
			context,
		);
		await refused(
			holding(agent, ws, thing, async (ref) => ref.authorize!({}, context)),
			"forbidden",
		);
	});

	it("gives signInAgain to the maker and selects a new secret", async () => {
		const ann = await s.person("Ann");
		const bob = await s.person("Bob");
		const ws = await s.workspace("s1");
		const thing = await s.make(ann, ws, Anthropic);
		// Bob, present but not its Admin, reads it (Read, Viewer) and may not sign it in again (Manage: its maker's).
		await holding(bob, ws, thing, async (ref) => {
			assert.ok(ref.info.value !== undefined);
			assert.equal(ref.signInAgain, undefined);
		});
		const before = storedProvider(s.w, thing);
		const secretBefore = s.w.rows("secrets").find((secret) => secret.thing === thing);
		assert.ok(before !== undefined && secretBefore !== undefined);
		const again = await s.signIn(ann, flowOf(Anthropic), "api_key", "sk-second");
		await holding(ann, ws, thing, async (ref) => ref.signInAgain!({ attempt: again }, context));
		const after = storedProvider(s.w, thing);
		assert.ok(typeof after?.token === "string" && typeof before.token === "string");
		assert.notEqual(after.token, before.token, "sign-in again reused the old secret");
		const bindings = s.w.rows("secrets").filter((secret) => secret.thing === thing);
		assert.equal(bindings.length, 1, "sign-in retained the displaced secret");
		const secrets = await s.host.get(Secrets, {}, context);
		await assert.rejects(secrets.get({ thing, token: before.token }, context), { code: "pi.secrets.access-denied" });
		assert.equal(bindings[0]?.vault, secretBefore.vault);
		assert.equal(bindings[0]?.token, after.token);
		const auth = await holding({ kind: "worker", session: ws }, ws, thing, async (ref) =>
			ref.authorize!({}, context),
		);
		assert.equal(auth.auth.apiKey, "sk-second");
	});
});

describe("a login following an environment variable", () => {
	/** A login Ann made from a sign-in held with the source `ANTHROPIC_API_KEY`, in a workspace; its source now. */
	async function envLogin() {
		const ann = await s.person("Ann");
		const ws = await s.workspace("s1");
		const signIns = await s.host.get(CredentialSignIns, { person: ann.person }, context);
		const attempt = await signIns.hold(
			{
				flow: flowOf(Anthropic),
				credential: { type: "api_key", key: "sk-env" },
				source: { kind: "env", variable: "ANTHROPIC_API_KEY" },
			},
			context,
		);
		const made = await s.things.make(
			{
				kind: Anthropic.name,
				name: "Anthropic",
				workspace: ws,
				input: { attempt },
				by: { kind: "person", person: ann.person },
			},
			context,
		);
		const thing = ids.thing(made, ModelProviderV2);
		const sourceNow = () =>
			s.host.root(
				async (ctx) => (await ctx.get(Anthropic.contract, { workspace: ws, thing })).source.value,
				context,
				{ principal: ann },
			);
		return { ann, ws, thing, sourceNow };
	}

	it("is made from a sign-in held with its source, and is stored again after a sign-in again", async () => {
		const { ann, ws, thing, sourceNow } = await envLogin();
		assert.deepEqual(await sourceNow(), { kind: "env", variable: "ANTHROPIC_API_KEY", followed: true });
		const again = await s.signIn(ann, flowOf(Anthropic), "api_key", "sk-typed");
		await holding(ann, ws, thing, async (ref) => ref.signInAgain!({ attempt: again }, context));
		await eventually(sourceNow, (source) => source?.kind === "stored");
	});

	it("says its variable is not followed while the server can't follow it, keeping its key", async () => {
		const { ann, ws, thing, sourceNow } = await envLogin();
		const store = await s.host.get(ModelProviderStore, {}, context);
		await store.setNotFollowed({ variables: ["OTHER_KEY"] }, context);
		assert.deepEqual(await sourceNow(), { kind: "env", variable: "ANTHROPIC_API_KEY", followed: true }, "another's");
		await store.setNotFollowed({ variables: ["OTHER_KEY", "ANTHROPIC_API_KEY"] }, context);
		await eventually(sourceNow, (source) => source?.kind === "env" && !source.followed);
		assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "sk-env", "its last key");
		assert.deepEqual(
			(await holding(ann, ws, thing, async (ref) => ref.info.value)).status,
			"signedIn",
			"still signed in",
		);
	});
});

describe("a holder of version 1 of the interface", () => {
	it("binds the kind's older versions and reads their info without models, until it reloads", async () => {
		const ann = await s.person("Ann");
		const thing = await s.make(ann, s.pi, Anthropic);
		await s.host.root(
			async (ctx) => {
				// Version 1 (before `source`) and version 4 (the last before ModelProviderV2): a page from before holds one.
				for (const at of [0, 3]) {
					const { contract } = Anthropic.info.versions[at]!;
					const ref = await ctx.get(contract, { workspace: s.pi, thing }, { readyTimeout: 2000 });
					// The chain's contracts are typed as any version's: these are version 1's interface (`info` with models).
					const held = ref as unknown as {
						readonly info: { readonly value: { models: unknown[]; status: string } };
					};
					const info = held.info.value;
					assert.deepEqual(info.models, [], `version ${contract.version} reads no models`);
					assert.equal(info.status, "signedIn");
				}
			},
			context,
			{ principal: ann },
		);
	});
});

describe("deletion", () => {
	it("removes provider metadata and its secret once the thing is deleted", async () => {
		const ann = await s.person("Ann");
		const thing = await s.make(ann, s.pi, Anthropic);
		const store = await s.host.get(ModelProviderStore, {}, context);
		assert.equal((await store.rows.one.page({ provider: thing }, 1, context)).items.length, 1);
		assert.ok(s.w.rows("secrets").some((secret) => secret.thing === thing));
		await s.things.remove({ workspace: s.pi, thing }, context);
		await eventually(
			async () => ({
				metadata: (await store.rows.one.page({ provider: thing }, 1, context)).items.length,
				secret: s.w.rows("secrets").some((row) => row.thing === thing),
			}),
			(state) => state.metadata === 0 && !state.secret,
		);
	});
});
