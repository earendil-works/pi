// One model provider's account on the server (`ModelProviderAccount`): its models, when they were last refreshed, and
// a Refresh. Most logins show their provider's live catalog (`ProviderCatalog`) cut to their account's ids; the cut is
// made from the live catalog when a credential is written, and applies to the catalog as it is now. An OpenRouter or
// Radius login shows its own catalog once it has one (`account-catalog.ts`, fetched and refreshed while the account is
// held), its provider's catalog until then. The object goes live with its catalog (no holder reads an account before it
// knows its models); a provider whose module won't load is told as data, so a session's list never waits for it. A
// catalog's models are shared by every account of its provider, each one's summary made once by the catalog and its
// plain definition once here, at the first account that asks for it, so a model no account uses is never copied, unless
// a Settings part reads every listed model's definition for its prompt cache tiers (`ModelProviderPromptCache`: again
// at each change of the models, at the catalog's rate).
//
// The account's models are its cut composed with its configuration (`ProviderSetup`) in pi's order (`compose.ts`),
// once per change of its cut or its configuration: a change of its row that keeps the cut (a refresh's status, its
// prompt cache) composes nothing. A model the configuration doesn't touch keeps its catalog object and summary. Each
// composed model object has a revision (a uuidv7, made at its first use), and each composed list one (`defined`), so
// a request is authorized only for the definition it was built from and a worker fetches the models in use again
// when they changed. A configuration that doesn't compose (a custom model without an API), or a stored one that no
// longer fits pi's entry, fails the account's catalog with its reason: no models.
//
// Its image and classifier models (`typed`) are its catalog's, uncut and unconfigured but for the connection's
// `baseUrl` (models.json describes chat models alone), and left out where a chat model has their id: a definition and
// a request's revision are looked up by id.

import {
	type Api,
	type Ctx,
	constant,
	epochOf,
	type FacetHost,
	type JsonValue,
	type MessageData,
	type Model,
	type PiRoamPrincipal,
	uuidv7,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { type AnyModel, isModelType, type ModelTypeMap } from "@earendil-works/pi-roam/v1/server";
import {
	catalogSourceOf,
	OwnCatalog,
	type OwnCatalogKind,
	type OwnState,
	ownCatalogKindOf,
	shownCatalog,
} from "./account-catalog.ts";
import type { AccountCatalog } from "./catalog-models.ts";
import { schemaProblem } from "./check-config.ts";
import { composeModels, type ModelsConfig } from "./compose.ts";
import {
	COMPATIBLE_TYPE,
	type ConfigRevision,
	type ModelCatalog,
	type ModelFields,
	type ModelId,
	type ModelInfo,
	type ModelsRefreshedAt,
	type ModelView,
	NO_CONFIG,
	type ProviderId,
	type ProviderTypeId,
	type TypedModelInfo,
} from "./contract.ts";
import { keyDigest, keySourceOf } from "./key-source.ts";
import { messages } from "./messages.ts";
import { modelDefinition, modelInfo, typedModelInfo } from "./model-definitions.ts";
import { modelRows } from "./model-rows.ts";
import {
	type BoundDefinition,
	type EffectiveSetup,
	ModelProviderAccount,
	type ModelProviderRow,
	ModelProviderStore,
	ProviderCatalog,
	type ProviderCatalogModels,
	ProviderSetup,
} from "./own.server.ts";
import { refreshFailed } from "./provider-catalog.ts";
import { entryOf, fileKeyOf, sameRoute, setupConfig, setupRevision, setupRoute } from "./provider-config.ts";
import { needsSignIn } from "./stored-credential.ts";

/** A provider's listed catalog: each model (pi-ai's `Model`) with its summary. */
type Listed = readonly { readonly model: Model<Api>; readonly info: ModelInfo }[];

/** An image or classifier model of pi-ai's. */
type TypedModel = ModelTypeMap["image" | "classifier"];

/** Serves `ModelProviderAccount` on `host`. */
export function serveModelProviderAccount(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ModelProviderAccount, ({ provider, providerType }, self) => {
		const store = self.get(ModelProviderStore, {});
		const row = self.liveQuery(store.rows.one, { provider }, { first: 1 });
		const providerCatalog = self.get(ProviderCatalog, { providerType });
		const setup = self.get(ProviderSetup, { provider }).setup;
		const kind = ownCatalogKindOf(providerType);
		const own = kind === undefined ? undefined : ownCatalogOf(kind);
		/** The login's own catalog as shown now (`null`: none, or its logins have none). */
		const savedNow = () => own?.shown() ?? null;
		// Which own catalog is shown, as a value the models derive from (none for a provider whose logins have none).
		const savedKey = own?.shownAt ?? NO_SAVED;
		// The ids of the row's models as a set, made again only when the row's list is another (a definition is a keyed
		// read, never a walk of the cut).
		let ids: { readonly of: readonly ModelId[]; readonly has: ReadonlySet<string> } | undefined;
		const hasOf = (of: readonly ModelId[] | null) => {
			if (of === null) return null;
			if (ids?.of !== of) ids = { of, has: new Set(of) };
			return ids.has;
		};
		// The saved catalog's models listed, made again only when the saved catalog is another.
		let savedListed: { readonly of: AccountCatalog; readonly cut: Cut } | undefined;
		const cutOfSaved = (saved: AccountCatalog) => {
			if (savedListed?.of !== saved) savedListed = { of: saved, cut: savedCut(saved) };
			return savedListed.cut;
		};
		/**
		 * The account's models, when its row is one of `providerType`: its own catalog (`saved`) when it has one, else its
		 * provider's catalog when it lists models, cut by the row's ids.
		 */
		const cutOf = (rows: readonly ModelProviderRow[], saved: AccountCatalog | null, now: ProviderCatalogModels) => {
			const found = rows[0];
			if (found === undefined || found.providerType !== providerType) return undefined;
			if (saved !== null) return cutOfSaved(saved);
			// A compatible endpoint has no catalog: its models are its configuration's alone.
			if (providerType === COMPATIBLE_TYPE) return NO_CATALOG_CUT;
			if (now.kind !== "listed") return undefined;
			// The catalog's models are pi-ai's (`unknown` in its schema: `ProviderCatalog` puts them there).
			return { listed: now.models as Listed, has: hasOf(found.models), typed: now.typed as readonly TypedModel[] };
		};
		// Composed once per change of the cut or the setup, the same object for each member's derive of them (a composition
		// is no JSON, so no member of its own).
		/** The composition last made: the same while its cut and its setup are. */
		let composed: Composition | undefined;
		/** The failed composition of the pending setup seen last. */
		let pending: { readonly of: EffectiveSetup; readonly composition: Composition } | undefined;
		/** The account's models: its cut (none: no models) composed with setup `now`, made again only when either is another. */
		const compositionOf = (cut: Cut | undefined, now: EffectiveSetup): Composition => {
			if (cut === undefined) return NO_COMPOSITION;
			// A kept provider whose entry isn't in force offers nothing: its account fails with why.
			if (now.kind === "pending") {
				if (pending?.of !== now)
					pending = {
						of: now,
						composition: { ...NO_COMPOSITION, result: { kind: "failed", reason: now.reason } },
					};
				return pending.composition;
			}
			// The same configuration is the same revision (`NO_CONFIG`: none), whichever read of it this is.
			const revision = setupRevision(now);
			if (
				composed?.listed === cut.listed &&
				composed.has === cut.has &&
				composed.typed === cut.typed &&
				composed.revision === revision
			) {
				return composed;
			}
			composed = compose(providerType, cut, provider, now);
			return composed;
		};
		/** The composition now, for a method (the values its derive reads, read now). */
		const compositionNow = () =>
			compositionOf(cutOf(row.value.rows, savedNow(), providerCatalog.models.value), setup.value);
		/** Model `model` of the composition now, a chat or a typed one (`undefined`: none such, or no models). */
		const modelNow = (model: ModelId) => {
			const now = compositionNow();
			if (now.result.kind !== "models") return undefined;
			return { now, found: now.result.byId.get(model) ?? now.result.typedById.get(model) };
		};
		return {
			// A row change that keeps the cut (a refresh's status) splices nothing: the summaries are the catalog's objects.
			rows: modelRows(
				self,
				self.derive([row, savedKey, providerCatalog.models, setup], ([{ rows }, _shown, now, current]) => {
					const { result } = compositionOf(cutOf(rows, savedNow(), now), current);
					return result.kind === "models" ? result.infos : NO_MODELS;
				}),
			),
			typed: self.derive([row, savedKey, providerCatalog.models, setup], ([{ rows }, _shown, now, current]) => {
				const { result } = compositionOf(cutOf(rows, savedNow(), now), current);
				return result.kind === "models" ? result.typedInfos : NO_TYPED;
			}),
			catalog: self.derive(
				[row, savedKey, providerCatalog.models, setup],
				([{ rows }, _shown, now, setupNow]): ModelCatalog => {
					const current = compositionOf(cutOf(rows, savedNow(), now), setupNow);
					if (current.result.kind === "failed") {
						return { kind: "failed", message: current.result.reason, details: "" };
					}
					const found = rows[0];
					return found?.providerType === providerType && savedNow() === null && now.kind === "failed"
						? now
						: LISTED;
				},
			),
			refreshedAt: own?.refreshedAt ?? providerCatalog.refreshedAt,
			defined: self.derive([row, savedKey, providerCatalog.models, setup], ([{ rows }, _shown, now, current]) => {
				const { result } = compositionOf(cutOf(rows, savedNow(), now), current);
				return result.kind === "models" ? result.defined : "";
			}),
			refresh: (_args: Record<string, never>, ctx: Ctx<PiRoamPrincipal>) =>
				own === undefined ? providerCatalog.refresh({}, ctx) : own.refresh(),
			definition: async ({ model }) => {
				const found = modelNow(model)?.found;
				return found === undefined ? null : definitionOf(found);
			},
			bound: async ({ model }): Promise<BoundDefinition | null> => {
				const at = modelNow(model);
				if (at?.found === undefined) return null;
				return { definition: definitionOf(at.found), revision: revisionOf(at.found), setup: at.now.revision };
			},
			model: async ({ model }): Promise<ModelView | null> => {
				const now = compositionNow();
				// Settings' fields are a chat model's.
				const found = now.result.kind === "models" ? now.result.byId.get(model) : undefined;
				if (found === undefined || now.result.kind !== "models") return null;
				const catalog = now.result.base.get(model);
				return {
					effective: fieldsOf(found),
					catalog: catalog === undefined ? null : fieldsOf(catalog),
					custom: now.result.custom.has(model),
				};
			},
		};

		/**
		 * The login's own catalog of `ownKind` (see `account-catalog.ts`): as shown (its saved one while it was fetched with
		 * the key source the provider uses now: `keySource`), which one is shown (`shownAt`: its check time, -1 for none),
		 * when it was last refreshed, its fetching and a Refresh.
		 */
		function ownCatalogOf(ownKind: OwnCatalogKind) {
			const tokens = self.liveQuery(store.tokens.one, { provider }, { first: 1 });
			const catalogs = self.liveQuery(store.catalogs.one, { provider }, { first: 1 });
			const source = catalogSourceOf(ownKind);
			/** The key source its requests use now, and whether it may fetch with it (`KeyNow`). */
			const keyNow = self.derive([row, tokens, setup], ([{ rows }, { rows: login }, now]) =>
				keyOf(rows[0], login[0]?.token ?? "", now),
			);
			/** The catalog shown, of key source `key` and its saved catalog's `mine`: `null` unless saved for that source. */
			const shownOf = (key: KeyNow, mine: readonly SavedCatalog[]) => {
				const saved = mine[0];
				return saved === undefined || key.source === "" || saved.token !== key.source
					? null
					: shownCatalog(saved.catalog, source);
			};
			const shown = () => shownOf(keyNow.value, catalogs.value.rows);
			const fetching = fetchingOf(ownKind, keyNow, catalogs, shown);
			return {
				shown,
				// A new key source's list is shown only after its own save, with a check time of its own.
				shownAt: self.derive([keyNow, catalogs], ([key, { rows: mine }]) => shownOf(key, mine)?.checkedAt ?? -1),
				refreshedAt: self.derive([keyNow, catalogs], ([key, { rows: mine }]): ModelsRefreshedAt => {
					// Nothing to refresh without a usable key (the Settings face shows no time and no Refresh).
					if (!key.usable) return NOT_REFRESHABLE;
					// Its own list never fetched yet (its provider's catalog shown meanwhile).
					const catalog = shownOf(key, mine);
					if (catalog === null || catalog.checkedAt === 0) return NOT_YET;
					return { kind: "refreshed", at: epochOf(catalog.checkedAt) };
				}),
				refresh: refreshOf(ownKind, fetching, keyNow),
			};
		}

		/**
		 * The fetching of the login's own catalog of `ownKind`: it follows the login's row and secret (`tokens`), its saved
		 * catalog (`catalogs`, `shown` now) and its provider's catalog, ends with the account, and runs while it is live.
		 */
		function fetchingOf(
			ownKind: OwnCatalogKind,
			keyNow: Watchable<KeyNow>,
			catalogs: Watchable<unknown>,
			shown: () => AccountCatalog | null,
		): OwnCatalog {
			const fetching = new OwnCatalog({
				provider,
				kind: ownKind,
				authorize: (context) => store.catalogAuth({ provider }, context),
				save: (token, catalog, context) => store.saveCatalog({ provider, token, catalog }, context),
				providerModels: () => ({
					models: modelsOf(providerCatalog.models.value),
					catalogAt: providerCatalog.catalogAt.value,
				}),
			});
			/** The login's state now, followed by its fetching (none while it has no row). */
			const follow = () => {
				const key = keyNow.value;
				if (row.value.rows[0] === undefined) {
					fetching.forget();
					return;
				}
				const state: OwnState = {
					token: key.source,
					catalog: shown(),
					signInAgain: !key.usable,
					catalogAt: providerCatalog.catalogAt.value,
				};
				fetching.follow(state);
			};
			self.on(keyNow, follow);
			self.on(catalogs, follow);
			self.on(providerCatalog.catalogAt, follow);
			self.open(
				async (ctx) => {
					// Aborted at the account's end, before Chord drains its work: a hanging fetch must not hold the drain.
					if (ctx.abortSignal !== undefined) fetching.endsWith(ctx.abortSignal);
				},
				() => {},
			);
			self.onLive((ctx) => fetching.run(ctx));
			return fetching;
		}

		/**
		 * A person's Refresh of the login's own catalog of `ownKind` through `fetching`: refused while it must sign in again;
		 * OpenRouter's pi.dev catalog first, then the login's list whatever pi.dev answered. Both steps run under the
		 * account's life, never its caller's: a caller that leaves can't have the list made from the catalog before.
		 */
		function refreshOf(ownKind: OwnCatalogKind, fetching: OwnCatalog, keyNow: Watchable<KeyNow>) {
			return async (): Promise<null> => {
				if (!keyNow.value.usable) throw needsSignIn(provider);
				const life = fetching.lifetime();
				// Its failure kept for after the key's list.
				let catalogFailed: unknown;
				if (ownKind === "openrouter") {
					await providerCatalog.refresh({}, life).catch((error: unknown) => {
						catalogFailed = error;
					});
				}
				// Bounded by the account's end and, from its credential on, the request's deadline.
				const outcome = await fetching.fetch(life);
				if (outcome.kind === "failed") throw refreshFailed(provider, outcome.reason);
				if (outcome.kind === "stopped") throw refreshFailed(provider, "the account ended before the fetch did");
				if (catalogFailed !== undefined) throw catalogFailed;
				return null;
			};
		}
	});
}

/** Which key source a login's requests use now (`keySourceOf`), and whether a fetch may use it. */
type KeyNow = { readonly source: string; readonly usable: boolean };

/**
 * The key source of row `found` (its secret `token`) under setup `setup`: a kept entry's declared key, an owner's key
 * value or the stored credential; usable unless there is none, the entry isn't in force, or a stored credential must
 * sign in again (its cooldown, or signed in for another route).
 */
function keyOf(found: ModelProviderRow | undefined, token: string, setup: EffectiveSetup): KeyNow {
	if (found === undefined || setup.kind === "pending") return NO_KEY;
	const fileKey = fileKeyOf(setup);
	const from = fileKey === undefined ? found.keyFrom : "file";
	const route = setupRoute(setup);
	const source = keySourceOf(from, token, fileKey === undefined ? found.keyDigest : keyDigest(fileKey), route);
	const usable =
		source !== "" && (from !== "secret" || (found.status === "signedIn" && sameRoute(found.signedFor, route)));
	return { source, usable };
}

/** No key: nothing to fetch with. Never changed. */
const NO_KEY: KeyNow = { source: "", usable: false };

/** No own catalog shown: a provider whose logins have none. Never changed. */
const NO_SAVED: Watchable<number> = constant(-1);

/** A login's saved catalog as its query reads it: the secret it was fetched with, and the catalog. */
type SavedCatalog = { readonly token: string; readonly catalog: AccountCatalog };

/** Nothing to refresh: the login must sign in again. */
const NOT_REFRESHABLE: ModelsRefreshedAt = { kind: "none" };

/** An own catalog not fetched yet. */
const NOT_YET: ModelsRefreshedAt = { kind: "never" };

/** The chat models of a provider's catalog `now` (none while it lists none). */
function modelsOf(now: ProviderCatalogModels): readonly Model<Api>[] {
	// The catalog's models are pi-ai's `Model`s (`unknown` in its schema: `ProviderCatalog` puts them there).
	return now.kind === "listed" ? now.models.map(({ model }) => model as Model<Api>) : [];
}

/** A saved catalog's cut: its chat models, each with its summary, and its typed models, in the saved order. */
function savedCut(saved: AccountCatalog): Cut {
	// pi-ai's models, checked with `usableModels` before they were saved; `unknown` in the stored schema.
	const models = saved.models as readonly AnyModel[];
	return {
		listed: models
			.filter((model): model is Model<Api> => isModelType(model, "chat"))
			.map((model) => ({ model, info: modelInfo(model) })),
		has: null,
		typed: models.filter(
			(model): model is TypedModel => isModelType(model, "image") || isModelType(model, "classifier"),
		),
	};
}

/** No account, or a provider not loaded: no models. Never changed. */
const NO_MODELS: ModelInfo[] = [];

/** No typed models. Never changed. */
const NO_TYPED: TypedModelInfo[] = [];

/** An account's models listed (its rows say which). */
const LISTED: ModelCatalog = { kind: "listed" };

/**
 * An account's cut of its catalog: the chat models listed, the ids its account has of them (`null`: every one), and
 * its typed models.
 */
type Cut = { readonly listed: Listed; readonly has: ReadonlySet<string> | null; readonly typed: readonly TypedModel[] };

/**
 * An account's models composed (see the file's head): of its cut (`listed`, `has`) and the configuration revision they
 * were composed from (`revision`), and the result: the models (pi-ai's, by id), their
 * summaries, the cut's models by id (`base`: the catalog's values Settings shows as defaults), the custom models' ids,
 * the typed models (by id, and their summaries) and the list's revision (`defined`); or why they don't compose.
 */
type Composition = {
	readonly listed: Listed | undefined;
	readonly has: ReadonlySet<string> | null;
	readonly typed: readonly TypedModel[] | undefined;
	readonly revision: ConfigRevision;
	readonly result:
		| {
				readonly kind: "models";
				readonly byId: ReadonlyMap<string, Model<Api>>;
				readonly infos: ModelInfo[];
				readonly base: ReadonlyMap<string, Model<Api>>;
				readonly custom: ReadonlySet<string>;
				readonly typedById: ReadonlyMap<string, TypedModel>;
				readonly typedInfos: TypedModelInfo[];
				readonly defined: string;
		  }
		| { readonly kind: "failed"; readonly reason: MessageData };
};

/** A compatible endpoint's cut: no catalog models, every one of its configuration's. Never changed. */
const NO_CATALOG_CUT: Cut = { listed: [], has: null, typed: [] };

/** No account (no row of the provider, its catalog not listed): no models. Never changed. */
const NO_COMPOSITION: Composition = {
	listed: undefined,
	has: null,
	typed: undefined,
	revision: NO_CONFIG,
	result: {
		kind: "models",
		byId: new Map(),
		infos: [],
		base: new Map(),
		custom: new Set(),
		typedById: new Map(),
		typedInfos: [],
		defined: "",
	},
};

/** Cut `cut` of pi-ai's provider `providerType` composed with model provider `provider`'s setup `setup` (see `Composition`). */
function compose(
	providerType: ProviderTypeId,
	{ listed, has, typed }: Cut,
	provider: ProviderId,
	setup: EffectiveSetup,
): Composition {
	const revision = setupRevision(setup);
	const stored = setupConfig(provider, setup);
	const of = { listed, has, typed, revision };
	const infos = new Map<Model<Api>, ModelInfo>();
	const base = new Map<string, Model<Api>>();
	for (const { model, info } of listed) {
		if (has !== null && !has.has(model.id)) continue;
		infos.set(model, info);
		base.set(model.id, model);
	}
	let config: ModelsConfig | null = null;
	if (stored !== undefined) {
		const entry = entryOf(stored);
		// A stored configuration that no longer fits pi's entry (a pi-ai release changed it) composes nothing.
		if (schemaProblem(entry) !== undefined) {
			return { ...of, result: { kind: "failed", reason: messages.message("configNoLongerFits") } };
		}
		// Checked against pi's entry just above.
		config = entry as ModelsConfig;
	}
	const composed = composeModels(providerType, [...base.values()], config);
	if (composed.kind === "failed") return { ...of, result: composed };
	const byId = new Map<string, Model<Api>>();
	for (const model of composed.models) byId.set(model.id, model);
	const typedById = new Map<string, TypedModel>();
	for (const model of typed) {
		if (byId.has(model.id) || typedById.has(model.id)) continue;
		const baseUrl = config?.baseUrl ?? model.baseUrl;
		typedById.set(model.id, baseUrl === model.baseUrl ? model : { ...model, baseUrl });
	}
	return {
		...of,
		result: {
			kind: "models",
			byId,
			// A model the configuration didn't touch keeps the catalog's summary object.
			infos: composed.models.map((model) => infos.get(model) ?? modelInfo(model)),
			base,
			custom: new Set((config?.models ?? []).map(({ id }) => id)),
			typedById,
			typedInfos: Array.from(typedById.values(), typedModelInfo),
			defined: uuidv7(),
		},
	};
}

/** Each composed model object's revision, made at its first use and kept while the model is. */
const REVISIONS = new WeakMap<AnyModel, string>();

/** `model`'s revision (see `REVISIONS`). */
function revisionOf(model: AnyModel): string {
	let made = REVISIONS.get(model);
	if (made === undefined) {
		made = uuidv7();
		REVISIONS.set(model, made);
	}
	return made;
}

/** `model`'s fields as Settings shows them (`ModelFields`). */
function fieldsOf(model: Model<Api>): ModelFields {
	const plainOf = (value: unknown) =>
		// Records of pi-ai's model, plain JSON (`modelDefinition`).
		value === undefined ? {} : (modelDefinition(value as Model<Api>) as Record<string, unknown>);
	return {
		name: model.name,
		api: model.api,
		reasoning: model.reasoning,
		input: [...model.input],
		contextWindow: model.contextWindow,
		maxTokens: model.maxTokens,
		cost: plainOf(model.cost),
		...(model.thinkingLevelMap === undefined ? {} : { thinkingLevelMap: plainOf(model.thinkingLevelMap) }),
		...(model.promptCache === undefined ? {} : { promptCache: plainOf(model.promptCache) }),
		...(model.compat === undefined ? {} : { compat: plainOf(model.compat) }),
	};
}

/** Each catalog model's plain definition, made at its first use and kept while the model is. */
const DEFINITIONS = new WeakMap<AnyModel, JsonValue>();

/** `model`'s plain definition (see `DEFINITIONS`). */
function definitionOf(model: AnyModel): JsonValue {
	let made = DEFINITIONS.get(model);
	if (made === undefined) {
		made = modelDefinition(model);
		DEFINITIONS.set(model, made);
	}
	return made;
}

/**
 * The built-in kinds' model definitions (`ModelDefinitions`): model `model` of model provider `provider` (of pi-ai's
 * `providerType`) as its account has it now (`undefined`: its account has no such model).
 */
export async function accountDefinition(
	providerType: ProviderTypeId,
	provider: ProviderId,
	model: ModelId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<JsonValue | undefined> {
	const account = await ctx.get(ModelProviderAccount, { provider, providerType });
	// The account's definitions are plain JSON (`modelDefinition` made them so; `unknown` in the schema).
	return ((await account.definition({ model }, ctx)) ?? undefined) as JsonValue | undefined;
}

/**
 * The built-in kinds' image and classifier models (`ModelDefinitions`' `typed`): model provider `provider`'s (of
 * pi-ai's `providerType`) as its account has them now.
 */
export async function accountTyped(
	providerType: ProviderTypeId,
	provider: ProviderId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<readonly TypedModelInfo[]> {
	return (await ctx.get(ModelProviderAccount, { provider, providerType })).typed.value;
}
