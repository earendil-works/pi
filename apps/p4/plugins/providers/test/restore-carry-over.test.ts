// The model providers' part of a restore's carry-over (`restore-carry-over.ts`), on the providers' test server with the
// carry-over registry served by the test: the export carries every login whose credential can be read (its name,
// provider type, variable and credential), nothing with none; the apply puts a login into the model provider of its type
// whose credential can't be used (its id works again, its source kept), leaves one that holds it as it is (so a second
// run changes nothing), and makes a new model provider in Pi for a login with no such provider, never replacing a
// working one with another credential; two logins of the same key from different sources get one each. Only Pi's own
// model providers count: a project's is neither carried nor replaced.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type JsonValue,
	keyedEntries,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { Things } from "@earendil-works/p4/v1/server";
import { type RestoreCarryOver, RestoreCarryOvers } from "@earendil-works/p4/v1/server/backup";
import { Secrets } from "@earendil-works/p4/v1/server/secrets";
import { BUILT_IN_MODEL_PROVIDERS, type ProviderId, type ProviderTypeId } from "../contract.ts";
import { ModelProviderStore } from "../own.server.ts";
import { holdProviderSignIn, type ProvidersServer, providersServer, storedProviderIds } from "./server-world.ts";

/** The Anthropic, OpenAI (each by an API key) and Amazon Bedrock (by an AWS profile, say) kinds. */
const Anthropic = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "pi.providers.anthropic")!;
const OpenAI = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "pi.providers.openai")!;
const Bedrock = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "pi.providers.amazon-bedrock")!;
const OpenRouter = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "pi.providers.openrouter")!;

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

/** Every readable model provider's credential, by id (`among`: every model provider's thing). */
const providers = () =>
	asServer(async (ctx) => {
		const among = storedProviderIds(s.w);
		const logins = await (await ctx.get(ModelProviderStore, {})).logins({ among }, ctx);
		return new Map(logins.map(({ provider, credential }) => [provider, credential]));
	});

/** Drops every secret of model provider `provider`: its credential can't be read, as on a restored Pi. */
const unreadable = (provider: ThingId) =>
	asServer(async (ctx) => (await ctx.get(Secrets, {})).keepOnly({ thing: provider }, ctx));

/**
 * The owner makes a model provider of `Kind` named `name` in `workspace` (Pi) with API key `key` (a credential as
 * given), following `variable` if given.
 */
async function made(
	Kind: typeof Anthropic,
	name: string,
	key:
		| string
		| { readonly type: "api_key"; readonly env: Record<string, string> }
		| { readonly type: "oauth"; readonly access: string; readonly refresh: string; readonly expires: number },
	variable?: string,
	workspace: WorkspaceId = s.pi,
): Promise<ProviderId> {
	const person = await asServer(async (ctx) => (await ctx.get(Things, {})).owner({}, ctx));
	const { attempt } = await holdProviderSignIn(
		s.host,
		{
			person,
			flow: flowOf(Kind),
			credential: typeof key === "string" ? { type: "api_key", key } : key,
			...(variable === undefined ? {} : { source: { kind: "env", variable } }),
			provider: "" as ProviderId,
			providerType: "" as ProviderTypeId,
		},
		context,
	);
	const thing = await s.things.make(
		{ kind: Kind.name, name, workspace, input: { attempt }, by: { kind: "person", person } },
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

	it("carries only Pi's own model providers, never a private project's", async () => {
		const project = await s.workspace("Private project");
		await s.things.setPrivate({ workspace: project, private: true }, context);
		await made(Anthropic, "Project key", "sk-project", undefined, project);
		assert.equal(await asServer(async (ctx) => (await carryOver()).exported(ctx)), null);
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

	it("leaves a private project's model provider alone, even one that can't be used: Pi gets its own", async () => {
		const project = await s.workspace("Private project");
		await s.things.setPrivate({ workspace: project, private: true }, context);
		const theirs = await made(Anthropic, "Project key", "sk-carried", undefined, project);
		const broken = await made(Anthropic, "Broken project key", "sk-broken", undefined, project);
		await unreadable(broken);
		await asServer(async (ctx) => (await carryOver()).apply(carried("sk-carried"), ctx));
		const after = storedProviderIds(s.w).filter((provider) => provider !== theirs && provider !== broken);
		assert.equal(after.length, 1, "a model provider is made in Pi");
		assert.equal(await apiKeyOf(after[0]!), "sk-carried");
		const where = await asServer(async (ctx) => (await carryOver()).exported(ctx));
		assert.deepEqual(
			(where as { provider: ProviderId }[]).map(({ provider }) => provider),
			after,
			"it is Pi's, not the project's",
		);
	});

	it("tells two Bedrock profiles apart: another profile is another login", async () => {
		const work = await made(Bedrock, "Work profile", { type: "api_key", env: { AWS_PROFILE: "work" } });
		const login = [
			{
				provider: "new-pi-provider",
				name: "Home profile",
				providerType: "amazon-bedrock",
				variable: "",
				credential: { type: "api_key", env: { AWS_PROFILE: "home" } },
			},
		];
		const apply = () => asServer(async (ctx) => (await carryOver()).apply(login, ctx));
		await apply();
		const after = await providers();
		assert.equal(after.size, 2, "the carried profile gets a model provider of its own");
		assert.deepEqual(after.get(work), { type: "api_key", env: { AWS_PROFILE: "work" } }, "the working one is kept");
		await apply();
		assert.equal((await providers()).size, 2, "a second run finds it held");
	});

	it("tells two OpenRouter accounts without a refresh token apart by their access key", async () => {
		const account = (access: string) =>
			({ type: "oauth", access, refresh: "", expires: Number.MAX_SAFE_INTEGER }) as const;
		const first = await made(OpenRouter, "First account", account("or-first"));
		const second = await made(OpenRouter, "Second account", account("or-second"));
		const exported = await asServer(async (ctx) => (await carryOver()).exported(ctx));
		await s.things.remove({ workspace: s.pi, thing: second }, context);
		const apply = () => asServer(async (ctx) => (await carryOver()).apply(exported!, ctx));
		await apply();
		const after = await providers();
		assert.deepEqual(
			[...after.values()].map((credential) => (credential as { access: string }).access).sort(),
			["or-first", "or-second"],
			"the replay keeps both accounts",
		);
		assert.deepEqual(after.get(first), account("or-first"), "the first account is held as it was");
		await apply();
		assert.equal((await providers()).size, 2, "a second run finds both held");
	});

	it("gives a model provider holding the same key the carried login's source", async () => {
		const restored = await made(Anthropic, "Typed key", "sk-same");
		await asServer(async (ctx) => (await carryOver()).apply(carried("sk-same", "ANTHROPIC_API_KEY"), ctx));
		assert.deepEqual([...(await providers()).keys()], [restored], "no model provider is made");
		const rows = await asServer(
			async (ctx) =>
				(await (await ctx.get(ModelProviderStore, {})).rows.one.page({ provider: restored }, 1, ctx)).items,
		);
		assert.deepEqual(rows[0]?.source, { kind: "env", variable: "ANTHROPIC_API_KEY" });
	});

	it("gives a typed key and a copy following a variable one model provider each, stable on a second run", async () => {
		const login = (provider: string, variable: string) => ({
			provider,
			name: variable === "" ? "Typed key" : "Following key",
			providerType: "anthropic",
			variable,
			credential: { type: "api_key", key: "sk-same" },
		});
		const both = [login("typed-provider", ""), login("following-provider", "ANTHROPIC_API_KEY")];
		const apply = () => asServer(async (ctx) => (await carryOver()).apply(both, ctx));
		const sources = () =>
			asServer(async (ctx) => {
				const store = await ctx.get(ModelProviderStore, {});
				const found = new Map<ProviderId, string>();
				for (const provider of storedProviderIds(s.w)) {
					const [row] = (await store.rows.one.page({ provider }, 1, ctx)).items;
					found.set(provider, row?.source?.kind === "env" ? row.source.variable : "");
				}
				return found;
			});
		await apply();
		const first = await sources();
		assert.deepEqual([...first.values()].sort(), ["", "ANTHROPIC_API_KEY"], "one model provider per source");
		await apply();
		assert.deepEqual(await sources(), first, "a second run changes nothing");
		const changed = await asServer(async (ctx) =>
			(await ctx.get(ModelProviderStore, {})).keyChanged({ variable: "ANTHROPIC_API_KEY", key: "sk-rotated" }, ctx),
		);
		assert.equal(changed.changed, true);
		const typed = [...first].find(([, variable]) => variable === "")![0];
		const following = [...first].find(([, variable]) => variable !== "")![0];
		assert.equal(await apiKeyOf(typed), "sk-same", "the typed login keeps its key");
		assert.equal(await apiKeyOf(following), "sk-rotated", "only the following login takes the variable's key");
	});

	for (const order of ["typed first", "following first"] as const) {
		it(`gives a login following a variable the model provider following it, the typed one another (${order})`, async () => {
			const following = await made(Anthropic, "Following key", "sk-old-following", "ANTHROPIC_API_KEY");
			const typed = await made(Anthropic, "Typed key", "sk-old-typed");
			await unreadable(following);
			await unreadable(typed);
			const login = (provider: string, key: string, variable: string) => ({
				provider,
				name: "First start key",
				providerType: "anthropic",
				variable,
				credential: { type: "api_key", key },
			});
			const both = [
				login("typed-provider", "sk-typed", ""),
				login("following-provider", "sk-following", "ANTHROPIC_API_KEY"),
			];
			if (order === "following first") both.reverse();
			await asServer(async (ctx) => (await carryOver()).apply(both, ctx));
			assert.deepEqual(
				[...(await providers()).keys()].sort(),
				[following, typed].sort(),
				"no model provider is made",
			);
			assert.equal(await apiKeyOf(following), "sk-following", "the one following the variable takes its login");
			assert.equal(await apiKeyOf(typed), "sk-typed", "the typed login takes the other");
		});
	}

	for (const order of ["first variable's login first", "other variable's login first"] as const) {
		it(`reserves each login's own variable before another's key match (${order})`, async () => {
			// A typed key that works, and one following the first variable that can't be used.
			const typed = await made(Anthropic, "Typed key", "sk-same");
			const following = await made(Anthropic, "Following key", "sk-old", "ANTHROPIC_API_KEY");
			await unreadable(following);
			const login = (provider: string, variable: string) => ({
				provider,
				name: "First start key",
				providerType: "anthropic",
				variable,
				credential: { type: "api_key", key: "sk-same" },
			});
			const both = [login("first-provider", "ANTHROPIC_API_KEY"), login("other-provider", "OTHER_API_KEY")];
			if (order === "other variable's login first") both.reverse();
			await asServer(async (ctx) => (await carryOver()).apply(both, ctx));
			assert.deepEqual(
				[...(await providers()).keys()].sort(),
				[typed, following].sort(),
				"no model provider is made",
			);
			const sourceOf = (provider: ProviderId) =>
				asServer(async (ctx) => {
					const store = await ctx.get(ModelProviderStore, {});
					const [row] = (await store.rows.one.page({ provider }, 1, ctx)).items;
					return row?.source?.kind === "env" ? row.source.variable : "";
				});
			assert.equal(
				await sourceOf(following),
				"ANTHROPIC_API_KEY",
				"the one following the variable keeps following it",
			);
			assert.equal(await apiKeyOf(following), "sk-same", "and takes its login");
			assert.equal(await sourceOf(typed), "OTHER_API_KEY", "the typed key takes the other login's source");
		});
	}

	it("gives two carried logins of the same key and source one model provider each, never one between them", async () => {
		const restored = await made(Anthropic, "Restored key", "sk-same");
		const login = (provider: string) => ({
			provider,
			name: "First start key",
			providerType: "anthropic",
			variable: "",
			credential: { type: "api_key", key: "sk-same" },
		});
		const apply = () => asServer(async (ctx) => (await carryOver()).apply([login("first"), login("second")], ctx));
		await apply();
		const after = await providers();
		assert.equal(after.size, 2, "the second login gets a model provider of its own");
		assert.ok(after.has(restored), "the restored one holds the first");
		assert.deepEqual(
			[...after.values()],
			[
				{ type: "api_key", key: "sk-same" },
				{ type: "api_key", key: "sk-same" },
			],
		);
		await apply();
		assert.equal((await providers()).size, 2, "a second run finds each held");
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
