// A built-in model provider kind on the server (`model-provider.ts`; target §7, §15): made by a person with their own
// finished sign-in of the kind's flow, adopted once (another flow's refused, another person's finds nothing); its
// `info` for everyone let in (provider, its name, how it signed in, status, the account's models), never the
// credential; `authorize` only for agents with Use (a person and an agent without Use lack it); `signInAgain` only with
// Manage (maker and owner by default). Providers persists the Secrets token and revision instead of the credential;
// the last unlink clears provider metadata before Things runs generic Secrets cleanup.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	defineThing,
	type P4Principal,
	type Reference,
} from "@earendil-works/p4/v1";
import { hashToken, Secrets, thingServer, withSecret } from "@earendil-works/p4/v1/server";
import { eventually } from "../../../test/until.ts";
import { refused } from "../../things/test/kind-server.ts";
import { ModelProviderStore } from "../contract.server.ts";
import { BUILT_IN_MODEL_PROVIDERS, type ModelProviderV1 } from "../contract.ts";
import { type ProvidersServer, providersServer, storedProvider } from "./server-world.ts";

/** The Anthropic kind (an API key or OAuth). */
const Anthropic = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "providers.anthropic")!;
const OpenAI = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "providers.openai")!;
const RefusedProvider = defineThing("providers.test-refused", { version: 1, makers: "plugin", ticks: {} });

let s: ProvidersServer;

async function secretRevision(thing: string, token: string): Promise<string> {
	const secrets = await s.host.get(Secrets, {}, context);
	return withSecret(secrets, { thing, token }, (_value, revision) => revision, context);
}

beforeEach(async () => {
	s = await providersServer();
});

afterEach(() => s.close());

/** Runs `fn` with `principal`'s model provider `thing` held in `workspace`, as the interface's contract. */
const holding = <T>(
	principal: P4Principal,
	workspace: string,
	thing: string,
	fn: (ref: Reference<typeof ModelProviderV1.contract>) => Promise<T>,
) =>
	s.host.root(
		async (ctx) => fn(await ctx.get(Anthropic.contract, { workspace, thing }, { readyTimeout: 2000 })),
		context,
		{ principal },
	);

describe("making a model provider", () => {
	it("adopts the maker's sign-in and persists a Secrets token and revision instead of the credential", async () => {
		const ann = await s.person("Ann");
		const marker = "sk-faux-provider-plaintext-not-in-sqlite";
		const attempt = await s.signIn(ann, Anthropic.name, "api_key", marker);
		const thing = await s.things.make(
			{
				kind: Anthropic.name,
				name: "Anna's work key",
				workspace: s.pi,
				input: { attempt },
				by: { kind: "person", person: ann.id },
			},
			context,
		);
		const stored = storedProvider(s.w, thing);
		assert.ok(stored !== undefined && !Object.hasOwn(stored, "credential"));
		const token = stored.token;
		assert.ok(typeof token === "string" && token.length > 0 && token !== marker);
		assert.equal(stored.revision, await secretRevision(thing, token));
		assert.ok(s.w.rows("secrets").some((secret) => secret.thing === thing && secret.tokenHash === hashToken(token)));

		const info = await holding(ann, s.pi, thing, async (ref) => ref.info.value);
		assert.equal(info.provider, "anthropic");
		assert.equal(info.providerName, "Anthropic");
		assert.equal(info.method, "api_key");
		assert.equal(info.status, "signedIn");
		assert.ok(info.models.length > 0);
		assert.ok(!JSON.stringify(info).includes(marker) && !JSON.stringify(info).includes(token));
		const provider = await s.host.get(ModelProviderStore, {}, context);
		const visible = (await provider.rows.one.page({ thing }, 1, context)).items[0]!;
		assert.deepEqual(Object.keys(visible).sort(), ["method", "models", "provider", "status", "thing"]);
		for (const path of [s.w.path, `${s.w.path}-wal`]) {
			assert.equal((await readFile(path)).indexOf(Buffer.from(marker)), -1, "provider plaintext reached SQLite");
		}
	});

	it("refuses an attempt used once, another person's, and one of another flow", async () => {
		const ann = await s.person("Ann");
		const bob = await s.person("Bob");
		const attempt = await s.signIn(ann, Anthropic.name, "api_key");
		const make = (by: string, kind = Anthropic.name, input: Record<string, string> = { attempt }) =>
			s.things.make({ kind, name: "M", workspace: s.pi, input, by: { kind: "person", person: by } }, context);
		await refused(make(ann.id, Anthropic.name, { attempt, credential: "not make input" }), "invalid");
		await refused(make(bob.id), "invalid", "noAttempt");
		await make(ann.id);
		await refused(make(ann.id), "invalid", "noAttempt");
		const openai = await s.signIn(ann, OpenAI.name, "api_key");
		await refused(make(ann.id, Anthropic.name, { attempt: openai }), "invalid", "otherFlow");
	});

	it("cleans provider metadata and its secret when the Thing commit is refused", async () => {
		const entered = Promise.withResolvers<string>();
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
							making: async ({ thing, workspace }, ctx) => {
								const store = await ctx.get(ModelProviderStore, {});
								await store.create(
									{
										thing,
										workspace,
										provider: "anthropic",
										credential: { type: "api_key", key: "sk-faux-refused" },
									},
									ctx,
								);
								entered.resolve(thing);
								await release.promise;
							},
							deleted: async (thing, ctx) => {
								await (await ctx.get(ModelProviderStore, {})).remove({ thing }, ctx);
							},
						}),
					),
				},
			],
		);
		const workspace = await s.workspace("Refused");
		const making = s.things.make(
			{ kind: RefusedProvider.name, name: "Refused", workspace, input: {}, by: { kind: "plugin", plugin: "test" } },
			context,
		);
		const thing = await entered.promise;
		try {
			await s.things.setArchived({ parent: s.pi, thing: workspace, archived: true }, context);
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
	it("gives authorize to agents with Use only: a person lacks it, a withheld Use takes it", async () => {
		const ann = await s.person("Ann");
		const ws = await s.workspace("s1");
		const thing = await s.make(ann, ws, Anthropic.name);
		const agent: P4Principal = { kind: "worker", session: ws };
		const auth = await holding(agent, ws, thing, async (ref) => ref.authorize!({}, context));
		assert.equal(auth.auth.apiKey, "sk-test");
		await holding(ann, ws, thing, async (ref) => assert.equal(ref.authorize, undefined));
		await s.things.setTicks(
			{
				source: { kind: "plugin", plugin: "test" },
				ticks: [{ workspace: ws, thing, party: { kind: "agent", session: ws }, tick: "use", gives: false }],
			},
			context,
		);
		await refused(
			holding(agent, ws, thing, async (ref) => ref.authorize!({}, context)),
			"forbidden",
		);
	});

	it("gives signInAgain to the maker and replaces within the existing secret", async () => {
		const ann = await s.person("Ann");
		const bob = await s.person("Bob");
		const ws = await s.workspace("s1");
		const thing = await s.make(ann, ws, Anthropic.name);
		// Bob gets nothing on it: no tick of his (the default ticks give the agents Use, the maker every tick).
		await refused(
			holding(bob, ws, thing, async (ref) => ref.info.value),
			"forbidden",
			"notGiven",
		);
		const before = storedProvider(s.w, thing);
		const secretBefore = s.w.rows("secrets").find((secret) => secret.thing === thing);
		assert.ok(before !== undefined && secretBefore !== undefined);
		const again = await s.signIn(ann, Anthropic.name, "api_key", "sk-second");
		await holding(ann, ws, thing, async (ref) => ref.signInAgain!({ attempt: again }, context));
		const after = storedProvider(s.w, thing);
		assert.ok(after?.token === before.token, "sign-in again changed the opaque Secrets token");
		assert.ok(typeof after.token === "string");
		assert.ok(after.revision !== before.revision, "sign-in again reused the Secrets revision");
		assert.equal(after.revision, await secretRevision(thing, after.token));
		const secretAfter = s.w.rows("secrets").find((secret) => secret.thing === thing);
		assert.ok(secretAfter?.vault === secretBefore.vault && secretAfter.reference === secretBefore.reference);
		const auth = await holding({ kind: "worker", session: ws }, ws, thing, async (ref) =>
			ref.authorize!({}, context),
		);
		assert.equal(auth.auth.apiKey, "sk-second");
	});
});

describe("deletion", () => {
	it("removes provider metadata and its secret after the last unlink", async () => {
		const ann = await s.person("Ann");
		const thing = await s.make(ann, s.pi, Anthropic.name);
		const store = await s.host.get(ModelProviderStore, {}, context);
		assert.equal((await store.rows.one.page({ thing }, 1, context)).items.length, 1);
		assert.ok(s.w.rows("secrets").some((secret) => secret.thing === thing));
		await s.things.unlink({ workspace: s.pi, thing }, context);
		await eventually(
			async () => ({
				metadata: (await store.rows.one.page({ thing }, 1, context)).items.length,
				secret: s.w.rows("secrets").some((row) => row.thing === thing),
			}),
			(state) => state.metadata === 0 && !state.secret,
		);
	});
});
