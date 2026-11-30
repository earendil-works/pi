// What a session's agent gets from what it holds (target §6; decisions 135, 142; p3's `agent-parts.ts`, made tidy to
// the target): one Durable registry, one `Models` and the execution environments, kept in step with the holding
// (`HeldThings`), the kinds' parts on this worker (`ThingHarnessParts`) and the always-installed extensions
// (`HarnessPlugins`). The harness's own extensions are installed once at open, then the `HarnessPlugins` ones; each
// kind's part is called with every held thing of its kind (also none) and its extension is installed under the kind's
// name: a kind given again is replaced in place and keeps its position, one no longer registered is uninstalled, a new
// one appends. Nothing is ever reordered. Providers compose into a new `Models` when they change; `again` calls a part
// again; an effect runs once before the part's new tasks are installed.

import { BACKGROUND_CONTEXT, type Context, reportError, type TableItem } from "@earendil-works/p4/v1";
import {
	createModels,
	type ExecutionEnv,
	type Extension,
	type HarnessEffects,
	type HarnessLocation,
	type HarnessPart,
	type HarnessSession,
	type HeldThing,
	type Holding,
	type Models,
	type PromptSection,
	type Registry,
	type ThingHarness,
} from "@earendil-works/p4/v1/worker";

/** The kinds' parts by kind name (the composed `ThingHarnessParts`). */
export type Parts = ReadonlyMap<string, TableItem<ThingHarness>>;

/** The always-installed extensions by name (the composed `HarnessPlugins`). */
export type Plugins = ReadonlyMap<string, TableItem<Extension>>;

/** What one kind gives now, and what it was given from (its held things and its part). */
type Given = {
	readonly things: readonly HeldThing[];
	readonly part: ThingHarness["part"];
	readonly result: HarnessPart;
	/** What is installed for the kind; `undefined`: nothing (its part threw, or Durable refused it). */
	readonly extension: Extension | undefined;
	/** Stops following what the part asked to follow (`again`); set once given. */
	stop: (() => void) | undefined;
};

/** One kind's effect: the function, and whether it ran through (its tasks are installed then). */
type Effect = { readonly run: NonNullable<HarnessPart["effect"]>; ran: boolean; readonly done: Promise<void> };

/** No held thing (the same array for every kind not held, so it never counts as a change). */
const NOTHING: readonly HeldThing[] = Object.freeze([]);

/** The agent's registry, models and environments over what it holds. */
export class AgentParts {
	readonly #registry: Registry;
	readonly #session: HarnessSession;
	readonly #effects: HarnessEffects;
	/** The context effects and `again`'s calls run in: the harness's (aborted when it closes). */
	readonly #context: Context;
	#models: Models = createModels();
	/** What each kind gives, by kind name, in the order of first install. */
	#given: ReadonlyMap<string, Given> = new Map();
	/** The `HarnessPlugins` extensions installed, by name. */
	#plugins: ReadonlyMap<string, Extension> = new Map();
	/** What the last apply was given; the same again changes nothing. */
	#applied: { readonly holding: Holding; readonly parts: Parts } | undefined;
	/** Whether the harness these parts were given to closed (`close`). */
	#closed = false;
	/** The kinds whose part asked to be given again (`again`, an effect that ran) since the last apply. */
	readonly #stale = new Set<string>();
	/** Each kind's effect, by kind name, while the part gives it. */
	readonly #ran = new Map<string, Effect>();
	/** What was reported already (`<kind>:<why>`), so a kind that stays broken is reported once. */
	readonly #reported = new Set<string>();

	/**
	 * The agent's parts for `session`, kept in `registry` (the one Durable opened with): `own` (the harness's
	 * extensions) installed first; effects run with `effects` in `context` (the harness's).
	 */
	constructor(
		registry: Registry,
		session: HarnessSession,
		own: readonly Extension[],
		effects: HarnessEffects,
		context: Context,
	) {
		this.#registry = registry;
		this.#session = session;
		this.#effects = effects;
		this.#context = context;
		for (const extension of own) registry.install(extension);
	}

	/** The current models (a new `Models` per change of the providers: a running stream keeps the one it took). */
	get models(): Models {
		return this.#models;
	}

	/** The environment at `location`: the first kind's that gives one there; `undefined`: none does. */
	async env(location: HarnessLocation, context: Context): Promise<ExecutionEnv | undefined> {
		for (const given of this.#given.values()) {
			const env = await given.result.env?.(location, context);
			if (env !== undefined) return env;
		}
		return undefined;
	}

	/**
	 * Installs the `HarnessPlugins` extensions: a new name appends, a new object of a name is replaced in place, a name
	 * gone is uninstalled; one Durable refuses is left out, reported.
	 */
	plugins(plugins: Plugins): void {
		const next = new Map<string, Extension>();
		for (const [name, { value }] of plugins) {
			if (this.#plugins.get(name) === value || this.#install(`plugin ${name}`, value)) next.set(name, value);
		}
		for (const [name, extension] of this.#plugins) if (!next.has(name)) this.#registry.uninstall(extension);
		this.#plugins = next;
	}

	/**
	 * Applies `holding` with `parts`: calls each part whose held things or function changed (or that asked again),
	 * installs its extension in place, uninstalls the kinds no longer registered, and composes the providers again when
	 * they changed. Synchronous, so a submit that applies first never runs against an older registry.
	 */
	apply(holding: Holding, parts: Parts): void {
		if (holding === this.#applied?.holding && parts === this.#applied.parts && this.#stale.size === 0) return;
		this.#applied = { holding, parts };
		const before = this.#given;
		const next = new Map<string, Given>();
		for (const kind of [...before.keys(), ...parts.keys()]) {
			const part = parts.get(kind)?.value.part;
			if (part === undefined || next.has(kind)) continue;
			const things = holding.things.get(kind) ?? NOTHING;
			const old = before.get(kind);
			next.set(
				kind,
				old !== undefined && old.things === things && old.part === part && !this.#stale.has(kind)
					? old
					: this.#give(kind, things, part, old),
			);
		}
		this.#stale.clear();
		for (const [kind, given] of before) {
			if (next.get(kind) === given) continue;
			given.stop?.();
			const extension = next.get(kind)?.extension;
			// Durable replaces an installed name in place; a kind that gives nothing now, or is gone, is uninstalled.
			if (given.extension !== undefined && extension === undefined) this.#registry.uninstall(given.extension);
			if (!next.has(kind)) this.#ran.delete(kind);
		}
		this.#given = next;
		if (providersChanged(before, next)) this.#models = this.#compose(next);
	}

	/**
	 * Resolves once every kind's contribution is complete (`ready`: a login's models) and every effect under way ran;
	 * rejects with the first that `context` cancelled first.
	 */
	async ready(context: Context): Promise<void> {
		await Promise.all([
			...[...this.#given.values()].map((given) => given.result.ready?.(context)),
			...[...this.#ran.values()].map((effect) => effect.done),
		]);
	}

	/** The id of the provider held thing `thing` gives (a login's); `undefined`: none. */
	providerOf(thing: string): string | undefined {
		for (const given of this.#given.values()) {
			// A kind gives few providers: its list is looked over.
			const provider = given.result.providers?.find((one) => one.thing === thing)?.provider;
			if (provider !== undefined) return provider.id;
		}
		return undefined;
	}

	/** Ends what the parts follow (`again`): the harness these parts were given to closed. */
	close(): void {
		this.#closed = true;
		for (const given of this.#given.values()) given.stop?.();
	}

	/**
	 * What `kind`'s held `things` give through `part`, installed: the same fields as `old`'s keep its extension object;
	 * a part that throws, or an extension Durable refuses, gives that kind nothing (what it gave before is not what it
	 * gives now), reported.
	 */
	#give(kind: string, things: readonly HeldThing[], part: ThingHarness["part"], old: Given | undefined): Given {
		let result: HarnessPart;
		try {
			result = part(things, this.#session);
		} catch (error) {
			// A kind's part is another plugin's code: its failure gives that kind nothing, the others keep theirs.
			this.#report(kind, "part", error);
			return { things, part, result: {}, extension: undefined, stop: undefined };
		}
		const tasks = this.#tasks(kind, result, old);
		const extension =
			old?.extension !== undefined && sameResult(old.result, result) && sameList(old.extension.tasks, tasks)
				? old.extension
				: extensionOf(kind, result, tasks);
		const installed = extension === old?.extension || this.#install(kind, extension);
		const given: Given = { things, part, result, extension: installed ? extension : undefined, stop: undefined };
		given.stop = result.again?.(() => this.#refresh(kind, given));
		return given;
	}

	/**
	 * The tasks of `kind`'s extension: all of `result`'s once its effect ran, else only those its installed extension
	 * had (a new task waits for the effect, which may move the data it reads); starts the effect when it is new.
	 */
	#tasks(kind: string, result: HarnessPart, old: Given | undefined): HarnessPart["tasks"] {
		if (result.effect === undefined) return result.tasks;
		const effect = this.#ran.get(kind);
		if (effect?.run === result.effect && effect.ran) return result.tasks;
		if (effect?.run !== result.effect) this.#ran.set(kind, this.#run(kind, result.effect));
		const had = new Set(old?.extension?.tasks?.map((task) => task.definition.name));
		return result.tasks?.filter((task) => had.has(task.definition.name));
	}

	/** Runs `kind`'s effect `run`; once it ran through, the kind is given again with every task; a throw is reported. */
	#run(kind: string, run: NonNullable<HarnessPart["effect"]>): Effect {
		const effect: Effect = {
			run,
			ran: false,
			done: run(this.#effects, this.#context).then(
				() => {
					effect.ran = true;
					this.#refreshKind(kind);
				},
				(error: unknown) => {
					// Its new tasks stay out until the part's next call runs the effect again.
					if (this.#ran.get(kind) === effect) this.#ran.delete(kind);
					this.#report(kind, "effect", error);
				},
			),
		};
		return effect;
	}

	/** Gives `kind` again at once, if `given` is still what it gives (its part asked: `again`). */
	#refresh(kind: string, given: Given): void {
		if (this.#given.get(kind) === given) this.#refreshKind(kind);
	}

	/** Gives `kind` again at once (after the last apply's holding and parts), unless the harness closed. */
	#refreshKind(kind: string): void {
		const applied = this.#applied;
		if (this.#closed || applied === undefined) return;
		this.#stale.add(kind);
		this.apply(applied.holding, applied.parts);
	}

	/** Installs `extension` (a kind's, or a plugin's under `key`); one Durable refuses is left out and reported. */
	#install(key: string, extension: Extension): boolean {
		try {
			this.#registry.install(extension);
			return true;
		} catch (error) {
			this.#report(key, "install", error);
			return false;
		}
	}

	/** A new `Models` with every kind's providers in order; a provider id given twice: the first wins, reported. */
	#compose(given: ReadonlyMap<string, Given>): Models {
		const models = createModels();
		const taken = new Map<string, string>();
		for (const [kind, { result }] of given) {
			for (const { provider } of result.providers ?? []) {
				const first = taken.get(provider.id);
				if (first !== undefined) {
					this.#report(
						kind,
						`provider:${provider.id}`,
						new Error(`provider ${provider.id} is ${first}'s already`),
					);
					continue;
				}
				taken.set(provider.id, kind);
				models.setProvider(provider);
			}
		}
		return models;
	}

	/** Reports `error` about `key` once per `why`. */
	#report(key: string, why: string, error: unknown): void {
		const reported = `${key}:${why}`;
		if (this.#reported.has(reported)) return;
		this.#reported.add(reported);
		reportError(`p4 harness: session ${this.#session.session}: ${key}`, error, BACKGROUND_CONTEXT);
	}
}

/** `kind`'s extension from its part's `result`, with `tasks`: named after the kind, also when it gives nothing. */
function extensionOf(kind: string, result: HarnessPart, tasks: HarnessPart["tasks"]): Extension {
	const sections = sectionsOf(result.prompt);
	return {
		name: kind,
		...(result.namespace === undefined ? {} : { namespace: result.namespace }),
		...(result.tools === undefined ? {} : { tools: result.tools }),
		...(sections === undefined ? {} : { sections }),
		...(tasks === undefined ? {} : { tasks }),
	};
}

/** Whether two results of a part give the same extension: the same namespace, tools and sections. */
function sameResult(a: HarnessPart, b: HarnessPart): boolean {
	return (
		a.namespace?.name === b.namespace?.name &&
		a.namespace?.description === b.namespace?.description &&
		a.namespace?.instructions === b.namespace?.instructions &&
		sameList(a.tools, b.tools) &&
		sameList(sectionsOf(a.prompt), sectionsOf(b.prompt))
	);
}

/** A part's prompt sections as a list (it may give one section or several). */
function sectionsOf(prompt: HarnessPart["prompt"]): readonly PromptSection[] | undefined {
	return prompt === undefined || Array.isArray(prompt) ? prompt : [prompt as PromptSection];
}

/** Whether two lists hold the same objects in the same order (absent and empty are the same). */
function sameList<T>(a: readonly T[] | undefined, b: readonly T[] | undefined): boolean {
	const x = a ?? NOTHING;
	const y = b ?? NOTHING;
	return x.length === y.length && x.every((item, i) => item === y[i]);
}

/** Whether the providers differ between two applies: other kinds with providers, or other providers of one. */
function providersChanged(before: ReadonlyMap<string, Given>, next: ReadonlyMap<string, Given>): boolean {
	const withProviders = (given: ReadonlyMap<string, Given>) =>
		[...given].filter(([, g]) => (g.result.providers?.length ?? 0) > 0);
	const a = withProviders(before);
	const b = withProviders(next);
	return (
		a.length !== b.length ||
		a.some(([kind, g], i) => b[i]?.[0] !== kind || b[i]?.[1].result.providers !== g.result.providers)
	);
}
