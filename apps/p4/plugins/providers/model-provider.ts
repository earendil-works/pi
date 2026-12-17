// The configurable model provider kinds on the server: a built-in kind (`serveBuiltInKind`) and the compatible kind
// (`serveCompatibleKind`), each object over the model providers' store, its account and its configuration
// (`ProviderSetup`), their members shared (`providerMembers`). `authorize` needs Use; `signInAgain` and `refreshModels` need Manage;
// the configuration's members need Configure, `signInAt` Sign in. Its `making` hook has the store keep the maker's own
// finished sign-in through Auth before the make commits.
//
// A request is authorized for the model and the revision of its definition it was built from (`ModelProviderV5`): the
// account's current revision of the model is checked before the store resolves the key under the configuration
// revision the model was composed from, and again after, so a request never pairs one configuration's definition with
// another's auth. A holder of version 4 (`authorize({})`) is answered only while the provider has no configuration:
// exactly today's request. A provider whose key or a header is an owner's value takes owners' configuration changes
// only (`OwnerAccess`, checked again by the store).

import {
	type Caller,
	type Ctx,
	callerKeyOf,
	constant,
	type FacetHost,
	invalid,
	type JsonValue,
	type P4Principal,
	type PersonId,
	PluginError,
	type Self,
	until,
	type Watchable,
} from "@earendil-works/p4/v1";
import { type AttemptId, type FlowName, flowOf } from "@earendil-works/p4/v1/auth";
import { OwnerAccess, thingServer } from "@earendil-works/p4/v1/server";
import { schemaProblem } from "./check-config.ts";
import { parseConfigValue, variablesOf } from "./config-value.ts";
import type { ModelProviderType } from "./contract.server.ts";
import {
	COMPATIBLE_NAME,
	COMPATIBLE_TYPE,
	CompatibleKind,
	type ConfigRevision,
	type ConnectionPatch,
	DEFAULT_PROMPT_CACHE,
	type HeaderShown,
	type LoginSourceInfo,
	type LoginSourceInfoV7,
	type LoginSourceInfoV8,
	type ModelCatalog,
	type ModelId,
	type ModelProviderInfo,
	type ModelsRefreshedAt,
	type ModelView,
	NO_CONFIG,
	type PromptCacheChange,
	type ProviderConfigView,
	type ProviderId,
	type RequestAuth,
	type RequestProblem,
} from "./contract.ts";
import { messages } from "./messages.ts";
import {
	type BoundDefinition,
	type EffectiveSetup,
	ModelProviderAccount,
	type ModelProviderRow,
	ModelProviderStore,
	ProviderSetup,
	type StoredConfig,
} from "./own.server.ts";
import { type BuiltInModelProvider, NOT_OFFERED } from "./own.ts";
import { providersPlugin } from "./plugin.ts";
import { entryOf, fileKeyOf, sameRoute, setupConfig, setupRevision, setupRoute } from "./provider-config.ts";
import { refusal } from "./provider-request.ts";

/** Who makes or signs in again: a person (a credential is a person's decision), by their id. */
type By = { readonly kind: string; readonly person?: PersonId };

/** Serves built-in model provider kind `Kind`, of pi-ai's provider `type` (its flow is named as the kind). */
export function serveBuiltInKind(
	host: FacetHost<P4Principal>,
	Kind: BuiltInModelProvider,
	type: ModelProviderType,
): void {
	// A model provider kind's flow is named as the kind.
	const flow = flowOf(Kind);
	thingServer(host, Kind, {
		// Device policy may restrict making providers (`make`, by the kind's entry or the interface's).
		policy: { restrict: {} },
		implement: ({ thing: provider, caller, self }) => {
			const { store, account, members } = providerMembers(provider, caller, type, flow, self);
			return {
				...members,
				// Its account's: its own catalog's (OpenRouter, Radius) or its provider's, shared by its provider's accounts.
				modelsRefreshedAt: account.refreshedAt,
				refreshModels: (_args, ctx) => account.refresh({}, ctx),
				signInAgain: async ({ attempt }, ctx) => {
					// A person's own sign-in comes with no source: its credential is used as stored from now on.
					await store.replace(
						{ provider, providerType: type.providerType, person: personOf(caller, flow), flow, attempt },
						ctx,
					);
					return null;
				},
			};
		},
		/** Fixes the credential source before the make commits. */
		making: async ({ thing: provider, input, by, kept }, ctx) => {
			const store = await ctx.get(ModelProviderStore, {});
			// A kept provider's key is its file entry's, or a sign-in later: its make holds none.
			if (kept !== null) {
				await store.createKept({ provider, providerType: type.providerType }, ctx);
				return;
			}
			const person = personOf(by, flow);
			if (input.attempt === undefined) {
				throw invalid("args", `providers: a person signs in to ${flow}`, {
					message: messages.message("noAttempt"),
				});
			}
			await store.create({ provider, providerType: type.providerType, person, flow, attempt: input.attempt }, ctx);
		},
		/** Removes Provider-owned metadata; the credential follows the Thing's lifecycle. */
		deleted: async (provider, ctx) => {
			await (await ctx.get(ModelProviderStore, {})).remove({ provider }, ctx);
		},
		// Versions 2 to 7 knew a stored key and a variable's: a key from an owner's value or none shows as stored.
		// Version 8 also knew the login import's variable: today's sources are among its own.
		accepts: {
			8: { state: { source: sourceV8 } },
			2: { state: { source: sourceV7 } },
			3: { state: { source: sourceV7 } },
			4: { state: { source: sourceV7 } },
			5: { state: { source: sourceV7 } },
			6: { state: { source: sourceV7 } },
			7: { state: { source: sourceV7 } },
		},
	});
}

/** The pi-ai provider a configurable kind's object answers for: its id (`COMPATIBLE_TYPE` for a compatible endpoint) and name. */
type ProviderOf = Pick<ModelProviderType, "providerType" | "name">;

/**
 * The members every configurable model provider kind has (the built-in kinds' version 8, the compatible kind's 1) for
 * `caller`'s object of model provider `provider` of pi-ai provider `type`, signing in through `flow`: its `info`,
 * models, source, last request's problem, configuration and its setters, prompt cache, `authorize` bound to a model's
 * definition and `signInAt` (`members`); and the store, account and setup they read, for each kind's own refresh and
 * sign-in again.
 */
function providerMembers(
	provider: ProviderId,
	caller: Caller,
	type: ProviderOf,
	flow: FlowName,
	self: Self<P4Principal>,
) {
	const store = self.get(ModelProviderStore, {});
	const account = self.get(ModelProviderAccount, { provider, providerType: type.providerType });
	const setup = self.get(ProviderSetup, { provider }).setup;
	const row = self.liveQuery(store.rows.one, { provider }, { first: 1 });
	/** The caller's configuration change through `change`, as an owner or not; answers it as Configure shows it. */
	const configure = async (
		change: (owner: boolean) => Promise<StoredConfig>,
		ctx: Ctx<P4Principal>,
	): Promise<ProviderConfigView> => storedView(await change(await isOwner(caller, ctx)));
	const members = {
		info: infoOf(self, row, account.catalog, setup, type),
		// Read whole: a model list shows every model of its provider.
		models: self.list("models", account.rows).value,
		// A thing whose row is gone (removed with it a moment ago) has no source left: its stored one.
		source: self.derive([row, setup], ([{ rows }, now]) => sourceInfo(rows[0], now)),
		// The last request's problem while the configuration it met is the one now.
		problem: self.derive([store.problems, setup], ([problems, now]): RequestProblem => {
			const found = Object.hasOwn(problems, provider) ? problems[provider] : undefined;
			return found !== undefined && found.revision === setupRevision(now) ? found.problem : null;
		}),
		// The view of a stored configuration is JSON (`unknown` in its schema).
		config: () => self.derive([setup], ([now]) => configView(provider, now) as ProviderConfigView & JsonValue),
		// A thing whose row is gone has the defaults left.
		promptCache: self.derive([row], ([{ rows }]) => rows[0]?.promptCache ?? DEFAULT_PROMPT_CACHE),
		setPromptCache: (change: PromptCacheChange, ctx: Ctx<P4Principal>) =>
			store.setPromptCache({ provider, change }, ctx),
		authorize: async (
			{ model, revision }: { readonly model?: ModelId; readonly revision?: string },
			ctx: Ctx<P4Principal>,
		): Promise<RequestAuth> => {
			// A holder of version 4 names neither: today's request, while there is no configuration (the store checks it
			// again before and after the key is resolved).
			if (model === undefined && revision === undefined) {
				if (setup.value.kind !== "none") throw refusal("needs-model", provider, messages.message("needsModel"));
				return store.authorize({ provider }, ctx);
			}
			if (model === undefined || revision === undefined) {
				throw invalid("args", `providers: ${provider}: a request names its model and its revision, or neither`);
			}
			const before = checked(await account.bound({ model }, ctx), provider, model, revision);
			// The configuration the definition was composed from binds the key's resolution.
			try {
				const auth = await store.request({ provider, model, revision: before.setup, modelRevision: revision }, ctx);
				checked(await account.bound({ model }, ctx), provider, model, revision);
				return auth;
			} catch (error) {
				if (!isStale(error)) throw error;
			}
			// The configuration moved during the resolution (a new key, a header): a model whose definition is still the
			// one the request was built from is resolved once more from the configuration now; one whose definition moved
			// (in the configuration or its catalog alone) is `stale` (the worker takes the new definition).
			checked(await account.bound({ model }, ctx), provider, model, revision);
			await until(setup, (now) => setupRevision(now) !== before.setup, ctx);
			const now = checked(await account.bound({ model }, ctx), provider, model, revision);
			const auth = await store.request({ provider, model, revision: now.setup, modelRevision: revision }, ctx);
			checked(await account.bound({ model }, ctx), provider, model, revision);
			return auth;
		},
		model: async ({ model }: { readonly model: ModelId }, ctx: Ctx<P4Principal>): Promise<ModelView> => {
			const found = await account.model({ model }, ctx);
			if (found === null) throw notOffered(provider, model);
			return found;
		},
		setConnection: (patch: ConnectionPatch, ctx: Ctx<P4Principal>) =>
			configure((owner) => store.setConnection({ provider, owner, patch }, ctx), ctx),
		setHeader: ({ name, value }: { readonly name: string; readonly value: string | null }, ctx: Ctx<P4Principal>) =>
			configure((owner) => store.setHeader({ provider, owner, name, value }, ctx), ctx),
		setModel: (
			{ model, definition }: { readonly model: ModelId; readonly definition: Record<string, unknown> | null },
			ctx: Ctx<P4Principal>,
		) => configure((owner) => store.setModel({ provider, owner, model, definition }, ctx), ctx),
		setOverride: (
			{ model, patch }: { readonly model: ModelId; readonly patch: Record<string, unknown> },
			ctx: Ctx<P4Principal>,
		) => configure((owner) => store.setOverride({ provider, owner, model, patch }, ctx), ctx),
		replaceConfig: (
			{ config, revision }: { readonly config: Record<string, unknown>; readonly revision: ConfigRevision },
			ctx: Ctx<P4Principal>,
		) => configure((owner) => store.replaceConfig({ provider, owner, config, revision }, ctx), ctx),
		signInAt: async (
			{ attempt, revision }: { readonly attempt: AttemptId; readonly revision: ConfigRevision },
			ctx: Ctx<P4Principal>,
		) => {
			const person = personOf(caller, flow);
			await store.signInAt(
				{ signIn: { provider, providerType: type.providerType, person, flow, attempt }, revision },
				ctx,
			);
			return null;
		},
	};
	return { store, account, setup, members };
}

/** The compatible kind's pi-ai provider id and the name everyone let in sees: a stable label, never its address. */
const COMPATIBLE: ProviderOf = { providerType: COMPATIBLE_TYPE, name: COMPATIBLE_NAME };

/** A compatible endpoint's models have no live catalog: nothing to refresh. Never changed. */
const NO_CATALOG: ModelsRefreshedAt = { kind: "none" };

/**
 * Serves the compatible kind (`CompatibleKind`) on `host`: the members every configurable kind has, no catalog to
 * refresh, a sign-in again for the configuration's address now; made with its connection and the maker's key.
 */
export function serveCompatibleKind(host: FacetHost<P4Principal>): void {
	const flow = flowOf(CompatibleKind);
	thingServer(host, CompatibleKind, {
		// Device policy may restrict making compatible endpoints (`make`, by the kind's entry or the interface's).
		policy: { restrict: {} },
		implement: ({ thing: provider, caller, self }) => {
			const { store, members } = providerMembers(provider, caller, COMPATIBLE, flow, self);
			return {
				...members,
				modelsRefreshedAt: constant(NO_CATALOG),
				refreshModels: async () => {
					throw invalid("args", `providers: ${provider} has no catalog to refresh`, {
						message: messages.message("noModelsRefresh"),
					});
				},
				// Its key is always for its configured address: signed in at the configuration as it is now.
				// As the built-in kinds': the default route only, so always refused for an endpoint (its address is
				// configured); Settings signs in at the revision the person saw (`signInAt`).
				signInAgain: async ({ attempt }, ctx) => {
					const person = personOf(caller, flow);
					await store.replace({ provider, providerType: COMPATIBLE_TYPE, person, flow, attempt }, ctx);
					return null;
				},
			};
		},
		/** Writes its connection, its first configuration, with the maker's key for it, before the make commits. */
		making: async ({ thing: provider, input, by, kept }, ctx) => {
			const store = await ctx.get(ModelProviderStore, {});
			// A kept endpoint's connection and key are its file entry's: its make holds neither.
			if (kept !== null) {
				await store.createKept({ provider, providerType: COMPATIBLE_TYPE }, ctx);
				return;
			}
			const person = personOf(by, flow);
			const { connection, attempt } = input;
			if (connection === undefined || attempt === undefined) {
				throw invalid("args", `providers: a compatible endpoint is made with its address and a key`, {
					message: messages.message("noAttempt"),
				});
			}
			await store.createConnected(
				{ signIn: { provider, providerType: COMPATIBLE_TYPE, person, flow, attempt }, connection },
				ctx,
			);
		},
		/** Removes its row and configuration; the credential follows the Thing's lifecycle. */
		deleted: async (provider, ctx) => {
			await (await ctx.get(ModelProviderStore, {})).remove({ provider }, ctx);
		},
		// Version 1 also knew the login import's variable: today's sources are among its own.
		accepts: { 1: { state: { source: sourceV8 } } },
	});
}

/** `source` as versions 2 to 7 show it: a key from an owner's value, or none, as stored. */
function sourceV7(source: LoginSourceInfo): LoginSourceInfoV7 {
	return source.kind === "stored" ? source : STORED_INFO;
}

/** `source` as version 8 shows it: the same (it knew every source there is now). */
function sourceV8(source: LoginSourceInfo): LoginSourceInfoV8 {
	return source;
}

/** A stored key, as everyone let in sees it. */
const STORED_INFO = { kind: "stored" } as const;

/** Only a person supplies or replaces a model provider's credential. */
function personOf(by: By, flow: FlowName): PersonId {
	if (by.kind !== "person" || by.person === undefined) {
		throw invalid("args", `providers: a person signs in to ${flow}`, { message: messages.message("noAttempt") });
	}
	return by.person;
}

/** Whether `caller` is one of the Pi's owners now: a person with the owner flag; an agent or the server never is. */
async function isOwner(caller: Caller, ctx: Ctx<P4Principal>): Promise<boolean> {
	if (caller.kind !== "person") return false;
	return (await ctx.get(OwnerAccess, { callerKey: callerKeyOf(caller) })).owner.value;
}

/**
 * Model `model`'s definition now (`now`; `null`: not offered), refused unless it is at `revision`, the one the request
 * was built from.
 */
function checked(now: BoundDefinition | null, provider: ProviderId, model: ModelId, revision: string): BoundDefinition {
	if (now === null) throw notOffered(provider, model);
	if (now.revision !== revision) throw refusal("stale", provider, messages.message("configStale"));
	return now;
}

/** Whether `error` is the store's refusal of a configuration revision it no longer is at. */
function isStale(error: unknown): boolean {
	return error instanceof PluginError && error.code === STALE;
}

/** The store's refusal of a stale configuration revision (`pi.providers.stale`). */
const STALE = providersPlugin.id("stale");

/** The refusal of a model the provider doesn't offer now. */
function notOffered(provider: ProviderId, model: ModelId): PluginError {
	return new PluginError(NOT_OFFERED, `providers: ${provider} offers no model ${model} here`, {
		message: messages.message("notOffered"),
	});
}

/**
 * Where `row`'s key comes from as everyone let in sees it: a kept provider's file key (setup `setup` declaring one) or
 * an owner's key value, each with the variables it reads and whether it runs a command (never its text), none, or the
 * stored credential. A thing whose row is gone (removed with it a moment ago) has its stored one.
 */
function sourceInfo(row: ModelProviderRow | undefined, setup: EffectiveSetup): LoginSourceInfo {
	const fileKey = fileKeyOf(setup);
	if (fileKey !== undefined) {
		const ref = parseConfigValue(fileKey);
		return { kind: "config-value", where: "file", variables: variablesOf(ref), command: ref.kind === "command" };
	}
	if (row === undefined) return STORED_INFO;
	switch (row.keyFrom) {
		case "config-value":
			return { kind: "config-value", where: "app", variables: row.keyVariables, command: row.keyCommand };
		case "none":
			return { kind: "none" };
		case "secret":
			return STORED_INFO;
	}
}

/**
 * Model provider `provider`'s configuration in setup `setup` as Configure shows it (see `storedView`); a kept one's
 * with every header present only, the provider's and its models' (a file's values never leave the server).
 */
function configView(provider: ProviderId, setup: EffectiveSetup): ProviderConfigView {
	const config = setupConfig(provider, setup);
	if (config === undefined) return EMPTY_VIEW;
	if (setup.kind !== "file") return storedView(config);
	const view = storedView(config);
	return {
		...view,
		headers: config.headers.map(({ name }) => ({ name, kind: "set" })),
		models: view.models.map(headersPresent),
		modelOverrides: Object.fromEntries(
			Object.entries(view.modelOverrides).map(([model, override]) => [model, headersPresent(override)]),
		),
	};
}

/** `record` (a custom model or an override) with each of its headers' values replaced by `(set)`. */
function headersPresent(record: Record<string, unknown>): Record<string, unknown> {
	if (record.headers === undefined) return record;
	// Checked against pi's entry: headers by name, each a string.
	const names = Object.keys(record.headers as Record<string, string>);
	return { ...record, headers: Object.fromEntries(names.map((name) => [name, "(set)"])) };
}

/**
 * Configuration `config` as Configure shows it: its connection's fields, its headers (an owner's value without its
 * text), custom models and overrides, whether it still fits pi's entry, and its revision.
 */
function storedView(config: StoredConfig): ProviderConfigView {
	const { baseUrl, api, compat, authHeader } = config.connection;
	const problem = schemaProblem(entryOf(config));
	return {
		// The connection's fields as checked at their write (`checkConfig`: pi's entry), shown as they are.
		connection: {
			...(typeof baseUrl === "string" ? { baseUrl } : {}),
			...(typeof api === "string" ? { api } : {}),
			...(compat !== null && typeof compat === "object" ? { compat: compat as Record<string, unknown> } : {}),
			...(typeof authHeader === "boolean" ? { authHeader } : {}),
		},
		headers: config.headers.map(headerShown),
		models: [...config.models],
		modelOverrides: { ...config.overrides },
		problems: problem === undefined ? [] : [{ at: "/", message: problem }],
		revision: config.revision,
	};
}

/** No configuration, as Configure shows it. Never changed. */
const EMPTY_VIEW: ProviderConfigView = {
	connection: {},
	headers: [],
	models: [],
	modelOverrides: {},
	problems: [],
	revision: NO_CONFIG,
};

/** A stored header as Configure shows it: a plain one with its value, an owner's without its text. */
function headerShown(header: StoredConfig["headers"][number]): HeaderShown {
	if (header.kind === "plain") return { name: header.name, kind: "plain", value: header.value };
	const ref = parseConfigValue(header.value);
	return { name: header.name, kind: "config-value", variables: variablesOf(ref), command: ref.kind === "command" };
}

/**
 * A model provider's `info`: its row (`row`: how it signed in, whether it needs sign-in again: also a stored credential
 * signed in for another route than its configuration gives now), and whether its account's models can be listed
 * (`catalog`, its account's).
 */
function infoOf(
	self: Self<P4Principal>,
	row: Watchable<{ readonly rows: readonly ModelProviderRow[] }>,
	catalog: Watchable<ModelCatalog>,
	setup: Watchable<EffectiveSetup>,
	type: ProviderOf,
): Watchable<ModelProviderInfo> {
	return self.derive([row, catalog, setup], ([{ rows }, models, now]): ModelProviderInfo => {
		const found = rows[0];
		const elsewhere = found?.keyFrom === "secret" && !sameRoute(found.signedFor, setupRoute(now));
		return {
			providerType: type.providerType,
			providerName: type.name,
			method: found?.method ?? "api_key",
			status: statusOf(found, elsewhere, now),
			catalog: models,
		};
	});
}

/**
 * A provider's status from its row `found` (a credential signed in `elsewhere` than its route now) and its setup `now`: a
 * kept one's entry not in force, a thing whose row is gone (removed with it a moment ago) and a stored credential for
 * another route need signing in again; a kept one's key declared in its file is signed in, whatever the row holds.
 */
function statusOf(
	found: ModelProviderRow | undefined,
	elsewhere: boolean,
	now: EffectiveSetup,
): ModelProviderInfo["status"] {
	if (now.kind === "pending" || found === undefined) return "signInAgain";
	if (fileKeyOf(now) !== undefined) return "signedIn";
	return elsewhere ? "signInAgain" : found.status;
}
