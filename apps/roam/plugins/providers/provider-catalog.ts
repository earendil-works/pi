// One pi-ai provider's models on the server (`ProviderCatalog`), shared by every account of it: its chat models, and
// apart its image and classifier models (pi-ai's model types beside chat; no summary, no picker shows them).
// pi-ai's shipped models are merged with pi.dev's catalog, saved in the server's cache directory. The object goes live
// only once it read the saved catalog, so no holder reads the shipped models while a saved catalog would change them;
// a provider whose module won't load is told as data, its next registry entry tried again. Radius has no pi.dev
// catalog (its gateway lists its models). Catalogs are checked only while the server fetches them
// (`ServerRuntime.modelCatalogOrigin`; `null` in tests: the shipped models and the saved file, nothing refreshed).
//
// A check runs once the last refresh is older than four hours, then every four hours while the object is held: nothing
// refreshes a provider nobody holds. The time shown (`refreshedAt`) moves only once the file holds the answer. A failed
// check keeps the file and the time shown; the next comes after a quarter of an hour while there is no catalog at all,
// else after the usual four hours. A person's Refresh checks at once, one check at a time with the schedule's.
//
// pi.dev's catalog is used only when it is newer than the shipped models (its `Last-Modified` after the built-in data's
// generation, read from pi-ai's manifest alone): a catalog saved before an update that shipped newer data never
// overrides it. An absent catalog is saved as an empty one published when pi.dev said so.

import { join } from "node:path";
import {
	type Api,
	type Context,
	type Ctx,
	epochOf,
	type FacetHost,
	invalid,
	type JsonValue,
	type Model,
	type PiRoamPrincipal,
	PluginError,
	reportError,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import {
	type AnyModel,
	getBuiltinModelDataGeneratedAt,
	isModelType,
	type ModelsStoreEntry,
	type ModelTypeMap,
	ServerRuntime,
} from "@earendil-works/pi-roam/v1/server";
import { CatalogCache } from "./catalog-cache.ts";
import { CheckSchedule } from "./check-schedule.ts";
import { type ModelProviderType, ModelProviderTypes } from "./contract.server.ts";
import type { ModelInfo, ModelsRefreshedAt, ProviderTypeId } from "./contract.ts";
import { BUILT_IN_PROVIDERS } from "./kinds.ts";
import { messages } from "./messages.ts";
import { modelInfo } from "./model-definitions.ts";
import { ProviderCatalog, type ProviderCatalogModels } from "./own.server.ts";
import { type CatalogFetch, fetchPiDevCatalog } from "./pi-dev-catalog.ts";
import { providersPlugin } from "./plugin.ts";

/** What the registry's entry for a catalog's provider gave: no entry, its shipped models, or a load that failed. */
type Loaded =
	| { readonly kind: "none" }
	| { readonly kind: "shipped"; readonly shipped: Shipped }
	| { readonly kind: "failed"; readonly models: Extract<ProviderCatalogModels, { kind: "failed" }> };

/** A listed catalog's model with its summary. */
type Listed = { readonly model: Model<Api>; readonly info: ModelInfo };

/** What a check came to: done (the file holds pi.dev's answer), or failed and why (a fixed text naming no address). */
type CheckOutcome = { readonly kind: "done" } | { readonly kind: "failed"; readonly reason: string };

/** Serves `ProviderCatalog` on `host`. */
export function serveProviderCatalog(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ProviderCatalog, ({ providerType }, self) => {
		const types = self.registry(ModelProviderTypes);
		const runtime = self.registry(ServerRuntime);
		// What the registry's entry for `providerType` gave, set before `loaded` tells its kind, so the catalog is made
		// only from a settled load; an entry's models are its own (`shippedOf`), so another provider's change reads
		// nothing again.
		const shipped = self.writable<Loaded>(NONE);
		const loaded = self.follow(types, async (offered, _observer, context) => {
			const type = offered.get(providerType)?.value;
			const now = type === undefined ? NONE : await loadedOf(type, context);
			// A registry value overtaken while this one loaded never shows (Chord's rule): it sets nothing either.
			if (types.value.get(providerType)?.value === type) shipped.set(now);
			return { value: now.kind, detach: () => {} };
		});
		// pi.dev's models of the provider as checked last (none until a catalog newer than the shipped models is).
		const remote = self.writable<RemoteModels>(NO_REMOTE);
		const { modelCatalogOrigin: origin, cacheDir } = runtime.value;
		const refreshedAt = self.writable<ModelsRefreshedAt>(NO_CATALOG);
		const piDev = hasPiDevCatalog(providerType)
			? new PiDevCatalog({ providerType, origin, folder: join(cacheDir, "models") }, { remote, refreshedAt })
			: undefined;
		if (piDev !== undefined) {
			self.open(
				(context) => piDev.read(context),
				() => {},
			);
			self.onLive((ctx) => piDev.schedule(ctx));
		}
		return {
			models: self.derive([loaded, shipped, remote], ([kind, now, models]) => {
				if (kind !== now.kind || now.kind === "none") return NO_MODELS_LISTED;
				if (now.kind === "failed") return now.models;
				// pi-ai's models are kept as given (read only): an account makes a plain definition only of a model its cut
				// has (`model-provider-account.ts`). They are JSON data; TypeScript can't tell.
				const listed = now.shipped.merged(models.models) as unknown as { model: JsonValue; info: ModelInfo }[];
				const typed = now.shipped.mergedTyped(models.typed) as unknown as JsonValue[];
				return { kind: "listed" as const, models: listed, typed };
			}),
			catalogAt: self.derive([remote], ([models]) => models.catalogAt),
			// A member is a derive (a writable is the object's own).
			refreshedAt: self.derive([refreshedAt], ([at]) => at),
			refresh: async (_args, ctx) => {
				if (piDev === undefined) throw noCatalog(providerType);
				const outcome = await piDev.check(ctx.abortSignal ?? NEVER);
				if (outcome.kind === "failed") throw refreshFailed(providerType, outcome.reason);
				return null;
			},
		};
	});
}

/**
 * The models of pi-ai's provider `providerType` as its live catalog lists them now (none while it lists none): what an
 * account's cut is made from at a sign-in and a token's rotation.
 */
export async function catalogModelsOf(
	providerType: ProviderTypeId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<readonly Model<Api>[]> {
	const { value } = (await ctx.get(ProviderCatalog, { providerType })).models;
	// The catalog's models are pi-ai's `Model`s (`unknown` in its schema: this file puts them there).
	return value.kind === "listed" ? value.models.map(({ model }) => model as Model<Api>) : NO_MODELS;
}

/** Whether pi.dev keeps a catalog of `providerType`: pi-ai's built-in providers but Radius (its gateway lists them). */
function hasPiDevCatalog(providerType: ProviderTypeId): boolean {
	return providerType !== "radius" && BUILT_IN_PROVIDERS.some((provider) => provider.providerType === providerType);
}

/** A refusal of a Refresh of `providerType`'s models: they have no live catalog here. */
function noCatalog(providerType: ProviderTypeId): Error {
	return invalid("args", `providers: ${providerType} has no catalog to refresh`, {
		message: messages.message("noCatalog"),
	});
}

/**
 * Where a provider's pi.dev catalog comes from (`origin`: `null` while the server fetches no catalog) and is saved.
 */
type CatalogSource = {
	readonly providerType: ProviderTypeId;
	readonly origin: string | null;
	readonly folder: string;
};

/**
 * pi.dev's chat models and typed models in use, and which catalog the models are: its `Last-Modified`, or the shipped
 * models' generation time while none is in use (so an update of the shipped models is another catalog too).
 */
type RemoteModels = {
	readonly models: readonly Model<Api>[];
	readonly typed: readonly TypedModel[];
	readonly catalogAt: number;
};

/** What a check changes of its object: the models from pi.dev, and when they were last refreshed. */
type CatalogLive = {
	readonly remote: Writable<RemoteModels>;
	readonly refreshedAt: Writable<ModelsRefreshedAt>;
};

/** How long a refreshed catalog is used before it is checked again. */
export const CATALOG_REFRESH_MS = 4 * 60 * 60 * 1000;

/** How soon a check that failed is tried again while there is no catalog at all. */
export const CATALOG_RETRY_MS = 15 * 60 * 1000;

/** A check that saved pi.dev's answer. */
const DONE: CheckOutcome = { kind: "done" };

/**
 * One provider's pi.dev catalog for its object (see the file's head): the saved one, read when the object activates;
 * while the server fetches catalogs, its checks on schedule while the object is live, and a check now (a Refresh),
 * which runs after one under way.
 */
class PiDevCatalog {
	readonly #source: CatalogSource;
	readonly #live: CatalogLive;
	readonly #cache: CatalogCache;
	// The entry checked last, for the next fetch's validator; read and written by this object only.
	#saved: ModelsStoreEntry | undefined;
	// When the next check is due: the saved file's time, then each check's (a person's Refresh moves it too).
	readonly #schedule = new CheckSchedule();
	#running: Promise<CheckOutcome> | undefined;

	constructor(source: CatalogSource, live: CatalogLive) {
		this.#source = source;
		this.#live = live;
		this.#cache = new CatalogCache(source.folder);
	}

	/** Reads the saved catalog: its models, when it was refreshed, when it is due a check. */
	async read(context: Context): Promise<void> {
		const { providerType, origin } = this.#source;
		this.#saved = await this.#cache.read(providerType, { signal: context.abortSignal });
		this.#live.remote.set(remoteModels(providerType, this.#saved));
		// Without checks, nothing is refreshed: the time is not shown.
		if (origin !== null) this.#live.refreshedAt.set(refreshedOf(this.#saved));
		this.#schedule.dueAt(savedDueAt(this.#saved));
	}

	/** Checks whenever a check is due, until `ctx` ends (the object's live routine); a failure is reported. */
	async schedule(ctx: Context): Promise<void> {
		if (this.#source.origin === null) return;
		await this.#schedule.run(async (ctx) => {
			const outcome = await this.check(ctx.abortSignal ?? NEVER);
			if (outcome.kind === "failed") {
				const what = `providers: the catalog of ${this.#source.providerType} was not refreshed`;
				reportError(what, outcome.reason, ctx);
			}
		}, ctx);
	}

	/**
	 * Checks pi.dev now, after a check under way, which it then asks again (with its ETag: cheap); what it came to.
	 * Refused while the server fetches no catalog; an abort throws.
	 */
	async check(signal: AbortSignal): Promise<CheckOutcome> {
		const { providerType, origin } = this.#source;
		if (origin === null) throw noCatalog(providerType);
		while (this.#running !== undefined) await this.#running.catch(() => {});
		const run = fetchPiDevCatalog(origin, providerType, this.#saved, signal).then((fetched) => this.#keep(fetched));
		this.#running = run;
		try {
			return await run;
		} finally {
			if (this.#running === run) this.#running = undefined;
		}
	}

	/** What `fetched` changes: the models, the file, the time shown and the schedule (see the file's head). */
	async #keep(fetched: CatalogFetch): Promise<CheckOutcome> {
		switch (fetched.kind) {
			case "catalog":
			case "absent":
				// At once, also when the file can't be written: pi.dev's answer is the newest there is.
				this.#live.remote.set(remoteModels(this.#source.providerType, fetched.entry));
				return this.#save(fetched.entry);
			case "unchanged":
				return this.#save(fetched.entry);
			case "failed":
			case "unreached":
				this.#retry();
				return { kind: "failed", reason: fetched.reason };
		}
	}

	/** Saves `entry`, pi.dev's answer; the time shown moves once the file holds it. */
	async #save(entry: ModelsStoreEntry): Promise<CheckOutcome> {
		// The next fetch revalidates what pi.dev answered, saved or not: its 304 then saves it.
		this.#saved = entry;
		try {
			await this.#cache.write(this.#source.providerType, entry);
		} catch (error) {
			this.#retry();
			// Its name only: a file system error's message holds the path.
			return { kind: "failed", reason: `not saved (${error instanceof Error ? error.name : "an error"})` };
		}
		this.#live.refreshedAt.set(refreshedOf(entry));
		this.#schedule.dueIn(CATALOG_REFRESH_MS);
		return DONE;
	}

	/** Schedules the check after a failed one (`failedCheckWait`). */
	#retry(): void {
		this.#schedule.dueIn(failedCheckWait(this.#saved));
	}
}

/**
 * How long a failed check waits for the next, `saved` the entry checked last: a quarter of an hour while there is no
 * catalog at all (none ever came: no `Last-Modified`), so the models don't stay without one for hours; else the usual
 * four hours, the catalog in place kept meanwhile.
 */
export function failedCheckWait(saved: ModelsStoreEntry | undefined): number {
	return saved?.lastModified === undefined ? CATALOG_RETRY_MS : CATALOG_REFRESH_MS;
}

/**
 * When the saved `entry` is due a check: at once without one; a quarter of an hour after a check that never brought a
 * catalog (no `Last-Modified`), so the catalog doesn't stay empty for hours; else four hours after its last check.
 */
export function savedDueAt(entry: ModelsStoreEntry | undefined): number {
	if (entry?.checkedAt === undefined) return 0;
	if (entry.lastModified === undefined) return entry.checkedAt + CATALOG_RETRY_MS;
	return entry.checkedAt + CATALOG_REFRESH_MS;
}

/** When `entry`'s models were refreshed: never without a saved check. */
function refreshedOf(entry: ModelsStoreEntry | undefined): ModelsRefreshedAt {
	return entry?.checkedAt === undefined ? NOT_YET : { kind: "refreshed", at: epochOf(entry.checkedAt) };
}

/** When the shipped models were generated (0 when the manifest doesn't say: every catalog pi.dev published is newer). */
const SHIPPED_AT = getBuiltinModelDataGeneratedAt() ?? 0;

/**
 * `entry`'s chat models and typed models of `providerType` and its `Last-Modified` when it is newer than the shipped
 * models; none otherwise.
 */
function remoteModels(providerType: ProviderTypeId, entry: ModelsStoreEntry | undefined): RemoteModels {
	const catalogAt = entry?.lastModified ?? 0;
	if (entry === undefined || catalogAt <= SHIPPED_AT) return NO_REMOTE;
	const mine = entry.models.filter((model) => model.provider === providerType);
	return {
		models: mine.filter((model): model is Model<Api> => isModelType(model, "chat")),
		typed: mine.filter(isTyped),
		catalogAt,
	};
}

/** Whether `model` is an image or a classifier model (the types `TypedModelType` names). */
function isTyped(model: AnyModel): model is TypedModel {
	return isModelType(model, "image") || isModelType(model, "classifier");
}

/** An image or classifier model of pi-ai's. */
type TypedModel = ModelTypeMap["image" | "classifier"];

/** No pi.dev catalog in use: the shipped models alone. Never changed. */
const NO_REMOTE: RemoteModels = { models: [], typed: [], catalogAt: SHIPPED_AT };

/** No entry for the provider (yet). */
const NONE: Loaded = { kind: "none" };

/** No catalog's models: no entry for the provider. Never changed. */
const NO_MODELS_LISTED: Extract<ProviderCatalogModels, { kind: "none" }> = { kind: "none" };

/** No live catalog: nothing refreshed, nothing to refresh. */
const NO_CATALOG: ModelsRefreshedAt = { kind: "none" };

/** A live catalog not refreshed yet. */
const NOT_YET: ModelsRefreshedAt = { kind: "never" };

/**
 * `type`'s shipped models, or a failed load with the models that say so (the error's own text as its details;
 * reported in `context`'s work; a new registry entry tries again).
 */
async function loadedOf(type: ModelProviderType, context: Context): Promise<Loaded> {
	try {
		return { kind: "shipped", shipped: await shippedOf(type) };
	} catch (error) {
		reportError(`providers: ${type.name}'s models`, error, context);
		const details = error instanceof Error ? error.message : String(error);
		return { kind: "failed", models: { kind: "failed", message: messages.message("modelsUnlisted"), details } };
	}
}

/**
 * The error of a Refresh of `subject`'s models whose check failed for `reason` (its source unreachable or answering an
 * error): the page says it couldn't.
 */
export function refreshFailed(subject: string, reason: string): PluginError {
	return new PluginError(providersPlugin.id("refresh-failed"), `providers: ${subject}'s models: ${reason}`, {
		message: messages.message("refreshFailed"),
	});
}

/** No models; never changed. */
const NO_MODELS: readonly Model<Api>[] = [];

/** Never aborted: a routine's context always carries a signal, this only types its absence. */
const NEVER = new AbortController().signal;

/** Each registry entry's shipped models (`Shipped`), kept with the entry; a failed load is forgotten: the next tries again. */
const SHIPPED = new WeakMap<ModelProviderType, Promise<Shipped>>();

/** `type`'s shipped models, its provider loaded at the first call. */
function shippedOf(type: ModelProviderType): Promise<Shipped> {
	let found = SHIPPED.get(type);
	if (found === undefined) {
		const loading = type.load().then((loaded) => {
			const all = loaded.getAllModels?.() ?? loaded.getModels();
			return new Shipped(
				all.filter((model): model is Model<Api> => isModelType(model, "chat")),
				all.filter(isTyped),
			);
		});
		SHIPPED.set(type, loading);
		loading.catch(() => {
			if (SHIPPED.get(type) === loading) SHIPPED.delete(type);
		});
		found = loading;
	}
	return found;
}

/**
 * One registry entry's shipped models, shared by every catalog of its provider, with each model's summary made once
 * (a catalog's model keeps its summary while the catalog keeps the model).
 */
class Shipped {
	readonly #models: readonly Model<Api>[];
	readonly #typed: readonly TypedModel[];
	readonly #listed = new WeakMap<Model<Api>, Listed>();

	constructor(models: readonly Model<Api>[], typed: readonly TypedModel[]) {
		this.#models = models;
		this.#typed = typed;
	}

	/** The shipped image and classifier models with `remote` over them, one per type and id (as `merged`). */
	mergedTyped(remote: readonly TypedModel[]): TypedModel[] {
		if (remote.length === 0) return [...this.#typed];
		const byKey = new Map<string, TypedModel>();
		for (const model of [...this.#typed, ...remote]) byKey.set(`${model.type}:${model.id}`, model);
		return [...byKey.values()];
	}

	/**
	 * The shipped models with `remote` over them, one per id (the last of an id wins, in the place of the first: a
	 * remote model takes a shipped one's place), each with its summary.
	 */
	merged(remote: readonly Model<Api>[]): Listed[] {
		const byId = new Map<string, Model<Api>>();
		for (const model of this.#models) byId.set(model.id, model);
		for (const model of remote) byId.set(model.id, model);
		return Array.from(byId.values(), (model) => this.#listedOf(model));
	}

	#listedOf(model: Model<Api>): Listed {
		let listed = this.#listed.get(model);
		if (listed === undefined) {
			listed = { model, info: modelInfo(model) };
			this.#listed.set(model, listed);
		}
		return listed;
	}
}
