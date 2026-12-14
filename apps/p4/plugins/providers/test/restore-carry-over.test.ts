// The model providers' part of a restore's carry-over (`restore-carry-over.ts`), on the providers' test server with the
// carry-over registry served by the test: the export carries every login whose credential can be read (its name,
// provider type, variable and credential), nothing with none; the apply puts a login into the model provider of its type
// whose credential can't be used (its id works again, its source kept), leaves one that holds it as it is (so a second
// run changes nothing), and makes a new model provider in Pi for a login with no such provider, never replacing a
// working one with another credential.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type JsonValue,
	keyedEntries,
	type ThingId,
} from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { Things } from "@earendil-works/p4/v1/server";
import { type RestoreCarryOver, RestoreCarryOvers } from "@earendil-works/p4/v1/server/backup";
import { Secrets } from "@earendil-works/p4/v1/server/secrets";
import { BUILT_IN_MODEL_PROVIDERS, type ProviderId, type ProviderTypeId } from "../contract.ts";
import { ModelProviderStore } from "../own.server.ts";
import { holdProviderSignIn, type ProvidersServer, providersServer } from "./server-world.ts";

/** The Anthropic and OpenAI kinds (each by an API key). */
const Anthropic = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "pi.providers.anthropic")!;
const OpenAI = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "pi.providers.openai")!;

/** The carry-over registry, served as the backup plugin serves it. */
const CarryOvers = defineFacet((host) => {
	host.serve(RestoreCarryOvers, {
		compose: (table, { report }) =>
			keyedEntries(table, (entries) => Object.fromEntries(entries.map((entry) => [entry.name, entry])), report),
	});
});

let s: ProvidersServer;

beforeEach(async () => {
	s = await providersServer([], [{ name: "carry-over-test", facet: CarryOvers }]);
});

afterEach(() => s.close());

/** The providers plugin's carry-over. */
async function carryOver(): Promise<RestoreCarryOver> {
	const found = (await s.host.registry(RestoreCarryOvers, context)).value.get("pi.providers.logins")?.value;
	if (found === undefined) throw new Error("carry-over test: the providers plugin contributes no carry-over");
	return found;
}

/** Runs `fn` as the server, with a root context. */
const asServer = <T>(fn: (ctx: Parameters<RestoreCarryOver["apply"]>[1]) => Promise<T>) => s.host.root(fn, context);

/** Model provider `provider`'s request API key, as its store authorizes it. */
const apiKeyOf = (provider: ProviderId) =>
	asServer(async (ctx) => (await (await ctx.get(ModelProviderStore, {})).authorize({ provider }, ctx)).auth.apiKey);

/** Every model provider's provider type, by id. */
const providers = () =>
	asServer(async (ctx) => {
		const logins = await (await ctx.get(ModelProviderStore, {})).logins({}, ctx);
		return new Map(logins.map(({ provider, providerType }) => [provider, providerType]));
	});

/** Drops every secret of model provider `provider`: its credential can't be read, as on a restored Pi. */
const unreadable = (provider: ThingId) =>
	asServer(async (ctx) => (await ctx.get(Secrets, {})).keepOnly({ thing: provider }, ctx));

/** The owner makes a model provider of `Kind` named `name` in Pi with API key `key`, following `variable` if given. */
async function made(Kind: typeof Anthropic, name: string, key: string, variable?: string): Promise<ProviderId> {
	const person = await asServer(async (ctx) => (await ctx.get(Things, {})).owner({}, ctx));
	const { attempt } = await holdProviderSignIn(
		s.host,
		{
			person,
			flow: flowOf(Kind),
			credential: { type: "api_key", key },
			...(variable === undefined ? {} : { source: { kind: "env", variable } }),
			provider: "" as ProviderId,
			providerType: "" as ProviderTypeId,
		},
		context,
	);
	const thing = await s.things.make(
		{ kind: Kind.name, name, workspace: s.pi, input: { attempt }, by: { kind: "person", person } },
		context,
	);
	// A thing of a model provider kind.
	return thing as ProviderId;
}

describe("the export", () => {
	it("carries every login whose credential can be read, with its name, type, variable and credential", async () => {
		const work = await made(Anthropic, "Work key", "sk-work", "ANTHROPIC_API_KEY");
		const gone = await made(OpenAI, "Old key", "sk-old");
		await unreadable(gone);
		const record = await asServer(async (ctx) => (await carryOver()).exported(ctx));
		assert.deepEqual(record, [
			{
				provider: work,
				providerType: "anthropic",
				variable: "ANTHROPIC_API_KEY",
				credential: { type: "api_key", key: "sk-work" },
				name: "Work key",
			},
		]);
	});

	it("carries nothing without a login", async () => {
		assert.equal(await asServer(async (ctx) => (await carryOver()).exported(ctx)), null);
	});
});

describe("the apply", () => {
	/** A carried API-key login of the Anthropic kind. */
	const carried = (key: string, variable = ""): JsonValue => [
		{
			provider: "new-pi-provider",
			name: "First start key",
			providerType: "anthropic",
			variable,
			credential: { type: "api_key", key },
		},
	];

	it("puts a login into the model provider of its type that can't be used: its id works again", async () => {
		const restored = await made(Anthropic, "Restored key", "sk-restored");
		await unreadable(restored);
		await asServer(async (ctx) => (await carryOver()).apply(carried("sk-carried", "ANTHROPIC_API_KEY"), ctx));
		assert.equal(await apiKeyOf(restored), "sk-carried", "the restored model provider signs in with the carried key");
		assert.deepEqual([...(await providers()).keys()], [restored], "no model provider is made");
		const source = await asServer(
			async (ctx) =>
				(await (await ctx.get(ModelProviderStore, {})).rows.one.page({ provider: restored }, 1, ctx)).items,
		);
		assert.deepEqual(source[0]?.source, { kind: "env", variable: "ANTHROPIC_API_KEY" }, "its source is carried");
	});

	it("leaves a model provider that holds the login as it is, and a second run changes nothing", async () => {
		const restored = await made(Anthropic, "Restored key", "sk-same");
		const apply = () => asServer(async (ctx) => (await carryOver()).apply(carried("sk-same"), ctx));
		await apply();
		await apply();
		assert.deepEqual([...(await providers()).keys()], [restored]);
		assert.equal(await apiKeyOf(restored), "sk-same");
	});

	it("makes a model provider in Pi for a login with none of its type to take it, never replacing a working one", async () => {
		const working = await made(Anthropic, "Working key", "sk-working");
		const apply = () => asServer(async (ctx) => (await carryOver()).apply(carried("sk-carried"), ctx));
		await apply();
		const after = await providers();
		assert.equal(after.size, 2, "a new model provider is made");
		assert.equal(await apiKeyOf(working), "sk-working", "the working one keeps its key");
		const [added] = [...after.keys()].filter((provider) => provider !== working);
		assert.equal(await apiKeyOf(added!), "sk-carried");
		const name = await asServer(async (ctx) => (await ctx.get(Things, {})).nameOf({ thing: added! }, ctx));
		assert.equal(name, "First start key", "named as on the new Pi");
		await apply();
		assert.equal((await providers()).size, 2, "a second run makes none");
	});
});
