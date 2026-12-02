// A built-in model provider kind on the server (`model-provider.ts`; target §7, §15): made by a person with their own
// finished sign-in of the kind's flow, adopted once (another flow's refused, another person's finds nothing); its
// `info` for everyone let in (provider, its name, how it signed in, status, the account's models), never the
// credential; `authorize` only for agents with Use (a person and an agent without Use lack it); `signInAgain` only with
// Manage (maker and owner by default); a make refused after `making` runs `deleted` (the row goes), and so does the last
// unlink.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type P4Principal, type Reference } from "@earendil-works/p4/v1";
import { eventually } from "../../../test/until.ts";
import { refused } from "../../things/test/kind-server.ts";
import { ModelProviderStore } from "../contract.server.ts";
import { BUILT_IN_MODEL_PROVIDERS, type ModelProviderV1 } from "../contract.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

/** The Anthropic kind (an API key or OAuth). */
const Anthropic = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "providers.anthropic")!;
const OpenAI = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "providers.openai")!;

let s: ProvidersServer;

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
	it("adopts the maker's own sign-in and shows its info, never the credential", async () => {
		const ann = await s.person("Ann");
		const thing = await s.make(ann, s.pi, Anthropic.name, "Anna's work key");
		const info = await holding(ann, s.pi, thing, async (ref) => ref.info.value);
		assert.equal(info.provider, "anthropic");
		assert.equal(info.providerName, "Anthropic");
		assert.equal(info.method, "api_key");
		assert.equal(info.status, "signedIn");
		assert.ok(info.models.length > 0);
		assert.ok(!JSON.stringify(info).includes("sk-test"));
	});

	it("refuses an attempt used once, another person's, and one of another flow", async () => {
		const ann = await s.person("Ann");
		const bob = await s.person("Bob");
		const attempt = await s.signIn(ann, Anthropic.name, "api_key");
		const make = (by: string, kind = Anthropic.name, input = { attempt }) =>
			s.things.make({ kind, name: "M", workspace: s.pi, input, by: { kind: "person", person: by } }, context);
		await refused(make(bob.id), "invalid", "noAttempt");
		await make(ann.id);
		await refused(make(ann.id), "invalid", "noAttempt");
		const openai = await s.signIn(ann, OpenAI.name, "api_key");
		await refused(make(ann.id, Anthropic.name, { attempt: openai }), "invalid", "otherFlow");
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

	it("gives signInAgain to the maker (Manage), which replaces the credential with the maker's new sign-in", async () => {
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
		const again = await s.signIn(ann, Anthropic.name, "api_key", "sk-second");
		await holding(ann, ws, thing, async (ref) => ref.signInAgain!({ attempt: again }, context));
		const auth = await holding({ kind: "worker", session: ws }, ws, thing, async (ref) =>
			ref.authorize!({}, context),
		);
		assert.equal(auth.auth.apiKey, "sk-second");
	});
});

describe("deletion", () => {
	it("removes the row with the thing's last unlink", async () => {
		const ann = await s.person("Ann");
		const thing = await s.make(ann, s.pi, Anthropic.name);
		const store = await s.host.get(ModelProviderStore, {}, context);
		assert.equal((await store.rows.one.page({ thing }, 1, context)).items.length, 1);
		await s.things.unlink({ workspace: s.pi, thing }, context);
		// The `deleted` hook runs after the commit, as the things layer's job: no watchable shows it.
		await eventually(
			async () => (await store.rows.one.page({ thing }, 1, context)).items.length,
			(rows) => rows === 0,
		);
	});
});
