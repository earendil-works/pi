// One model provider's account (`model-provider-account.ts`): its provider loaded when the object activates, which goes
// live only with its models (no holder reads an account without them); its account's models cut to the row's ids, as
// rows a list reads (a new cut changes them row by row, an unchanged model keeping its row) and one definition by id;
// none for a thing without a row of its provider, or a provider no plugin contributes; a provider whose module won't
// load told as data (its catalog failed, no models); a provider's models shared by its accounts, each copied only once
// some account's cut has it, read again only for a new entry of that provider, and let go with the entry; its image and
// classifier models listed apart (uncut, one with a chat model's id left out), each with a definition and a revision.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PiRoamPrincipal,
	type PluginFacet,
	type Provider,
	until,
} from "@earendil-works/pi-roam/v1";
import type { FlowName } from "@earendil-works/pi-roam/v1/auth";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { fauxProvider } from "@earendil-works/pi-roam/v1/worker";
import { collected } from "../../../test/until.ts";
import { ModelProviderTypes } from "../contract.server.ts";
import { ModelProviderV2, type ProviderId, type ProviderTypeId } from "../contract.ts";
import { modelDefinition, modelInfo } from "../model-definitions.ts";
import { ModelProviderAccount, ModelProviderStore } from "../own.server.ts";
import { own } from "./own-ids.ts";
import {
	AccountModels,
	accountModels,
	accountModelsOf,
	holdProviderSignIn,
	type ProvidersServer,
	providersServer,
} from "./server-world.ts";

let s: ProvidersServer | undefined;

afterEach(async () => {
	await s?.close();
	s = undefined;
});

/** A provider of two models whose account has the first only. */
const provider: Provider = {
	...fauxProvider({ provider: "test-gated", models: [{ id: "small" }, { id: "large" }] }).provider,
	filterModels: (models) => models.filter(({ id }) => id === "small"),
};

const GATED_FLOW = own.flow("test.gated");
const COUNTED_FLOW = own.flow("test.counted");

/** Gives a fixture Thing a provider account signed in with a test API key. */
async function createAccount(s: ProvidersServer, provider: ProviderId, providerType: ProviderTypeId, flow: FlowName) {
	const store = await s.host.get(ModelProviderStore, {}, context);
	const signIn = await holdProviderSignIn(
		s.host,
		{ provider, providerType, flow, credential: { type: "api_key", key: "k" } },
		context,
	);
	await store.create(signIn, context);
}

/** Lets the event loop turn a few times (what was ready to run has run). */
async function turns(): Promise<void> {
	for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
}

describe("the account", () => {
	it("loads its provider when it activates, and goes live only with its models", async () => {
		let loads = 0;
		let gate: Promise<void> = Promise.resolve();
		const open = Promise.withResolvers<void>();
		const gated = defineFacet((_host, self) =>
			self.contribute(ModelProviderTypes, [
				{
					providerType: own.providerType("test-gated"),
					name: "Gated",
					load: async () => {
						loads++;
						await gate;
						return provider;
					},
				},
			]),
		);
		s = await providersServer([], [accountModels, { name: "test-gated", facet: gated }]);
		const thing = await s.thing();
		await createAccount(s, thing, own.providerType("test-gated"), GATED_FLOW);
		// The sign-in loaded the provider (its cut): a restarted server loads it again, at the account's activation.
		s = await s.restart();
		const before = loads;
		gate = open.promise;
		let live = false;
		const read = s.host
			.get(ModelProviderAccount, { provider: thing, providerType: own.providerType("test-gated") }, context)
			.then((ref) => {
				live = true;
				return ref;
			});
		await turns();
		assert.equal(live, false, "not live while its provider loads");
		assert.equal(loads, before + 1);
		open.resolve();
		const account = await read;
		const small = provider.getModels().filter(({ id }) => id === "small");
		assert.deepEqual(await accountModelsOf(s, thing, "test-gated"), small.map(modelInfo), "the account's cut only");
		assert.deepEqual(await account.definition({ model: own.model("small") }, context), modelDefinition(small[0]!));
		assert.equal(await account.definition({ model: own.model("large") }, context), null, "cut away");
	});

	it("has no models for a thing without a row of its provider, and for a provider no plugin contributes", async () => {
		const other = fauxProvider({ provider: "test-other", models: [{ id: "small" }] }).provider;
		s = await providersServer(
			[
				{ flow: GATED_FLOW, provider },
				{ flow: own.flow("test.other"), provider: other },
			],
			[accountModels],
		);
		const thing = await s.thing();
		await createAccount(s, thing, own.providerType("test-gated"), GATED_FLOW);
		const definition = async (provider: ProviderId, providerType: string) =>
			(
				await s!.host.get(ModelProviderAccount, { provider, providerType: own.providerType(providerType) }, context)
			).definition({ model: own.model("small") }, context);
		const none = ids.thing("no-row", ModelProviderV2);
		assert.deepEqual(await accountModelsOf(s, none, "test-gated"), []);
		assert.equal(await definition(none, "test-gated"), null);
		assert.deepEqual(await accountModelsOf(s, thing, "test-other"), []);
		assert.equal(await definition(thing, "test-other"), null);
		assert.equal((await accountModelsOf(s, thing, "test-gated")).length, 1);
	});

	it("tells a provider that won't load as data (catalog failed, no models), and lists them once a new entry loads", async () => {
		/** The test provider's registry entry: its module loads, or not. */
		const entry = (loads: boolean): PluginFacet<PiRoamPrincipal> => ({
			name: "test-gated",
			facet: defineFacet((_host, self) =>
				self.contribute(ModelProviderTypes, [
					{
						providerType: own.providerType("test-gated"),
						name: "Gated",
						load: async () => {
							if (!loads) throw new Error("its module won't load");
							return provider;
						},
					},
				]),
			),
		});
		s = await providersServer([], [accountModels, entry(true)]);
		const thing = await s.thing();
		await createAccount(s, thing, own.providerType("test-gated"), GATED_FLOW);
		await s.host.root(async (ctx) => {
			const account = await ctx.get(ModelProviderAccount, {
				provider: thing,
				providerType: own.providerType("test-gated"),
			});
			assert.deepEqual(account.catalog.value, { kind: "listed" });
			await s!.w.reload("test-gated", context, entry(false).facet);
			const failed = await until(account.catalog, ({ kind }) => kind === "failed", within("the failed load", ctx));
			assert.ok(
				failed.kind === "failed" && failed.details.includes("its module won't load"),
				"the error's own text",
			);
			assert.deepEqual(await accountModelsOf(s!, thing, "test-gated"), [], "no models while it can't load");
			await s!.w.reload("test-gated", context, entry(true).facet);
			await until(account.catalog, ({ kind }) => kind === "listed", within("the load again", ctx));
			assert.equal((await accountModelsOf(s!, thing, "test-gated", (rows) => rows.length > 0)).length, 1);
		}, context);
	});

	it("changes its models row by row when its cut changes, an unchanged model keeping its row", async () => {
		// The account's cut follows its key: "k" has the small model, "k2" both.
		const cutByKey: Provider = {
			...provider,
			filterModels: (models, credential) =>
				models.filter(({ id }) => id === "small" || (credential?.type === "api_key" && credential.key === "k2")),
		};
		s = await providersServer([{ flow: GATED_FLOW, provider: cutByKey }], [accountModels]);
		const thing = await s.thing();
		await createAccount(s, thing, own.providerType("test-gated"), GATED_FLOW);
		await s.host.root(async (ctx) => {
			const ref = await ctx.get(AccountModels, { provider: thing, providerType: own.providerType("test-gated") });
			const watch = await ref.models.watch(ctx);
			const [small] = (await until(ref.models, ({ rows }) => rows.length === 1, within("the cut", ctx))).rows;
			const frames: unknown[] = [];
			watch.start(async (call) => void frames.push(call.kind === "value" ? call.ops : call.kind));
			const store = await ctx.get(ModelProviderStore, {});
			const signIn = await holdProviderSignIn(
				s!.host,
				{
					provider: thing,
					providerType: own.providerType("test-gated"),
					flow: GATED_FLOW,
					credential: { type: "api_key", key: "k2" },
				},
				ctx,
			);
			await store.replace(signIn, ctx);
			const { rows } = await until(ref.models, ({ rows }) => rows.length === 2, within("the new cut", ctx));
			assert.deepEqual(
				rows.map(({ model }) => model),
				["large", "small"],
			);
			assert.equal(rows[1], small, "the unchanged model keeps its row");
			// One frame: the large model put in before it, nothing else sent.
			assert.deepEqual(frames, [[["p", ["rows"], 0, 0, [rows[0]]]]]);
			await watch.stop();
		}, context);
	});

	it("copies no model outside its cut, and shares its provider's definitions with the other accounts", async () => {
		let reads = 0;
		const [small, large] = provider.getModels();
		const counted: Provider = {
			...provider,
			id: "test-counted",
			// The large model's endpoint, counted: only a copy of its definition reads it.
			getModels: () => [
				{ ...small!, provider: "test-counted" },
				{
					...large!,
					provider: "test-counted",
					get baseUrl() {
						reads++;
						return "https://example.invalid";
					},
				},
			],
		};
		s = await providersServer([{ flow: COUNTED_FLOW, provider: counted }], [accountModels]);
		const things = [await s.thing(), await s.thing()];
		for (const thing of things) await createAccount(s, thing, own.providerType("test-counted"), COUNTED_FLOW);
		const [one, two] = await Promise.all(
			things.map(async (thing) => {
				const account = await s!.host.get(
					ModelProviderAccount,
					{ provider: thing, providerType: own.providerType("test-counted") },
					context,
				);
				return account.definition({ model: own.model("small") }, context);
			}),
		);
		assert.deepEqual(
			(await accountModelsOf(s, things[0]!, "test-counted")).map(({ model }) => model),
			["small"],
		);
		assert.equal(reads, 0, "the large model, cut away, was copied");
		assert.notEqual(one, null);
		assert.equal(one, two, "each account made its own copy");
	});

	it("reads its provider's models again for a new entry of its provider only", async () => {
		let catalogs = 0;
		const counted: Provider = {
			...provider,
			id: "test-counted",
			getModels: () => {
				catalogs++;
				return provider.getModels();
			},
		};
		const other = (): PluginFacet<PiRoamPrincipal> => ({
			name: "test-other",
			facet: defineFacet((_host, self) =>
				self.contribute(ModelProviderTypes, [
					{ providerType: own.providerType("test-other"), name: "Other", load: async () => provider },
				]),
			),
		});
		s = await providersServer([{ flow: COUNTED_FLOW, provider: counted }], [other()]);
		const thing = await s.thing();
		await createAccount(s, thing, own.providerType("test-counted"), COUNTED_FLOW);
		await s.host.root(async (ctx) => {
			const account = await ctx.get(ModelProviderAccount, {
				provider: thing,
				providerType: own.providerType("test-counted"),
			});
			assert.notEqual(await account.definition({ model: own.model("small") }, ctx), null);
			const before = catalogs;
			await s!.w.reload("test-other", context, other().facet);
			await turns();
			assert.equal(catalogs, before, "another provider's change read this one's models again");
		}, context);
	});

	it("lists its catalog's image and classifier models apart, uncut, each with a definition and a revision", async () => {
		const typed = (type: "image" | "classifier", id: string) => ({
			type,
			id,
			name: id,
			api: `test-${type}`,
			provider: "test-typed",
			baseUrl: "https://example.invalid",
			input: ["text" as const],
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			...(type === "image" ? { output: ["image" as const] } : { contextWindow: 1000 }),
		});
		const draw = typed("image", "draw");
		const judge = typed("classifier", "judge");
		const chat = provider.getModels().map((model) => ({ ...model, provider: "test-typed" }));
		const withTyped: Provider = {
			...provider,
			id: "test-typed",
			getModels: () => chat,
			// A classifier with a chat model's id is left out: definitions are looked up by id.
			// The typed models' literals are pi-ai's image and classifier models, their unions widened by the helper.
			getAllModels: () => [...chat, draw, judge, typed("classifier", "small")] as never,
		};
		s = await providersServer([{ flow: own.flow("test.typed"), provider: withTyped }], [accountModels]);
		const thing = await s.thing();
		await createAccount(s, thing, own.providerType("test-typed"), own.flow("test.typed"));
		const account = await s.host.get(
			ModelProviderAccount,
			{ provider: thing, providerType: own.providerType("test-typed") },
			context,
		);
		assert.deepEqual(account.typed.value, [
			{ type: "image", model: "draw", name: "draw", input: ["text"], output: ["image"] },
			{ type: "classifier", model: "judge", name: "judge", input: ["text"] },
		]);
		assert.deepEqual(
			(await accountModelsOf(s, thing, "test-typed")).map(({ model }) => model),
			["small"],
			"the rows are the cut chat models alone",
		);
		// An image model, as above.
		assert.deepEqual(await account.definition({ model: own.model("draw") }, context), modelDefinition(draw as never));
		const bound = await account.bound({ model: own.model("judge") }, context);
		assert.equal((bound?.definition as { type?: string } | undefined)?.type, "classifier");
		assert.equal(
			await account.model({ model: own.model("draw") }, context),
			null,
			"Settings' fields are chat models'",
		);
	});

	it("lets its provider's shared models go with the registry's entry", async () => {
		s = await providersServer([{ flow: GATED_FLOW, provider }], [accountModels]);
		const thing = await s.thing();
		await createAccount(s, thing, own.providerType("test-gated"), GATED_FLOW);
		const kept = new WeakRef((await accountModelsOf(s, thing, "test-gated"))[0]!);
		await s.close();
		s = undefined;
		assert.ok(await collected([kept]), "a provider's models outlived its entry");
	});
});
