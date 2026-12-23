// A built-in model provider with a configuration (`model-provider.ts`, `model-provider-account.ts`, `provider-setup.ts`;
// Anthropic's real catalog): Configure gives its maker `config`, `model` and the setters, and an agent with Admin
// Configure without Sign in; a Viewer neither. Its models are the catalog composed with the configuration: an override
// changes the model it names (a new revision, a new composition `defined`) and keeps every other model's revision; a
// custom model is listed and defined without headers, shown as added. A request is bound to its model's definition:
// `authorize({})` is today's request only while there is no configuration (then `needs-model`), a named model at its
// definition's revision is answered, another revision refused `stale`, a model not offered refused. An Admin who is no
// owner can't change a
// provider whose key is an owner's value. A route change asks for a sign-in again; a sign-in at the configuration's
// revision is for its route. One server for the file: each case makes its own people, workspace and provider.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import {
	builtInModelProviders,
	type ModelId,
	ModelProviderPromptCache,
	NO_CONFIG,
	type ProviderId,
} from "../contract.ts";
import { ModelProviderAccount, ModelProviderStore } from "../own.server.ts";
import { own } from "./own-ids.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

const Anthropic = builtInModelProviders().find(({ name }) => name === "pi.providers.anthropic")!;

/** Who writes the cases' roles. */
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

let s: ProvidersServer;

before(async () => {
	s = await providersServer();
});

after(() => s.close());

/** A case's own maker, session and Anthropic provider (signed in with a typed key), and two of its models. */
async function made(name: string) {
	const maker = await s.person(name);
	const ws = await s.workspace(`${name}-s`);
	const thing = await s.make(maker, ws, Anthropic);
	const account = await s.host.get(
		ModelProviderAccount,
		{ provider: thing, providerType: own.providerType("anthropic") },
		context,
	);
	const store = await s.host.get(ModelProviderStore, {}, context);
	const [first, second] = await holding(maker, ws, thing, async (ref) => {
		const watch = await ref.models.watch(context);
		const rows = watch.value.rows.map(({ model }) => model);
		await watch.stop();
		return rows;
	});
	return { maker, ws, thing, account, store, first: first!, second: second! };
}

/** Runs `fn` with `principal`'s model provider `thing` held in `workspace`, as its kind's contract. */
const holding = <T>(
	principal: PiRoamPrincipal,
	workspace: WorkspaceId,
	thing: ProviderId,
	fn: (ref: Reference<typeof Anthropic.contract>) => Promise<T>,
) =>
	s.host.root(
		async (ctx) => fn(await ctx.get(Anthropic.contract, { workspace, thing }, { readyTimeout: 2000 })),
		context,
		{ principal },
	);

/** The session's agents' principal. */
const agentOf = (ws: SessionId): PiRoamPrincipal => ({ kind: "worker", session: ws });

/** Gives the session's agents role `role` on `thing`. */
const agentRole = (ws: SessionId, thing: ProviderId, role: "admin" | "viewer") =>
	s.things.setRole({ workspace: ws, thing, party: { kind: "agent", session: ws }, role, source: BY, by: BY }, context);

/** Whether `error` is the providers plugin's refusal `code`. */
const coded = (code: string) => (error: { readonly code?: unknown }) => error.code === `pi.providers.${code}`;

describe("Configure and Sign in", () => {
	it("give the maker the configuration, an agent with Admin Configure without Sign in, a Viewer neither", async () => {
		const { maker, ws, thing } = await made("Ann");
		await holding(maker, ws, thing, async (ref) => {
			assert.ok(ref.config !== undefined && ref.setOverride !== undefined && ref.signInAt !== undefined);
			assert.deepEqual(ref.config.value.headers, []);
		});
		await agentRole(ws, thing, "admin");
		await holding(agentOf(ws), ws, thing, async (ref) => {
			assert.ok(ref.config !== undefined && ref.setConnection !== undefined);
			assert.equal(ref.signInAt, undefined);
		});
		const bob = await s.person("Bob", ws);
		await holding(bob, ws, thing, async (ref) => {
			assert.equal(ref.config, undefined);
			assert.equal(ref.signInAt, undefined);
		});
	});
});

describe("a configured provider's models", () => {
	it("are the catalog composed with the configuration: an override changes its model only", async () => {
		const { maker, ws, thing, account, first, second } = await made("Cid");
		const before = {
			first: await account.bound({ model: first }, context),
			second: await account.bound({ model: second }, context),
		};
		assert.ok(
			before.first?.revision !== undefined && before.second?.revision !== undefined,
			"both models bound before the override",
		);
		const defined = account.defined.value;
		const config = await holding(maker, ws, thing, (ref) =>
			ref.setOverride!({ model: first, patch: { contextWindow: 4321 } }, context),
		);
		assert.deepEqual(config.modelOverrides, { [first]: { contextWindow: 4321 } });
		const now = await account.bound({ model: first }, context);
		assert.notEqual(now?.revision, before.first.revision, "the overridden model has a new revision");
		assert.equal(now?.setup, config.revision);
		assert.equal((await account.bound({ model: second }, context))?.revision, before.second.revision);
		assert.notEqual(account.defined.value, defined, "a new composition");
		const view = await holding(maker, ws, thing, (ref) => ref.model!({ model: first }, context));
		assert.equal(view.effective.contextWindow, 4321);
		assert.notEqual(view.catalog?.contextWindow, 4321);
		assert.equal(view.custom, false);
	});

	// #13464
	it("list the thinking levels an override or a custom model's map leaves", async () => {
		const { maker, ws, thing, first } = await made("Lev");
		const custom = "my-thinker" as ModelId;
		const sparse = { off: null, minimal: null, low: "low", medium: null, high: "high", xhigh: null, max: "max" };
		await holding(maker, ws, thing, async (ref) => {
			const watch = await ref.models.watch(context);
			/** Waits until the list has `model` at `levels`. */
			const lists = (model: ModelId, levels: readonly string[]) =>
				until(
					ref.models,
					({ rows }) => {
						const now = rows.find((row) => row.model === model)?.thinkingLevels;
						return now?.length === levels.length && now.every((level, at) => level === levels[at]);
					},
					within(`${model} at ${levels.join(", ")}`, context),
				);
			await ref.setOverride!({ model: first, patch: { reasoning: true, thinkingLevelMap: sparse } }, context);
			await lists(first, ["low", "high", "max"]);
			const definition = { id: custom, reasoning: true, thinkingLevelMap: { minimal: null, max: "max" } };
			await ref.setModel!({ model: custom, definition }, context);
			await lists(custom, ["off", "low", "medium", "high", "max"]);
			await ref.setOverride!({ model: first, patch: { reasoning: false } }, context);
			await lists(first, ["off"]);
			await watch.stop();
		});
	});

	it("list a custom model, defined without headers and shown as added", async () => {
		const { maker, ws, thing, account } = await made("Dee");
		const custom = "my-model" as ModelId;
		await holding(maker, ws, thing, (ref) =>
			ref.setModel!(
				{ model: custom, definition: { id: custom, name: "Mine", headers: { "X-Model": "m" } } },
				context,
			),
		);
		const bound = await account.bound({ model: custom }, context);
		assert.equal(
			(bound?.definition as { headers?: unknown }).headers,
			undefined,
			"no configured header in a definition",
		);
		const view = await holding(maker, ws, thing, (ref) => ref.model!({ model: custom }, context));
		assert.deepEqual([view.custom, view.catalog, view.effective.name], [true, null, "Mine"]);
	});
});

describe("a configured provider's prompt cache tiers", () => {
	// A reviewer's reproduction: an override of a model's tiers alone left the held tiers as they were.
	it("follow an override that changes only a model's tiers", async () => {
		const { maker, ws, thing, account, first } = await made("Tiers");
		const tiers = await s.host.get(ModelProviderPromptCache, { provider: thing }, context);
		await until(tiers.tiers, (list) => list.length > 0, context);
		const before = account.defined.value;
		await holding(maker, ws, thing, (ref) =>
			ref.setOverride!({ model: first, patch: { promptCache: { short: 1234 } } }, context),
		);
		await until(account.defined, (now) => now !== before, context);
		assert.equal((await account.model({ model: first }, context))?.effective.promptCache?.short, 1234);
		await until(
			tiers.tiers,
			(list) => list.some(({ seconds }) => seconds === 1234),
			within("the override's tier", context),
		);
	});
});

describe("a custom model", () => {
	// A reviewer's reproduction: a key in a model's definition would be stored and shown in the clear.
	it("refuses a key in its definition", async () => {
		const { maker, ws, thing, first } = await made("Field");
		await assert.rejects(
			holding(maker, ws, thing, (ref) =>
				ref.setModel!({ model: first, definition: { id: first, apiKey: "TEST-SENTINEL" } }, context),
			),
			(error: { readonly code?: unknown }) => error.code === "invalid",
		);
	});
});

describe("a request", () => {
	it("is today's for {} only without a configuration; bound to its model's revision once configured", async () => {
		const { maker, ws, thing, account, first } = await made("Eve");
		const agent = agentOf(ws);
		assert.equal((await holding(agent, ws, thing, (ref) => ref.authorize!({}, context))).auth.apiKey, "sk-test");
		await holding(maker, ws, thing, (ref) => ref.setOverride!({ model: first, patch: { maxTokens: 99 } }, context));
		await assert.rejects(
			holding(agent, ws, thing, (ref) => ref.authorize!({}, context)),
			coded("needs-model"),
		);
		const bound = (await account.bound({ model: first }, context))!;
		const auth = await holding(agent, ws, thing, (ref) =>
			ref.authorize!({ model: first, revision: bound.revision }, context),
		);
		assert.equal(auth.auth.apiKey, "sk-test");
		await assert.rejects(
			holding(agent, ws, thing, (ref) => ref.authorize!({ model: first, revision: "old" }, context)),
			coded("stale"),
		);
		await assert.rejects(
			holding(agent, ws, thing, (ref) =>
				ref.authorize!({ model: "nope" as ModelId, revision: bound.revision }, context),
			),
			coded("not-offered"),
		);
	});
});

describe("an owner's value", () => {
	it("leaves the provider's configuration to owners: an Admin who is no owner is refused", async () => {
		const { maker, ws, thing, store, first } = await made("Gus");
		await store.setHeaderValue({ provider: thing, name: "X-Token", value: "$TOKEN", revision: NO_CONFIG }, context);
		await assert.rejects(
			holding(maker, ws, thing, (ref) => ref.setOverride!({ model: first, patch: { maxTokens: 1 } }, context)),
			coded("owners-only"),
		);
		await s.things.setOwner({ person: maker.person, owner: true }, context);
		await holding(maker, ws, thing, (ref) => ref.setOverride!({ model: first, patch: { maxTokens: 1 } }, context));
	});
});

describe("a route change", () => {
	it("asks for a sign-in again; one at the configuration's revision is for its route", async () => {
		const { maker, ws, thing } = await made("Hal");
		const config = await holding(maker, ws, thing, (ref) =>
			ref.setConnection!({ baseUrl: "https://proxy.example/anthropic" }, context),
		);
		await holding(maker, ws, thing, async (ref) => {
			assert.equal(ref.info.value.status, "signInAgain");
			assert.deepEqual(ref.source.value, { kind: "none" });
		});
		const attempt = await s.signIn(maker, flowOf(Anthropic), "api_key", "sk-proxy");
		await holding(maker, ws, thing, (ref) => ref.signInAt!({ attempt, revision: config.revision }, context));
		await holding(maker, ws, thing, async (ref) => {
			assert.equal(ref.info.value.status, "signedIn");
			assert.deepEqual(ref.source.value, { kind: "stored" });
		});
	});
});
