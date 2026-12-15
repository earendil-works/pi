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

import {
	type Api,
	type Ctx,
	constant,
	epochOf,
	type FacetHost,
	type JsonValue,
	type Model,
	type P4Principal,
	type Watchable,
} from "@earendil-works/p4/v1";
import { isModelType } from "@earendil-works/p4/v1/server";
import {
	catalogSourceOf,
	OwnCatalog,
	type OwnCatalogKind,
	type OwnState,
	ownCatalogKindOf,
	shownCatalog,
} from "./account-catalog.ts";
import type { AccountCatalog } from "./catalog-models.ts";
import type { ModelCatalog, ModelId, ModelInfo, ModelsRefreshedAt, ProviderId, ProviderTypeId } from "./contract.ts";
import { modelDefinition, modelInfo } from "./model-definitions.ts";
import { modelRows } from "./model-rows.ts";
import {
	ModelProviderAccount,
	type ModelProviderRow,
	ModelProviderStore,
	ProviderCatalog,
	type ProviderCatalogModels,
} from "./own.server.ts";
import { refreshFailed } from "./provider-catalog.ts";
import { needsSignIn } from "./stored-credential.ts";

/** A provider's listed catalog: each model (pi-ai's `Model`) with its summary. */
type Listed = readonly { readonly model: Model<Api>; readonly info: ModelInfo }[];

/** Serves `ModelProviderAccount` on `host`. */
export function serveModelProviderAccount(host: FacetHost<P4Principal>): void {
	host.serve(ModelProviderAccount, ({ provider, providerType }, self) => {
		const store = self.get(ModelProviderStore, {});
		const row = self.liveQuery(store.rows.one, { provider }, { first: 1 });
		const providerCatalog = self.get(ProviderCatalog, { providerType });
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
		let savedListed: { readonly of: AccountCatalog; readonly listed: Listed } | undefined;
		const listedOfSaved = (saved: AccountCatalog) => {
			if (savedListed?.of !== saved) savedListed = { of: saved, listed: listedOf(saved) };
			return savedListed.listed;
		};
		// The models shown by id, made again only when another list is shown.
		let byId: { readonly of: Listed; readonly models: ReadonlyMap<string, Model<Api>> } | undefined;
		/**
		 * The account's models, when its row is one of `providerType`: its own catalog (`saved`) when it has one, else its
		 * provider's catalog when it lists models, cut by the row's ids.
		 */
		const cutOf = (rows: readonly ModelProviderRow[], saved: AccountCatalog | null, now: ProviderCatalogModels) => {
			const found = rows[0];
			if (found === undefined || found.providerType !== providerType) return undefined;
			if (saved !== null) return { listed: listedOfSaved(saved), has: null };
			if (now.kind !== "listed") return undefined;
			// The catalog's models are pi-ai's `Model`s (`unknown` in its schema: `ProviderCatalog` puts them there).
			return { listed: now.models as Listed, has: hasOf(found.models) };
		};
		return {
			// A row change that keeps the cut (a refresh's status) splices nothing: the summaries are the catalog's objects.
			rows: modelRows(
				self,
				self.derive([row, savedKey, providerCatalog.models], ([{ rows }, _shown, now]) => {
					const cut = cutOf(rows, savedNow(), now);
					return cut === undefined ? NO_MODELS : infosOf(cut.listed, cut.has);
				}),
			),
			catalog: self.derive([row, savedKey, providerCatalog.models], ([{ rows }, _shown, now]): ModelCatalog => {
				const found = rows[0];
				return found?.providerType === providerType && savedNow() === null && now.kind === "failed" ? now : LISTED;
			}),
			refreshedAt: own?.refreshedAt ?? providerCatalog.refreshedAt,
			refresh: (_args: Record<string, never>, ctx: Ctx<P4Principal>) =>
				own === undefined ? providerCatalog.refresh({}, ctx) : own.refresh(),
			definition: async ({ model }) => {
				const cut = cutOf(row.value.rows, savedNow(), providerCatalog.models.value);
				if (cut === undefined || (cut.has !== null && !cut.has.has(model))) return null;
				if (byId?.of !== cut.listed) {
					byId = { of: cut.listed, models: new Map(cut.listed.map(({ model: one }) => [one.id, one])) };
				}
				const found = byId.models.get(model);
				return found === undefined ? null : definitionOf(found);
			},
		};

		/**
		 * The login's own catalog of `ownKind` (see `account-catalog.ts`): as shown (its saved one while it was fetched with
		 * the secret the login selects), which one is shown (`shownAt`: its check time, -1 for none), when it was last
		 * refreshed, its fetching and a Refresh.
		 */
		function ownCatalogOf(ownKind: OwnCatalogKind) {
			const tokens = self.liveQuery(store.tokens.one, { provider }, { first: 1 });
			const catalogs = self.liveQuery(store.catalogs.one, { provider }, { first: 1 });
			const source = catalogSourceOf(ownKind);
			/** The catalog shown, of the login's rows `login` and its saved catalog's `mine`: `null` unless of its secret. */
			const shownOf = (login: readonly { token: string }[], mine: readonly SavedCatalog[]) => {
				const saved = mine[0];
				return saved === undefined || saved.token !== login[0]?.token ? null : shownCatalog(saved.catalog, source);
			};
			const shown = () => shownOf(tokens.value.rows, catalogs.value.rows);
			const fetching = fetchingOf(ownKind, tokens, catalogs, shown);
			return {
				shown,
				// A new secret's list is shown only after its own save, with a check time of its own.
				shownAt: self.derive([tokens, catalogs], ([{ rows: login }, { rows: mine }]) => {
					return shownOf(login, mine)?.checkedAt ?? -1;
				}),
				refreshedAt: self.derive(
					[row, tokens, catalogs],
					([{ rows }, { rows: login }, { rows: mine }]): ModelsRefreshedAt => {
						// Nothing to refresh while it must sign in again (the Settings face shows no time and no Refresh).
						if (rows[0]?.status !== "signedIn") return NOT_REFRESHABLE;
						// Its own list never fetched yet (its provider's catalog shown meanwhile).
						const catalog = shownOf(login, mine);
						if (catalog === null || catalog.checkedAt === 0) return NOT_YET;
						return { kind: "refreshed", at: epochOf(catalog.checkedAt) };
					},
				),
				refresh: refreshOf(ownKind, fetching),
			};
		}

		/**
		 * The fetching of the login's own catalog of `ownKind`: it follows the login's row and secret (`tokens`), its saved
		 * catalog (`catalogs`, `shown` now) and its provider's catalog, ends with the account, and runs while it is live.
		 */
		function fetchingOf(
			ownKind: OwnCatalogKind,
			tokens: Watchable<{ readonly rows: readonly { readonly token: string }[] }>,
			catalogs: Watchable<unknown>,
			shown: () => AccountCatalog | null,
		): OwnCatalog {
			const fetching = new OwnCatalog({
				provider,
				kind: ownKind,
				authorize: (context) => store.authorize({ provider }, context),
				save: (token, catalog, context) => store.saveCatalog({ provider, token, catalog }, context),
				providerModels: () => ({
					models: modelsOf(providerCatalog.models.value),
					catalogAt: providerCatalog.catalogAt.value,
				}),
			});
			/** The login's state now, followed by its fetching (none while it has no row). */
			const follow = () => {
				const found = row.value.rows[0];
				const login = tokens.value.rows[0];
				if (found === undefined || login === undefined) {
					fetching.forget();
					return;
				}
				const state: OwnState = {
					token: login.token,
					catalog: shown(),
					signInAgain: found.status === "signInAgain",
					catalogAt: providerCatalog.catalogAt.value,
				};
				fetching.follow(state);
			};
			self.on(row, follow);
			self.on(tokens, follow);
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
		function refreshOf(ownKind: OwnCatalogKind, fetching: OwnCatalog) {
			return async (): Promise<null> => {
				if (row.value.rows[0]?.status !== "signedIn") throw needsSignIn(provider);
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

/** A saved catalog's chat models, each with its summary, in the saved order. */
function listedOf(saved: AccountCatalog): Listed {
	// pi-ai's models, checked with `usableModels` before they were saved; `unknown` in the stored schema.
	const models = saved.models as readonly Model<Api>[];
	return models.filter((model) => isModelType(model, "chat")).map((model) => ({ model, info: modelInfo(model) }));
}

/** No account, or a provider not loaded: no models. Never changed. */
const NO_MODELS: ModelInfo[] = [];

/** An account's models listed (its rows say which). */
const LISTED: ModelCatalog = { kind: "listed" };

/** The summaries of `listed`'s models whose ids `has` holds (every one without it), in the catalog's order. */
function infosOf(listed: Listed, has: ReadonlySet<string> | null): ModelInfo[] {
	const infos: ModelInfo[] = [];
	for (const { model, info } of listed) if (has === null || has.has(model.id)) infos.push(info);
	return infos;
}

/** Each catalog model's plain definition, made at its first use and kept while the model is. */
const DEFINITIONS = new WeakMap<Model<Api>, JsonValue>();

/** `model`'s plain definition (see `DEFINITIONS`). */
function definitionOf(model: Model<Api>): JsonValue {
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
	ctx: Ctx<P4Principal>,
): Promise<JsonValue | undefined> {
	const account = await ctx.get(ModelProviderAccount, { provider, providerType });
	// The account's definitions are plain JSON (`modelDefinition` made them so; `unknown` in the schema).
	return ((await account.definition({ model }, ctx)) ?? undefined) as JsonValue | undefined;
}
