// What the model providers' component tests do in the test process: a provider a person made and signed in to, its
// configuration as its Admin or an owner set it before the case, a sign-in finished again, and the Pi's own models.json.

import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	type PersonId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type AttemptId, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { makeThing, ServerRuntime, Things, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import {
	builtInModelProviders,
	CompatibleKind,
	type ConfigRevision,
	type ModelId,
	type PromptCache,
	type ProviderId,
} from "../contract.ts";
import { ModelProviderAccount, ModelProviderStore } from "../own.server.ts";
import { accountTypeOf } from "../own.ts";
import { catalogs, chatModel, gatewayOf } from "./catalog-service.ts";

/** Where a compatible endpoint of a case is: nothing answers there. */
const NOWHERE = { api: "openai-completions", baseUrl: "http://127.0.0.1:9/v1" };

/** The model provider kind named `name`. */
function kindOf(name: KindName) {
	const Kind = [CompatibleKind, ...builtInModelProviders()].find((each) => each.name === name);
	if (Kind === undefined) throw new Error(`no model provider kind ${name}`);
	return Kind;
}

/** `person`'s finished sign-in of `kind` with an API key, or by OAuth: what its form hands on. */
export async function finishedSignIn(
	kind: KindName,
	person: PersonId,
	by: "key" | "oauth" = "key",
): Promise<AttemptId> {
	const credential =
		by === "key"
			? { type: "api_key", key: "sk-test" }
			: {
					type: "oauth",
					access: "access-1",
					refresh: "refresh-1",
					expires: Date.now() + 3_600_000,
					// A Radius login's own.
					gateway: process.env.PI_ROAM_RADIUS_GATEWAY,
				};
	return caseServer().host.root(
		async (ctx) =>
			(await ctx.get(CredentialSignIns, { person })).hold({ flow: flowOf(kindOf(kind)), credential }, ctx),
		context,
	);
}

/** Makes model provider `name` of `kind` in `workspace` as `person` does, signed in with an API key, or by OAuth. */
export async function signedIn(
	kind: KindName,
	at: { readonly workspace: WorkspaceId; readonly person: PersonId; readonly name: string },
	by: "key" | "oauth" = "key",
): Promise<ProviderId> {
	const { workspace, person, name } = at;
	const attempt = await finishedSignIn(kind, person, by);
	return caseServer().host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const input = kind === CompatibleKind.name ? { attempt, connection: NOWHERE } : { attempt };
		const { thing } = await makeThing(
			things,
			kindOf(kind),
			{ workspace, name, input, by: { kind: "person", person } },
			ctx,
		);
		return thing as ProviderId;
	}, context);
}

/** What a case's provider is set to before its page shows it: all of it but `owners` its Admin may set. */
export type Configuration = {
	readonly connection?: object;
	readonly headers?: Readonly<Record<string, string>>;
	readonly models?: readonly { readonly id: string; readonly [field: string]: unknown }[];
	readonly overrides?: Readonly<Record<string, object>>;
	/** An owner's values: the key's, and headers'. */
	readonly owners?: { readonly key?: string; readonly headers?: Readonly<Record<string, string>> };
};

/** Sets model provider `provider`'s configuration, as the calls of its Configure and the owner's keys do. */
export async function configured(provider: ProviderId, configuration: Configuration): Promise<void> {
	const { connection, headers = {}, models = [], overrides = {}, owners } = configuration;
	await caseServer().host.root(async (ctx) => {
		const store = await ctx.get(ModelProviderStore, {});
		const at = { provider, owner: true } as const;
		if (connection !== undefined) await store.setConnection({ ...at, patch: connection }, ctx);
		for (const [name, value] of Object.entries(headers)) await store.setHeader({ ...at, name, value }, ctx);
		for (const definition of models)
			await store.setModel({ ...at, model: definition.id as ModelId, definition }, ctx);
		for (const [model, patch] of Object.entries(overrides))
			await store.setOverride({ ...at, model: model as ModelId, patch: { ...patch } }, ctx);
		if (owners === undefined) return;
		const revision = async () => (await store.configs.one.page({ provider }, 1, ctx)).items[0]!.revision;
		for (const [name, value] of Object.entries(owners.headers ?? {}))
			await store.setHeaderValue({ provider, name, value, revision: await revision() }, ctx);
		if (owners.key !== undefined)
			await store.setKeyValue({ provider, keyValue: owners.key, revision: await revision() }, ctx);
	}, context);
}

/** Tries a request of `provider` for `model`, as a session's does, with whatever it meets resolving its key. */
export async function requested(provider: ProviderId, kind: KindName, model: string): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		const account = await ctx.get(ModelProviderAccount, { provider, providerType: accountTypeOf(kind)! });
		const bound = await account.bound({ model: model as ModelId }, ctx);
		const store = await ctx.get(ModelProviderStore, {});
		const { revision } = bound!;
		await store.request({ provider, model: model as ModelId, modelRevision: revision }, ctx).catch(() => undefined);
	}, context);
}

/**
 * Writes the Pi's models.json with `providers` (`undefined`: no such file), and waits until the keeper applied it: each
 * entry named as a built-in provider is that provider, kept, in Pi. Answers entry `name`'s provider.
 */
export async function modelsJson(providers: object | undefined, name: string): Promise<ProviderId> {
	const { host, dataDir } = caseServer();
	const path = join(dataDir, "models.json");
	if (providers === undefined) await rm(path, { force: true });
	else await writeFile(path, JSON.stringify({ providers }));
	const { config } = (await host.registry(ServerRuntime, context)).value;
	if (!(await config.check(context)).checked) throw new Error("models.json: its keeper didn't report");
	const pi = await (await host.get(Things, {}, context)).pi({}, context);
	const Kind = builtInModelProviders().find((each) => each.name === `pi.providers.${name}`) ?? CompatibleKind;
	return thingIdFor(pi, Kind, name) as ProviderId;
}

/** Model provider `provider`'s configuration's revision now. */
export async function revisionOf(provider: ProviderId): Promise<ConfigRevision> {
	return caseServer().host.root(async (ctx) => {
		const store = await ctx.get(ModelProviderStore, {});
		return (await store.configs.one.page({ provider }, 1, ctx)).items[0]!.revision;
	}, context);
}

/**
 * Puts `connection` in `provider`'s stored configuration unchecked, as an older Pi may have left one that no longer fits:
 * before anything holds the provider, which reads its row then.
 */
export async function storedUnchecked(provider: ProviderId, connection: object): Promise<void> {
	using db = new DatabaseSync(join(caseServer().dataDir, "server", "store.sqlite"));
	const table = "pi.providers.model-providers:pi.providers.configs";
	const { changes } = db
		.prepare(`UPDATE "${table}" SET connection = ? WHERE provider = ?`)
		.run(JSON.stringify(connection), provider);
	if (changes !== 1) throw new Error(`${provider} has no stored configuration`);
}

/** Has pi.dev answer every provider's live catalog with models of these names, or fail (`catalog-service.ts`). */
export async function liveCatalogs(models: readonly string[] | "down"): Promise<void> {
	const stand = await catalogs();
	const headers = { "last-modified": "Tue, 01 Dec 2099 12:00:00 GMT", etag: '"one"' };
	stand.answer = () => (models === "down" ? { status: 503 } : { status: 200, headers, body: models.map(chatModel) });
}

/** Has the Radius gateway list models of these names, or fail. */
export async function gatewayModels(models: readonly string[] | "down"): Promise<void> {
	const stand = await catalogs();
	stand.answer = ({ url }) =>
		url.pathname !== "/v1/config" ? { status: 404 } : models === "down" ? { status: 500 } : gatewayOf(stand, models);
}

/** Refreshes `provider`'s models, as its Admin's Refresh does. */
export async function refreshed(provider: ProviderId, kind: KindName): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		const account = await ctx.get(ModelProviderAccount, { provider, providerType: accountTypeOf(kind)! });
		await account.refresh({}, ctx);
	}, context);
}

/** Sets `provider`'s prompt cache settings, as its Admin does. */
export async function promptCached(provider: ProviderId, change: Partial<PromptCache>): Promise<void> {
	await caseServer().host.root(
		async (ctx) => (await ctx.get(ModelProviderStore, {})).setPromptCache({ provider, change }, ctx),
		context,
	);
}
