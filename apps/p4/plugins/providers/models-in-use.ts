// The session's models in use on its worker (D377, D387): a held model provider's provider holds only the models the
// session's settings name (the session's model and each conversation's own, `SessionSettings`), fetched one by one
// (`SessionModels.definition`) and kept for the worker's life (a conversation may still run on an earlier model until
// its new one is configured; bounded by the distinct models chosen while the worker lives). It holds `SessionModels`
// as the session's worker in the part's effect context (a plain reference, D395: the part's `ready` is called only
// when a submit or resume waits, while a changed model's definition must be fetched before any wait, so the next
// request uses it), and `ModelProviderModels` of each provider it holds a definition of: a changed list fetches those
// definitions again; a model gone from it, or a provider gone from `SessionModels.providers`, is dropped, so a request
// for it is refused, never sent. Each change asks the part to be given again (its providers then compose a new
// `Models`, and the harness configures a conversation only once those offer its model: definition before configure).

import {
	type Api,
	type Context,
	type Model,
	PluginError,
	type Provider,
	type Reference,
	reportError,
	type Watchable,
	withCancel,
} from "@earendil-works/p4/v1";
import type { HarnessSession, InterfaceHeld, SessionSettings } from "@earendil-works/p4/v1/worker";
import { type ModelInfo, ModelProviderModels, type ModelProviderV1, SessionModels } from "./contract.ts";
import type { ModelProviderRequests } from "./contract.worker.ts";
import { heldProvider } from "./held-provider.ts";

/** A model provider held as the interface. */
type Held = InterfaceHeld<typeof ModelProviderV1>;

/** No models (a provider none of whose models is held). */
const NONE: readonly Model<Api>[] = Object.freeze([]);

/**
 * `SessionModels` as the part's effect holds it: the reference, its context, the session it holds for, and its
 * providers and completeness as last seen (`undefined` and `false` until its first frames).
 */
type Attached = {
	readonly ref: Reference<typeof SessionModels>;
	readonly context: Context;
	readonly session: HarnessSession;
	providers: readonly string[] | undefined;
	complete: boolean;
};

/** One provider's rows followed while the worker holds a definition of it: its last rows and how to stop. */
type Followed = { rows: readonly ModelInfo[] | undefined; readonly stop: () => void };

/** The session's models in use and their definitions; see the file's head. */
export class ModelsInUse {
	readonly #settings: () => SessionSettings | undefined | null;
	readonly #code: (kind: string) => ModelProviderRequests | undefined;
	/** `SessionModels`, held by the part's effect (`undefined`: none now). */
	#held: Attached | undefined;
	/** The definitions fetched, by thing, then by model id (each under the thing's id as its provider). */
	readonly #definitions = new Map<string, Map<string, Model<Api>>>();
	/** Each thing's models as one array, made once per change of its definitions. */
	readonly #lists = new Map<string, readonly Model<Api>[]>();
	/** The models the settings named during the worker's life, by thing. */
	readonly #named = new Map<string, Set<string>>();
	/** Fetches under way and fetches that failed (until their provider's rows change), as `<thing> <model>`. */
	readonly #fetching = new Set<string>();
	readonly #failed = new Set<string>();
	/** `ModelProviderModels` of each thing with a definition held. */
	readonly #followed = new Map<string, Followed>();
	/** The request code by kind, loaded once (a failed load is tried again). */
	readonly #loaded = new Map<string, Promise<Provider>>();
	/** Each held thing's provider, while its reference is the same. */
	#providers = new Map<string, { readonly ref: Held["ref"]; readonly provider: Provider }>();
	/** The parts' refreshes (`again`) and the waits for the next change (`ready`). */
	readonly #listeners = new Set<() => void>();
	readonly #waiters = new Set<() => void>();

	/** Models in use as `settings` name them, with each kind's request code from `code`. */
	constructor(
		settings: () => SessionSettings | undefined | null,
		code: (kind: string) => ModelProviderRequests | undefined,
	) {
		this.#settings = settings;
		this.#code = code;
	}

	/**
	 * Holds `SessionModels` for `session` as its worker until `context` ends (the part's effect context), following its
	 * providers and completeness.
	 */
	attach(session: HarnessSession, context: Context): void {
		const ref = session.hold(SessionModels, { session: session.session }, context);
		const held: Attached = { ref, context, session, providers: undefined, complete: false };
		this.#held = held;
		context.abortSignal?.addEventListener(
			"abort",
			() => {
				if (this.#held !== held) return;
				this.#held = undefined;
				for (const followed of this.#followed.values()) followed.stop();
				this.#followed.clear();
			},
			{ once: true },
		);
		this.#watch(ref.providers, context, (providers) => {
			held.providers = providers;
		});
		this.#watch(ref.complete, context, (complete) => {
			held.complete = complete;
		});
	}

	/**
	 * Fetches what the settings name now and the worker lacks, drops what `SessionModels` no longer lists, and wakes
	 * the waits (called on every change of the settings, of `SessionModels` and of a held provider's rows).
	 */
	sync(): void {
		for (const choice of choicesOf(this.#settings())) {
			const named = this.#named.get(choice.provider) ?? new Set<string>();
			named.add(choice.model);
			this.#named.set(choice.provider, named);
		}
		const held = this.#held;
		if (held?.providers !== undefined) {
			const listed = new Set(held.providers);
			for (const thing of [...this.#definitions.keys()]) if (!listed.has(thing)) this.#drop(thing);
			for (const [thing, models] of this.#named) {
				if (!listed.has(thing)) continue;
				for (const model of models) if (this.#lacks(thing, model)) this.#fetch(held, thing, model);
			}
		}
		this.#wake();
	}

	/** The provider of held model provider `held` (the same object while its reference is). */
	provider(held: Held): Provider {
		const known = this.#providers.get(held.thing);
		if (known?.ref === held.ref) return known.provider;
		const provider = heldProvider(held, { models: (thing) => this.models(thing), code: (kind) => this.#load(kind) });
		this.#providers.set(held.thing, { ref: held.ref, provider });
		return provider;
	}

	/** Forgets the providers of things no longer in `usable` (the part's held things given last). */
	keep(usable: readonly Held[]): void {
		const kept = new Map<string, { readonly ref: Held["ref"]; readonly provider: Provider }>();
		for (const { thing } of usable) {
			const known = this.#providers.get(thing);
			if (known !== undefined) kept.set(thing, known);
		}
		this.#providers = kept;
	}

	/** Thing `thing`'s models as fetched, under its id (the same array while its definitions are unchanged). */
	models(thing: string): readonly Model<Api>[] {
		let list = this.#lists.get(thing);
		if (list === undefined) {
			const definitions = this.#definitions.get(thing);
			list = definitions === undefined ? NONE : [...definitions.values()];
			this.#lists.set(thing, list);
		}
		return list;
	}

	/** `SessionModels` as held now (`undefined`: not yet, or no longer). */
	sessionModels(): Reference<typeof SessionModels> | undefined {
		return this.#held?.ref;
	}

	/** Calls `refresh` on each change of the definitions (the part's `again`); answers the stop. */
	listen(refresh: () => void): () => void {
		this.#listeners.add(refresh);
		return () => this.#listeners.delete(refresh);
	}

	/**
	 * Resolves once `SessionModels` is complete and the definitions of the models in use from listed providers are in
	 * (or failed, reported); cancelled first by `context` (the harness's bound), it fails naming the model providers
	 * still loading among `usable`.
	 */
	async ready(usable: readonly Held[], context: Context): Promise<void> {
		while (!this.#ready()) {
			try {
				await this.#next(context);
			} catch {
				const listed = new Set(this.#held?.providers ?? []);
				const loading = usable
					.map(({ thing }) => thing)
					.filter((thing) => !listed.has(thing) || this.#pending(thing));
				throw new PluginError(
					"providers.loading",
					`providers: the models of ${loading.join(", ")} are still loading`,
					{
						loading,
					},
				);
			}
		}
	}

	/** Whether `SessionModels` is complete and every model in use of a listed provider is fetched or failed. */
	#ready(): boolean {
		const held = this.#held;
		if (held?.providers === undefined || !held.complete) return false;
		const listed = new Set(held.providers);
		return choicesOf(this.#settings()).every(
			({ provider, model }) =>
				!listed.has(provider) || (!this.#lacks(provider, model) && !this.#fetching.has(keyOf(provider, model))),
		);
	}

	/** Follows `member` until `context` ends: each value told to `seen`, then everything synced. */
	#watch<T>(member: Watchable<T>, context: Context, seen: (value: T) => void): void {
		void member.watch(context).then(
			(watch) => {
				// A watch made as its context ended is stopped already: nothing to follow.
				if (context.abortSignal?.aborted === true) return;
				seen(watch.value);
				this.sync();
				watch.start(async (call) => {
					if (call.kind !== "value") return;
					seen(call.value);
					this.sync();
				});
			},
			// The hold ended before a value (its context ended, or the worker lost its grant): nothing to follow.
			() => undefined,
		);
	}

	/** Whether a model of `thing` in use is still being fetched. */
	#pending(thing: string): boolean {
		return choicesOf(this.#settings()).some(
			({ provider, model }) => provider === thing && this.#fetching.has(keyOf(thing, model)),
		);
	}

	/** Whether `thing`'s `model` is neither held, nor being fetched, nor failed since its rows last changed. */
	#lacks(thing: string, model: string): boolean {
		const key = keyOf(thing, model);
		return this.#definitions.get(thing)?.has(model) !== true && !this.#fetching.has(key) && !this.#failed.has(key);
	}

	/** Fetches `thing`'s `model` through `held`'s `SessionModels`; a refusal is reported and kept until its rows change. */
	#fetch(held: Attached, thing: string, model: string): void {
		const key = keyOf(thing, model);
		this.#fetching.add(key);
		const definition = held.ref.definition;
		// Granted to the session's own worker (`worker`): the only holder this runs as.
		void definition!({ provider: thing, model }, held.context).then(
			(found) => {
				this.#fetching.delete(key);
				if (this.#held !== held || !this.#named.get(thing)?.has(model)) return this.#wake();
				// pi-ai's definition as the server holds it, under the model provider's id here.
				this.#set(thing, model, { ...(found as Model<Api>), provider: thing });
				this.#follow(held, thing);
			},
			(error: unknown) => {
				this.#fetching.delete(key);
				if (this.#held !== held) return this.#wake();
				this.#failed.add(key);
				reportError(`providers: the definition of ${model} (${thing})`, error, held.context);
				this.#wake();
			},
		);
	}

	/** Follows `thing`'s `ModelProviderModels` while a definition of it is held: a changed list refetches or drops. */
	#follow(held: Attached, thing: string): void {
		if (this.#followed.has(thing)) return;
		const { context, cancel } = withCancel(held.context);
		const rows = held.session.hold(ModelProviderModels, { provider: thing }, context).models;
		const followed: Followed = { rows: undefined, stop: cancel };
		this.#followed.set(thing, followed);
		void rows.watch(context).then(
			(watch) => {
				// A watch made as its context ended is stopped already: nothing to follow.
				if (context.abortSignal?.aborted === true) return;
				followed.rows = watch.value;
				watch.start(async (call) => {
					if (call.kind !== "value" || call.value === followed.rows) return;
					followed.rows = call.value;
					this.#changedRows(held, thing, call.value);
				});
			},
			() => undefined,
		);
	}

	/**
	 * `thing`'s rows changed to `rows`: a model gone from them is dropped; the others are fetched again (the account
	 * changed); failures of its models are forgotten.
	 */
	#changedRows(held: Attached, thing: string, rows: readonly ModelInfo[]): void {
		const offered = new Set(rows.map(({ id }) => id));
		for (const key of [...this.#failed]) if (key.startsWith(`${thing} `)) this.#failed.delete(key);
		const definitions = this.#definitions.get(thing);
		if (definitions === undefined) return;
		const again = [...definitions.keys()];
		this.#drop(thing);
		for (const model of again) if (offered.has(model)) this.#fetch(held, thing, model);
		this.#wake();
	}

	/** Holds `model`'s definition of `thing`, and tells the parts. */
	#set(thing: string, model: string, definition: Model<Api>): void {
		const definitions = this.#definitions.get(thing) ?? new Map<string, Model<Api>>();
		definitions.set(model, definition);
		this.#definitions.set(thing, definitions);
		this.#lists.delete(thing);
		this.#changed();
	}

	/** Drops every definition of `thing` (its provider no longer listed, or its rows changed), and tells the parts. */
	#drop(thing: string): void {
		if (!this.#definitions.delete(thing)) return;
		this.#lists.delete(thing);
		this.#followed.get(thing)?.stop();
		this.#followed.delete(thing);
		this.#changed();
	}

	/** The definitions changed: the parts are given again (a new `Models`), the waits wake. */
	#changed(): void {
		// The listeners now: a refresh gives the part again, whose `again` adds its own listener during this loop.
		for (const refresh of [...this.#listeners]) refresh();
		this.#wake();
	}

	/** Wakes every wait for the next change. */
	#wake(): void {
		const waiters = [...this.#waiters];
		this.#waiters.clear();
		for (const wake of waiters) wake();
	}

	/** Resolves at the next change; rejects when `context` is cancelled (the waiter leaves nothing behind). */
	#next(context: Context): Promise<void> {
		return new Promise<void>((resolve, reject) => {
			const signal = context.abortSignal;
			if (signal?.aborted === true) return reject(signal.reason);
			const wake = () => {
				signal?.removeEventListener("abort", abort);
				resolve();
			};
			const abort = () => {
				this.#waiters.delete(wake);
				reject(signal?.reason);
			};
			signal?.addEventListener("abort", abort, { once: true });
			this.#waiters.add(wake);
		});
	}

	/** Kind `kind`'s request code, loaded once; a failed load is tried again at the next request. */
	#load(kind: string): Promise<Provider> {
		let loading = this.#loaded.get(kind);
		if (loading === undefined) {
			const entry = this.#code(kind);
			if (entry === undefined)
				return Promise.reject(new PluginError("providers.noCode", `providers: no request code for ${kind}`));
			loading = entry.load();
			this.#loaded.set(kind, loading);
			loading.catch(() => {
				if (this.#loaded.get(kind) === loading) this.#loaded.delete(kind);
			});
		}
		return loading;
	}
}

/** `<thing> <model>`: a fetch's key (a thing's id has no space). */
function keyOf(thing: string, model: string): string {
	return `${thing} ${model}`;
}

/** The model choices `settings` name now: the session's model and each conversation's own. */
function choicesOf(settings: SessionSettings | undefined | null): { provider: string; model: string }[] {
	if (settings === undefined || settings === null) return [];
	const choices: { provider: string; model: string }[] = [];
	if (settings.model !== null) choices.push(settings.model);
	for (const own of settings.conversations.values())
		if (own.model !== undefined && own.model !== null) choices.push(own.model);
	return choices;
}
