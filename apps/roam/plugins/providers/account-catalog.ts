// A login's own model catalog (`OwnCatalog`, on its account: `model-provider-account.ts`): OpenRouter's per key (its
// key's list, `/models/user`, over the provider's live catalog: pi-ai's `personalizeOpenRouterCatalog`), a person's own
// Radius login's from its gateway (`/v1/config`, through pi-ai's Radius `refreshModels` in a private `Models`). It is
// saved in a table of its own with the key source it was fetched with (the stored credential's secret, or the
// digest of an owner's key value or a file's key with its address, never its text: `keySourceOf`), only while the provider still
// uses that source, and shown only while it does (`model-provider-store.ts`), so after a sign-in again or a new key
// value the login has none and fetches at once; until it has one, the login shows its provider's catalog as before. A
// fetch goes to the credential's own endpoint, else the provider's configured address: a proxy's key never goes to
// the provider's default one.
//
// When: at once without a catalog, four hours after the last check, at once when OpenRouter's catalog is another than
// the one the saved list was built from (`catalogAt`), and a person's Refresh. Paused while the login must sign in
// again (its saved catalog kept and shown). A fetch's request has up to 30 s from its credential on (OpenRouter's
// `/models/user` pi-ai's own 15 s), its save not included. A failed fetch (unreached, an error, no answer in time,
// nothing usable) keeps the saved catalog and is tried again after a quarter of an hour, while the row selects the same
// key source; one under a key source the login no longer uses is no failure. Until a login's own list was fetched once, its
// time is `never` (it shows its provider's catalog meanwhile). One fetch at a time; the credential comes through the
// store's `authorize`, under the row's lease, as a request's. Every fetch, a person's Refresh too (its pi.dev step
// included), stops at the account's end, saving and reporting nothing, and never with its caller. The fetched models
// are checked with `usableModels` before they are saved: an unusable model is left out, the rest kept.

import {
	type Api,
	type AuthContext,
	BACKGROUND_CONTEXT,
	type Context,
	type CredentialStore,
	type Model,
	reportError,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import {
	type AnyModel,
	createModels,
	loadProvider,
	type ModelsStoreEntry,
	personalizeOpenRouterCatalog,
	radiusGateway,
} from "@earendil-works/pi-roam/v1/server";
import { type AccountCatalog, usableModels } from "./catalog-models.ts";
import { CheckSchedule } from "./check-schedule.ts";
import type { ProviderId, ProviderTypeId, RequestAuth } from "./contract.ts";
import { redactedAnswer } from "./stored-credential.ts";

/** Which own catalog a provider's logins have: OpenRouter's per key, Radius's from its gateway; none for the others. */
export type OwnCatalogKind = "openrouter" | "radius";

/** The own catalog kind of pi-ai's provider `providerType` (`undefined`: its logins show its provider's catalog). */
export function ownCatalogKindOf(providerType: ProviderTypeId): OwnCatalogKind | undefined {
	if (providerType === "openrouter") return "openrouter";
	return providerType === "radius" ? "radius" : undefined;
}

/**
 * A login's state as its account follows it: which secret its row selects (`token`), its saved catalog (`null`: none),
 * whether it must sign in again, and which pi.dev catalog its provider's models are now (`catalogAt`, OpenRouter's).
 */
export type OwnState = {
	readonly token: string;
	readonly catalog: AccountCatalog | null;
	readonly signInAgain: boolean;
	readonly catalogAt: number;
};

/**
 * What a fetch came to: saved, failed (why, a fixed text or the provider's answer with no key), another secret
 * meanwhile, or stopped (its account ended: nothing saved, nothing to report).
 */
export type FetchOutcome =
	| { readonly kind: "saved" }
	| { readonly kind: "failed"; readonly reason: string }
	| { readonly kind: "superseded" }
	| { readonly kind: "stopped" };

/** What a login's own catalog needs of its account: the login's auth, its store's save, its provider's catalog now. */
export type OwnCatalogSource = {
	readonly provider: ProviderId;
	readonly kind: OwnCatalogKind;
	/**
	 * One fetch's auth for the login (the store's `catalogAuth`): the auth, the key source it used, and where the
	 * provider's configuration sends requests (none: its own address).
	 */
	authorize(
		context: Context,
	): Promise<{ readonly auth: RequestAuth; readonly keySource: string; readonly destination?: string }>;
	/** Saves `catalog` while the row still selects `token`; whether it did. */
	save(token: string, catalog: AccountCatalog, context: Context): Promise<boolean>;
	/** The provider's live catalog's chat models now and which pi.dev catalog they are (OpenRouter's). */
	providerModels(): { readonly models: readonly Model<Api>[]; readonly catalogAt: number };
};

/** How long a saved catalog is used before it is fetched again. */
export const OWN_REFRESH_MS = 4 * 60 * 60 * 1000;

/** How soon a fetch that failed is tried again. */
const OWN_RETRY_MS = 15 * 60 * 1000;

/** How long a fetch's request has, from its credential on (its save not included). */
const OWN_FETCH_MS = 30_000;

/** A fetch that saved its catalog. */
const SAVED: FetchOutcome = { kind: "saved" };

/** A fetch whose save was refused: the login selects another secret now. */
const SUPERSEDED: FetchOutcome = { kind: "superseded" };

/** A fetch its account's end stopped. */
const STOPPED: FetchOutcome = { kind: "stopped" };

/** A login's own catalog on its account: see the file's head. */
export class OwnCatalog {
	readonly #source: OwnCatalogSource;
	readonly #schedule = new CheckSchedule();
	// The state followed last (none before the first).
	#state: OwnState | undefined;
	// The last failed fetch's secret and when it is tried again: the retry holds only while the row selects it.
	#failed: { readonly token: string; readonly retryAt: number } | undefined;
	#running: Promise<FetchOutcome> | undefined;
	// The account's end (`endsWith`): every fetch, a person's Refresh too, stops with it.
	#ended: AbortSignal | undefined;

	constructor(source: OwnCatalogSource) {
		this.#source = source;
	}

	/** Follows the login's state `state`: the schedule paused while it must sign in again, its next fetch's time. */
	follow(state: OwnState): void {
		this.#state = state;
		if (state.signInAgain) this.#schedule.pause();
		else this.#schedule.resume();
		this.#schedule.dueAt(this.#dueAt(state));
	}

	/**
	 * Stops every fetch, now and to come, once `ended` aborts (the account's end, before Chord drains its work: a fetch
	 * left hanging must not hold the drain).
	 */
	endsWith(ended: AbortSignal): void {
		this.#ended = ended;
	}

	/** Forgets the login's state (its row is gone): nothing is fetched until it is followed again. */
	forget(): void {
		this.#state = undefined;
		this.#schedule.dueAt(Number.POSITIVE_INFINITY);
	}

	/** Fetches whenever a fetch is due, until `ctx` ends (the account's live routine); a failure is reported. */
	run(ctx: Context): Promise<void> {
		return this.#schedule.run(async (ctx) => {
			const outcome = await this.fetch(ctx);
			if (outcome.kind === "failed") {
				reportError(`providers: ${this.#source.provider}'s models were not refreshed`, outcome.reason, ctx);
			}
		}, ctx);
	}

	/** Fetches the login's catalog now, after a fetch under way; what it came to. `context` ending stops it. */
	async fetch(context: Context): Promise<FetchOutcome> {
		while (this.#running !== undefined) await this.#running.catch(() => {});
		const run = this.#fetch(context);
		this.#running = run;
		try {
			return await run;
		} finally {
			if (this.#running === run) this.#running = undefined;
		}
	}

	/** One fetch over the state followed now (see `fetch`). */
	async #fetch(context: Context): Promise<FetchOutcome> {
		if (this.#stopped()) return STOPPED;
		const state = this.#state;
		if (state === undefined) return SUPERSEDED;
		const { token } = state;
		let key: string | undefined;
		try {
			const { auth: request, keySource, destination } = await this.#source.authorize(context);
			const { auth } = request;
			key = auth.apiKey;
			// Another key source than the list is for: the next follow fetches with it.
			if (keySource !== token) {
				this.#reschedule(token, undefined);
				return SUPERSEDED;
			}
			const ends = [AbortSignal.timeout(OWN_FETCH_MS), this.#ended, context.abortSignal];
			const signal = AbortSignal.any(ends.filter((one) => one !== undefined));
			// The credential's own endpoint, else the configured address: a proxy's key never goes to the default one.
			const catalog = await this.#fetched({ ...auth, baseUrl: auth.baseUrl ?? destination }, signal);
			if (this.#stopped()) return STOPPED;
			if (!(await this.#source.save(token, catalog, context))) {
				this.#reschedule(token, undefined);
				return SUPERSEDED;
			}
			this.#failed = undefined;
			this.#reschedule(token, catalog);
			return SAVED;
		} catch (error) {
			context.abortSignal?.throwIfAborted();
			if (this.#stopped()) return STOPPED;
			// The login selects another secret now: the old key's failure is no failure of its list.
			if (this.#state?.token !== token) {
				this.#reschedule(token, undefined);
				return SUPERSEDED;
			}
			this.#failed = { token, retryAt: Date.now() + OWN_RETRY_MS };
			this.#reschedule(token, undefined);
			return { kind: "failed", reason: reasonOf(error, key) };
		}
	}

	/**
	 * A context that lives as long as the account (ended by `endsWith`'s signal), whatever a caller does: a person's
	 * Refresh runs its steps under it.
	 */
	lifetime(): Context {
		return this.#ended === undefined ? BACKGROUND_CONTEXT : withAbortSignal(this.#ended, BACKGROUND_CONTEXT);
	}

	/** Whether the account ended (`endsWith`): a fetch stops, saving nothing. */
	#stopped(): boolean {
		return this.#ended?.aborted === true;
	}

	/**
	 * Sets the next fetch's time once a fetch with `token` ended (`saved`: the catalog it saved), from the state followed
	 * now, never from the fetch alone: a newer secret or pi.dev catalog that came meanwhile keeps its own time. Its own
	 * save comes back through `follow` later; a save refused for a newer secret whose state hasn't come yet waits for it.
	 */
	#reschedule(token: string, saved: AccountCatalog | undefined): void {
		const now = this.#state;
		if (now === undefined) this.#schedule.dueAt(Number.POSITIVE_INFINITY);
		else if (now.token !== token || this.#failed?.token === token) this.#schedule.dueAt(this.#dueAt(now));
		else if (saved !== undefined) this.#schedule.dueAt(this.#dueAt({ ...now, catalog: saved }));
		else this.#schedule.dueAt(Number.POSITIVE_INFINITY);
	}

	/** The login's catalog as fetched with `auth` within `signal`, its unusable models left out. */
	async #fetched(auth: RequestAuth["auth"], signal: AbortSignal): Promise<AccountCatalog> {
		const { provider, kind } = this.#source;
		if (kind === "openrouter") {
			const { models, catalogAt } = this.#source.providerModels();
			const credential = auth.apiKey === undefined ? undefined : ({ type: "api_key", key: auth.apiKey } as const);
			const personal = await personalizeOpenRouterCatalog(models, { credential, baseUrl: auth.baseUrl, signal });
			return { models: usable(personal, `OpenRouter's list of ${provider}`), checkedAt: Date.now(), catalogAt };
		}
		const entry = await gatewayEntry(auth, signal);
		return {
			models: usable(entry.models, `the gateway's list of ${provider}`),
			checkedAt: Date.now(),
			source: entry.source,
		};
	}

	/** When the next fetch of `state` is due (see the file's head). */
	#dueAt(state: OwnState): number {
		if (this.#failed?.token === state.token) return this.#failed.retryAt;
		const { catalog } = state;
		if (catalog === null) return 0;
		if (this.#source.kind === "openrouter" && catalog.catalogAt !== state.catalogAt) return 0;
		return catalog.checkedAt + OWN_REFRESH_MS;
	}
}

/**
 * Where a catalog of `kind` that a login shows must come from (`undefined`: anywhere): a Radius catalog from the
 * gateway this Pi uses (its origin, as pi-ai's Radius provider names a catalog's source). Read once per account: the
 * server's gateway doesn't change while it runs.
 */
export function catalogSourceOf(kind: OwnCatalogKind): string | undefined {
	return kind === "radius" ? new URL(radiusGateway()).origin : undefined;
}

/**
 * A login's saved `catalog` as its account shows it: when it came from `source` (`catalogSourceOf`; another gateway's
 * models never get this login's bearer), else `null`.
 */
export function shownCatalog(catalog: AccountCatalog | null, source: string | undefined): AccountCatalog | null {
	if (catalog === null || source === undefined) return catalog;
	return catalog.source === source ? catalog : null;
}

/** `models`' usable ones (`usableModels`, `source` naming them in the log); refuses a list with models but none usable. */
function usable(models: readonly unknown[], source: string): AnyModel[] {
	const kept = usableModels(models, source);
	if (models.length > 0 && kept.length === 0) throw new Error(`${source} holds no usable model`);
	return kept;
}

/** No ambient credentials: the login's own only, never the server's environment variables or files. */
const NO_AMBIENT: AuthContext = { env: async () => undefined, fileExists: async () => false };

/**
 * The gateway's catalog for `auth`'s bearer, as a fresh pi-ai Radius provider persists it (its `refreshModels` in a
 * private `Models` whose store keeps what it writes): a provider shared across logins would show one's list to another.
 */
async function gatewayEntry(auth: RequestAuth["auth"], signal: AbortSignal): Promise<ModelsStoreEntry> {
	const provider = await loadProvider("radius");
	if (provider === undefined) throw new Error("pi-ai has no Radius provider");
	let written: ModelsStoreEntry | undefined;
	const models = createModels({
		credentials: bearerOnly(provider.id, auth.apiKey),
		modelsStore: {
			read: async () => undefined,
			write: async (_providerId, entry) => {
				written = entry;
			},
			delete: async () => {},
		},
		authContext: NO_AMBIENT,
	});
	models.setProvider(provider);
	const { aborted, errors } = await models.refresh({
		providers: [provider.id],
		allowNetwork: true,
		force: true,
		signal,
	});
	if (aborted) throw new Error(`the gateway didn't answer within ${OWN_FETCH_MS / 1000} s`);
	const error = errors.get(provider.id);
	if (error !== undefined) throw error;
	if (written === undefined) throw new Error("the gateway gave no list");
	return written;
}

/** pi-ai's credentials of one refresh: the login's bearer as an API key, read only. */
function bearerOnly(providerId: string, key: string | undefined): CredentialStore {
	const credential = key === undefined ? undefined : ({ type: "api_key", key } as const);
	return {
		read: async () => credential,
		list: async () => (credential === undefined ? [] : [{ providerId, type: credential.type }]),
		modify: async () => {
			throw new Error("providers: a login's credential is refreshed by its store");
		},
		delete: async () => {
			throw new Error("providers: a login's credential is removed by its store");
		},
	};
}

/**
 * A failed fetch's reason for the log and a Refresh's error: a thrown error's message (pi-ai's name the status or the
 * provider's answer), with the login's key `key` and any bearer the answer echoed taken out (`redactedAnswer`).
 */
function reasonOf(error: unknown, key: string | undefined): string {
	return redactedAnswer(error instanceof Error ? error.message : "an error", key ?? "");
}
