// Radius's models for the Pi's current sign-in (`GatewayModels`, one per `RadiusModelsOffered` object): the list the
// gateway's `/v1/config` gives the sign-in's organization, refreshed by pi-ai's Radius provider (its `refreshModels`)
// through a private `Models` whose `ModelsStore` is the sign-in's row (`models-lists.ts`) and whose credential is the
// sign-in's fresh bearer (`RadiusAccountSignIn.token`, handed to pi-ai as an API key: the bearer's rotation stays this
// plugin's). Until the sign-in has a list, pi-ai's shipped Radius list (none off Radius's own gateway).
//
// Each run (a restore of the saved list, a check of the gateway) gets a pi-ai Radius provider of its own: pi-ai's
// provider keeps the last list it published in memory and replaces it only when it restores a saved one or fetched one,
// so a provider shared across sign-ins would show a new sign-in without a saved list the previous one's models.
//
// When: the saved list is restored as the sign-in is followed (the object's open, a new sign-in), with no request. The
// gateway is checked once the list is older than four hours (none yet: at once), then every four hours while the
// object is live and the Pi's sign-in is usable (the timer waits while it must sign in again); a check that failed is
// tried again after a quarter of an hour, the last list kept. A person's Refresh (`check`) checks at once, one run at a
// time with the schedule's, and runs to its end whether or not its caller still waits. A check has 30 s from its
// bearer on, its save included: one cut off during its save can leave the saved list newer than the one shown, until
// the next check, Refresh or restart. A run's writes land only under the sign-in it started with: a sign-in again, a
// sign-out or the object's end (at once, before Chord drains its work) aborts it, as the schedule's end does its
// checks, and what it still wrote is never shown (the next `follow` deletes it).

import {
	type Api,
	type AuthContext,
	type Context,
	type CredentialStore,
	epochOf,
	isChordError,
	type JsonValue,
	type Model,
	reportError,
	sleep,
	untilAborted,
	type Writable,
	withCancel,
} from "@earendil-works/p4/v1";
import type { ModelCatalog, ModelInfo, ModelsRefreshedAt } from "@earendil-works/p4/v1/providers";
import { createModels, type ModelsStoreEntry } from "@earendil-works/p4/v1/server";
import { modelDefinition, modelInfo } from "@earendil-works/p4/v1/server/providers";
import { messages } from "./messages.ts";
import { type ModelsLists, SignInList } from "./models-lists.ts";
import { RADIUS_PROVIDER } from "./own.ts";
import { redacted } from "./problems.ts";
import { Queue } from "./queue.ts";
import { loadRadius } from "./radius-provider.ts";

/**
 * What the object shows for the sign-in it follows: nothing (no sign-in, or its list not restored yet), its list (the
 * gateway's, or pi-ai's shipped one until it has one: the models' summaries and their definitions as plain JSON by id)
 * with when it was refreshed, or why pi-ai's Radius provider couldn't be read.
 */
export type Listing =
	| { readonly kind: "none" }
	| {
			readonly kind: "listed";
			readonly signIn: string;
			readonly infos: ModelInfo[];
			readonly definitions: ReadonlyMap<string, JsonValue>;
			readonly refreshedAt: ModelsRefreshedAt;
	  }
	| { readonly kind: "failed"; readonly signIn: string; readonly catalog: ModelCatalog };

/** What a check came to: done, failed (why, redacted), no sign-in to check, or a sign-in again meanwhile. */
export type CheckOutcome =
	| { readonly kind: "done" }
	| { readonly kind: "failed"; readonly reason: string }
	| { readonly kind: "signedOut" }
	| { readonly kind: "superseded" };

/** Nothing shown. */
export const NO_LISTING: Listing = { kind: "none" };

/** A sign-in's list never fetched from the gateway. */
export const NOT_REFRESHED: ModelsRefreshedAt = { kind: "never" };

/** How long a refreshed list is used before the gateway is checked again. */
export const MODELS_REFRESH_MS = 4 * 60 * 60 * 1000;

/** How soon a check that failed is tried again. */
export const MODELS_RETRY_MS = 15 * 60 * 1000;

/** How long the gateway has to answer a check. */
export const GATEWAY_MS = 30_000;

/** The sign-in's fresh bearer, for a check. */
export type BearerOf = (signIn: string, context: Context) => Promise<string>;

/** Which sign-in the object follows: none yet (it hasn't looked), or the one it follows (`null`: signed out). */
type Followed = { readonly kind: "notYet" } | { readonly kind: "followed"; readonly signIn: string | null };

/** The list of the sign-in an object follows: see the file's head. */
export class GatewayModels {
	readonly #lists: ModelsLists;
	readonly #listing: Writable<Listing>;
	readonly #bearer: BearerOf;
	#followed: Followed = { kind: "notYet" };
	// Whether the Pi's sign-in is usable now: the timer waits while it isn't.
	#usable = false;
	// Aborted when the sign-in followed changes or the object ends: the runs under way stop.
	#runs = new AbortController();
	// The object's end (`endsWith`): a run started after it stops at once.
	#ended: AbortSignal | undefined;
	// When the next scheduled check is due (never without a sign-in).
	#dueAt = Number.POSITIVE_INFINITY;
	// Wakes the schedule when `#dueAt` or `#usable` changed.
	#moved = Promise.withResolvers<void>();
	// Restores and checks, one at a time, in the order asked.
	readonly #line = new Queue();

	constructor(lists: ModelsLists, listing: Writable<Listing>, bearer: BearerOf) {
		this.#lists = lists;
		this.#listing = listing;
		this.#bearer = bearer;
	}

	/**
	 * Follows sign-in `signIn` (`null`: none): every other sign-in's list deleted, its own restored from its row (no
	 * request), its next check scheduled by the row's age. The same sign-in again changes nothing; the first call always
	 * runs (a start deletes what a sign-in no longer current left).
	 */
	async follow(signIn: string | null, context: Context): Promise<void> {
		if (this.#followed.kind === "followed" && this.#followed.signIn === signIn) return;
		this.#followed = { kind: "followed", signIn };
		this.#runs.abort();
		this.#runs = new AbortController();
		if (this.#ended?.aborted === true) this.#runs.abort();
		this.#listing.set(NO_LISTING);
		this.#next(Number.POSITIVE_INFINITY);
		if (signIn === null) {
			await this.#lists.dropAll(context);
			return;
		}
		await this.#lists.keepOnly(signIn, context);
		const signal = this.#runs.signal;
		await this.#line.run(() => this.#restore(signIn, signal, context));
	}

	/** Says whether the Pi's sign-in is usable now (`usable`): the timer checks only while it is. */
	usable(usable: boolean): void {
		if (usable === this.#usable) return;
		this.#usable = usable;
		this.#wake();
	}

	/** Stops every run, now and to come, once `ended` aborts (the object's end, before Chord drains its work). */
	endsWith(ended: AbortSignal): void {
		this.#ended = ended;
		ended.addEventListener("abort", () => this.#runs.abort(), { once: true });
	}

	/** Checks the gateway whenever a check is due, until `ctx` ends (the object's live routine); failures reported. */
	async schedule(ctx: Context): Promise<void> {
		for (;;) {
			const wait = this.#usable ? this.#dueAt - Date.now() : Number.POSITIVE_INFINITY;
			if (wait > 0) {
				// Until the check is due, the schedule moved, or the object ends.
				const { context, cancel } = withCancel(ctx);
				const due = Number.isFinite(wait) ? sleep(wait, context) : untilAborted(context);
				await Promise.race([due.catch(() => {}), this.#moved.promise]);
				cancel();
				ctx.abortSignal?.throwIfAborted();
				continue;
			}
			const outcome = await this.check(ctx);
			ctx.abortSignal?.throwIfAborted();
			if (outcome.kind === "failed") reportError("radius: Radius's models were not refreshed", outcome.reason, ctx);
		}
	}

	/**
	 * Checks the gateway now for the sign-in followed, after a run under way; what it came to. A sign-in change, the
	 * object's end or the end of `context` (the schedule's routine; a person's Refresh passes one that never ends) stops
	 * it, else it runs to its end, bounded by `GATEWAY_MS`.
	 */
	check(context: Context): Promise<CheckOutcome> {
		return this.#line.run(async () => {
			const signIn = this.#followed.kind === "followed" ? this.#followed.signIn : null;
			if (signIn === null) return SIGNED_OUT;
			const stopped =
				context.abortSignal === undefined
					? this.#runs.signal
					: AbortSignal.any([this.#runs.signal, context.abortSignal]);
			const list = new SignInList(this.#lists, signIn, context);
			let bearer = "";
			let models: readonly Model<Api>[] | undefined;
			try {
				bearer = await this.#bearer(signIn, context);
				const deadline = AbortSignal.timeout(GATEWAY_MS);
				models = await refreshed(list, { kind: "gateway", bearer }, AbortSignal.any([stopped, deadline]));
			} catch (error) {
				if (stopped.aborted) return SUPERSEDED;
				const text = error instanceof Error ? error.message : String(error);
				return this.#failed(redacted(text, bearer));
			}
			if (stopped.aborted) return SUPERSEDED;
			// pi-ai tells its own abort as an aborted refresh: here only the deadline can have done it.
			if (models === undefined) return this.#failed(`the check didn't finish in ${GATEWAY_MS / 1000} s`);
			this.#listing.set(listed(signIn, models, list.entry));
			this.#next(MODELS_REFRESH_MS);
			return DONE;
		});
	}

	/** A check that failed for `reason`: the next one after a quarter of an hour. */
	#failed(reason: string): CheckOutcome {
		this.#next(MODELS_RETRY_MS);
		return { kind: "failed", reason };
	}

	/** Restores sign-in `signIn`'s saved list (pi-ai's shipped one without), unless `signal` ends first. */
	async #restore(signIn: string, signal: AbortSignal, context: Context): Promise<void> {
		const list = new SignInList(this.#lists, signIn, context);
		try {
			const models = await refreshed(list, SAVED, signal);
			if (models === undefined || signal.aborted) return;
			this.#listing.set(listed(signIn, models, list.entry));
			this.#next(savedDueAt(list.entry) - Date.now());
		} catch (error) {
			// A sign-in again, or the object's end (its store released under the read): nothing to show.
			if (signal.aborted || isChordError(error, "released")) return;
			reportError("radius: Radius's models were not read", error, context);
			const details = error instanceof Error ? error.message : String(error);
			this.#listing.set({
				kind: "failed",
				signIn,
				catalog: { kind: "failed", message: messages.message("modelsUnlisted"), details },
			});
			this.#next(MODELS_RETRY_MS);
		}
	}

	/** Moves the next scheduled check to `ms` from now, and wakes the schedule. */
	#next(ms: number): void {
		this.#dueAt = Date.now() + ms;
		this.#wake();
	}

	#wake(): void {
		this.#moved.resolve();
		this.#moved = Promise.withResolvers<void>();
	}
}

/**
 * When a saved `entry` is due a check: at once without one (or one never checked), else four hours after its check.
 */
export function savedDueAt(entry: ModelsStoreEntry | undefined): number {
	return entry?.checkedAt === undefined ? 0 : entry.checkedAt + MODELS_REFRESH_MS;
}

/** A run of pi-ai's refresh: the saved list only (no request), or the gateway's with the sign-in's bearer. */
type Run = { readonly kind: "saved" } | { readonly kind: "gateway"; readonly bearer: string };

/** A run restoring the saved list. */
const SAVED: Run = { kind: "saved" };

/**
 * The chat models a fresh pi-ai Radius provider lists after `run` over `list` (see the file's head); `undefined` when
 * `signal` ended it first. Throws when the provider can't be made, or the gateway's list can't be fetched or saved.
 */
async function refreshed(list: SignInList, run: Run, signal: AbortSignal): Promise<readonly Model<Api>[] | undefined> {
	const provider = await loadRadius();
	const models = createModels({ credentials: credentialsOf(run), modelsStore: list, authContext: NO_AMBIENT });
	models.setProvider(provider);
	const { aborted, errors } = await models.refresh({
		providers: [provider.id],
		allowNetwork: run.kind === "gateway",
		force: true,
		signal,
	});
	if (aborted) return undefined;
	const error = errors.get(provider.id);
	if (error !== undefined) throw error;
	return provider.getModels();
}

/** pi-ai's credentials for `run`: the bearer as an API key for the gateway, none for the saved list. */
function credentialsOf(run: Run): CredentialStore {
	const credential = run.kind === "gateway" ? ({ type: "api_key", key: run.bearer } as const) : undefined;
	return {
		read: async () => credential,
		list: async () => (credential === undefined ? [] : [{ providerId: RADIUS_PROVIDER, type: credential.type }]),
		modify: async () => {
			throw new Error("radius: the sign-in's bearer is refreshed by the sign-in");
		},
		delete: async () => {
			throw new Error("radius: the sign-in's bearer is removed by the sign-in");
		},
	};
}

/** No ambient credentials: the sign-in's bearer only, never the server's `RADIUS_API_KEY`. */
const NO_AMBIENT: AuthContext = { env: async () => undefined, fileExists: async () => false };

/** Sign-in `signIn`'s `models` as shown, refreshed when `entry` says. */
function listed(signIn: string, models: readonly Model<Api>[], entry: ModelsStoreEntry | undefined): Listing {
	return {
		kind: "listed",
		signIn,
		infos: models.map(modelInfo),
		definitions: new Map(models.map((model) => [model.id, modelDefinition(model)])),
		refreshedAt: entry?.checkedAt === undefined ? NOT_REFRESHED : { kind: "refreshed", at: epochOf(entry.checkedAt) },
	};
}

const DONE: CheckOutcome = { kind: "done" };
const SIGNED_OUT: CheckOutcome = { kind: "signedOut" };
const SUPERSEDED: CheckOutcome = { kind: "superseded" };
