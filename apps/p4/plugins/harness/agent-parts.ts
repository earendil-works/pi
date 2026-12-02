// What a session's agent gets from what it holds (target §6; decisions 135, 142; p3's `agent-parts.ts`, made tidy to
// the target): one Durable registry, one `Models` and the execution environments, kept in step with the holding
// (`HeldThings`), the kinds' parts on this worker (`ThingHarnessParts`), the interface-wide parts
// (`InterfaceHarnessParts`) and the always-installed extensions (`HarnessPlugins`). At open the harness's own
// extensions and the always-installed ones are installed (code mode, the `HarnessPlugins` ones, image fitting); each
// kind's part is called with every held thing of its kind (also none), each plugin's interface-wide part with every
// held thing implementing its interface whatever its kind (also none), and each part's extension is installed under
// its kind's name (an interface part's under `<interface>@<plugin>`) (`installs.ts`: one owner per name, departures before arrivals,
// never reordered), its tools behind code mode unless direct (`installed-tool.ts`). A part is another plugin's code:
// every call into it is guarded per kind. An effect runs once per kind and part function, after the extension that
// holds the part's new tasks back is installed; once it ran, those tasks are installed. Providers of the installed
// kinds compose into a new `Models` when they change.

import { BACKGROUND_CONTEXT, type Context, reportError, type TableItem, withCancel } from "@earendil-works/p4/v1";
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
	type InterfaceHarness,
	type KindPart,
	type Models,
	type PromptSection,
	type Provider,
	type Registry,
	type ThingHarness,
} from "@earendil-works/p4/v1/worker";
import { installedTool } from "./installed-tool.ts";
import { Installs } from "./installs.ts";
import { Completion } from "./waits.ts";

/** The kinds' parts by kind name (the composed `ThingHarnessParts`). */
export type Parts = ReadonlyMap<string, TableItem<ThingHarness>>;

/** The interface-wide parts by interface name, each plugin's (the composed `InterfaceHarnessParts`). */
export type InterfaceParts = ReadonlyMap<string, readonly TableItem<InterfaceHarness>[]>;

/** The always-installed extensions by name (the composed `HarnessPlugins`). */
export type Plugins = ReadonlyMap<string, TableItem<Extension>>;

/** The harness's own extensions: `before` the always-installed ones (code mode), `after` them (image fitting). */
export type Own = { readonly before: readonly Extension[]; readonly after: readonly Extension[] };

/** What one kind gives now, and what it was given from (its held things and its part). */
type Given = {
	readonly things: readonly HeldThing[];
	readonly part: KindPart;
	/** What the part answered; nothing (`{}`) when it or its `again` threw. Set once given. */
	result: HarnessPart;
	/** What the kind wants installed; `undefined`: nothing (its part or its `again` threw). */
	extension: Extension | undefined;
	/** The extension with every task, while `extension` holds the new ones back for the part's effect. */
	full: Extension | undefined;
	/** Stops following what the part asked to follow (`again`). */
	stop: (() => void) | undefined;
	/** Its `ready`, called once for the give when first waited for; ends with the give. */
	readiness: Readiness | undefined;
};

/**
 * One give's `ready` under way or done, in a context of its own that ends with the give, and the session's settings it
 * was asked with (a part's readiness is for what the session chose: other settings ask it again).
 */
type Readiness = { readonly done: Completion; readonly cancel: () => void; readonly settings: unknown };

/** One kind's effect, run once per part function: running (its new tasks held back) or ran. */
type Effect = {
	readonly part: KindPart;
	ran: boolean;
	/** Comes once it ran, failed or ended: what readiness waits for (each waiter detachable). */
	readonly done: Completion;
	/** Ends it: its kind is gone, its part replaced, the holding withdrawn, or the harness closed. */
	readonly cancel: () => void;
};

/** What the parts were last given: the holding and the parts tables. */
type Inputs = { readonly holding: Holding; readonly parts: Parts; readonly interfaces: InterfaceParts };

/** What one part is to be given: its function and the held things it is called with. */
type Wanted = { readonly part: KindPart; readonly things: readonly HeldThing[] };

/** No held thing (the same array for every kind not held, so it never counts as a change). */
const NOTHING: readonly HeldThing[] = Object.freeze([]);

/** What a kind gives whose part or `again` threw. */
const NO_RESULT: HarnessPart = Object.freeze({});

/** The agent's registry, models and environments over what it holds. */
export class AgentParts {
	readonly #installs: Installs;
	readonly #session: HarnessSession;
	readonly #effects: HarnessEffects;
	/** The harness's context: effects run in a child of it, and it is aborted when the harness closes. */
	readonly #context: Context;
	#models: Models = createModels();
	/** Told each new `Models` (the settings follower writes a model only once the models have it). */
	readonly #composed: () => void;
	/** What each kind gives, by kind name, in the order of first install; a new map per apply that changed it. */
	#given: ReadonlyMap<string, Given> = new Map();
	/** The names of the `HarnessPlugins` extensions given last. */
	#plugins: Plugins = new Map();
	/**
	 * Each contributed `HarnessPlugins` extension as installed (its tools through `installedTool`), by the contributed
	 * object: an unchanged contribution keeps its installed object, which `Installs` compares by identity.
	 */
	readonly #installedPlugins = new WeakMap<Extension, Extension>();
	/** What the parts are to be given (`undefined`: no holding), and what they were given last. */
	#inputs: Inputs | undefined;
	#applied: Inputs | undefined;
	/** The kinds whose part asked to be given again (`again`), with the give that asked. */
	#stale = new Map<string, Given>();
	/** Whether an apply runs (a refresh asked during it is taken by its next round). */
	#applying = false;
	#closed = false;
	/** Counts what readiness must wait for anew: each new set of gives, each effect started. */
	#generation = 0;
	/** Each kind's effect, by kind name. */
	readonly #running = new Map<string, Effect>();
	/** Gives whose effect starts once their extension is installed. */
	readonly #starting = new Set<Given>();
	/** The providers the current `Models` was composed from: each installed kind that gives some, in order. */
	#providers: readonly (readonly [string, readonly Provider[]])[] = [];
	/** What was reported already (`<key>:<why>`), so a kind that stays broken is reported once. */
	readonly #reported = new Set<string>();

	/**
	 * The agent's parts for `session`, kept in `registry` (the one Durable opened with), with `own` and `plugins`
	 * installed at once, `composed` told of each new `Models`; effects run with `effects` in a child of `context`.
	 */
	constructor(
		registry: Registry,
		session: HarnessSession,
		own: Own,
		plugins: Plugins,
		effects: HarnessEffects,
		composed: () => void,
		context: Context,
	) {
		this.#session = session;
		this.#effects = effects;
		this.#composed = composed;
		this.#context = context;
		this.#installs = new Installs(registry, [...own.before, ...own.after], (source, name, why, error) =>
			this.#report(source === "kind" ? name : `${source} ${name}`, why, error),
		);
		this.#installs.change("own", new Map(own.before.map((extension) => [extension.name, extension])));
		this.plugins(plugins);
		this.#installs.change("own", new Map(own.after.map((extension) => [extension.name, extension])));
	}

	/**
	 * Counts each new set of gives and each effect started: a reader that waited for `ready` and then for something else
	 * compares it to know whether the parts changed meanwhile.
	 */
	get generation(): number {
		return this.#generation;
	}

	/** The current models (a new `Models` per change of the providers: a running stream keeps the one it took). */
	get models(): Models {
		return this.#models;
	}

	/**
	 * The environment at `location`: the first installed kind's that gives one there (a kind left out, refused or
	 * losing its name, gives none, as it gives no providers); `undefined`: none does. The gives are those of the call's
	 * start: one replaced or withdrawn meanwhile is skipped before it is asked, and its answer, a failure included,
	 * counts for nothing (the next kind is asked).
	 */
	async env(location: HarnessLocation, context: Context): Promise<ExecutionEnv | undefined> {
		// The map of the call's start: an apply makes a new one, never changes it.
		for (const [kind, given] of this.#given) {
			const current = () => this.#given.get(kind) === given;
			if (given.result.env === undefined || !current() || this.#installs.installed("kind", kind) === undefined)
				continue;
			try {
				const env = await given.result.env(location, context);
				if (env !== undefined && current()) return env;
			} catch (error) {
				if (context.abortSignal?.aborted === true) throw error;
				if (current()) this.#report(kind, "env", error);
			}
		}
		return undefined;
	}

	/**
	 * Installs the `HarnessPlugins` extensions: a new name appends, a new object of a name is replaced in place, a name
	 * gone is uninstalled; one Durable refuses or whose name another source has is left out, reported.
	 */
	plugins(plugins: Plugins): void {
		const changes = new Map<string, Extension | undefined>();
		for (const name of this.#plugins.keys()) if (!plugins.has(name)) changes.set(name, undefined);
		for (const [name, { value }] of plugins) changes.set(name, this.#installedPlugin(value));
		this.#plugins = plugins;
		this.#installs.change("plugin", changes);
		this.#installed();
	}

	/** `extension` as the harness installs it: its tools as a part's (`installedTool`), one object per contribution. */
	#installedPlugin(extension: Extension): Extension {
		let installed = this.#installedPlugins.get(extension);
		if (installed === undefined) {
			installed =
				extension.tools === undefined ? extension : { ...extension, tools: extension.tools.map(installedTool) };
			this.#installedPlugins.set(extension, installed);
		}
		return installed;
	}

	/**
	 * Applies `holding` with `parts` and `interfaces`: calls each part whose held things or function changed (or that
	 * asked again), installs what changed, and composes the providers again when they changed. Synchronous, so a submit
	 * that applies first never runs against an older registry.
	 */
	apply(holding: Holding, parts: Parts, interfaces: InterfaceParts): void {
		const inputs = this.#inputs;
		if (holding !== inputs?.holding || parts !== inputs.parts || interfaces !== inputs.interfaces)
			this.#inputs = { holding, parts, interfaces };
		this.#settle();
	}

	/** The holding is withdrawn (no plugin gives one): every kind's extension leaves, its effect and watch end. */
	withdraw(): void {
		this.#inputs = undefined;
		this.#settle();
	}

	/**
	 * Resolves once every kind's contribution is complete (`ready`: a model provider's models) and every effect under
	 * way ran, for what the parts were given last when it resolves (a give or an effect started during the wait is
	 * waited for too; a give or effect that ends meanwhile stops being waited for). Each give's `ready` is called once
	 * per value of the session's settings (`settings()`, read anew each round, so every caller asks for the same: a
	 * changed choice may need what the part hasn't got yet, a model's definition), in the give's own context, and shared
	 * by every caller; one that fails is reported and counts as ready. It answers for the settings as they are when it
	 * answers (changed during a round, it goes round again). Rejects when `context` is cancelled, keeping nothing of the
	 * caller in what it waited on (`Completion`).
	 */
	async ready(context: Context, settings: () => unknown): Promise<void> {
		for (;;) {
			const generation = this.#generation;
			const chosen = settings();
			const waits: Promise<void>[] = [];
			for (const [kind, given] of this.#given)
				if (given.result.ready !== undefined) waits.push(this.#readiness(kind, given, chosen).wait(context));
			for (const effect of this.#running.values()) if (!effect.ran) waits.push(effect.done.wait(context));
			await Promise.all(waits);
			// Ready for the settings as they are when it answers: changed during the wait, it goes round again.
			if (this.#generation === generation && settings() === chosen) return;
		}
	}

	/**
	 * Ends what the parts follow (`again`) and their effects: the harness these parts were given to closed. An effect
	 * leaves `#running` before it is cancelled (`#end`), so one that returns after its abort installs nothing.
	 */
	close(): void {
		this.#closed = true;
		for (const [kind, given] of this.#given) this.#leave(kind, given);
		for (const kind of [...this.#running.keys()]) this.#end(kind);
	}

	/** Applies until the parts were given what they are to be given and no kind asks again. */
	#settle(): void {
		if (this.#applying || this.#closed) return;
		this.#applying = true;
		try {
			while (this.#inputs !== this.#applied || this.#stale.size > 0) this.#applyOnce();
		} finally {
			this.#applying = false;
		}
	}

	/** One round of `#settle`: gives the kinds that changed, installs what they give, ends what is gone. */
	#applyOnce(): void {
		const inputs = this.#inputs;
		const stale = this.#stale;
		this.#applied = inputs;
		this.#stale = new Map();
		const before = this.#given;
		const next = new Map<string, Given>();
		const wanted = inputs === undefined ? new Map<string, Wanted>() : wantedOf(inputs, before);
		for (const kind of [...before.keys(), ...wanted.keys()]) {
			const entry = wanted.get(kind);
			if (entry === undefined || next.has(kind)) continue;
			const { part, things } = entry;
			const old = before.get(kind);
			const same = old !== undefined && old.things === things && old.part === part && stale.get(kind) !== old;
			next.set(kind, same ? old : this.#give(kind, things, part, old));
		}
		const changes = new Map<string, Extension | undefined>();
		for (const [kind, given] of before) {
			if (next.get(kind) === given) continue;
			this.#leave(kind, given);
			this.#starting.delete(given);
			if (next.has(kind)) continue;
			changes.set(kind, undefined);
			this.#end(kind);
		}
		for (const [kind, given] of next) {
			if (before.get(kind) === given) continue;
			changes.set(kind, given.extension);
			// An effect of the kind's earlier part function (a reload) ends; the new part's runs once installed.
			if (this.#running.get(kind)?.part !== given.part) this.#end(kind);
		}
		// Every new give and every departure is in `changes`: the gives changed exactly when it has an entry.
		if (changes.size > 0) this.#generation++;
		this.#given = next;
		this.#installs.change("kind", changes);
		this.#installed();
	}

	/**
	 * What `kind`'s held `things` give through `part`: the same fields as `old`'s keep its extension object; a new task
	 * waits for the part's effect, which starts once the extension is installed. A part or `again` that throws gives
	 * that kind nothing, reported.
	 */
	#give(kind: string, things: readonly HeldThing[], part: KindPart, old: Given | undefined): Given {
		const given: Given = {
			things,
			part,
			result: NO_RESULT,
			extension: undefined,
			full: undefined,
			stop: undefined,
			readiness: undefined,
		};
		try {
			const result = part(things, this.#session);
			// Attached before the give is current: a refresh it asks for at once is taken by the apply's next round.
			given.stop = result.again?.(() => this.#refresh(kind, given));
			given.result = result;
		} catch (error) {
			// A kind's part is another plugin's code: its failure gives that kind nothing, the others keep theirs.
			this.#report(kind, "part", error);
			return given;
		}
		const { result } = given;
		const effect = this.#running.get(kind);
		const waits = result.effect !== undefined && (effect?.part !== part || !effect.ran);
		const installed = new Set(this.#installs.installed("kind", kind)?.tasks?.map((task) => task.definition.name));
		const tasks = waits ? result.tasks?.filter((task) => installed.has(task.definition.name)) : result.tasks;
		given.extension =
			old?.extension !== undefined && sameResult(old.result, result) && sameList(old.extension.tasks, tasks)
				? old.extension
				: extensionOf(kind, result, tasks);
		if (tasks !== result.tasks) given.full = extensionOf(kind, result, result.tasks);
		if (waits && effect?.part !== part) this.#starting.add(given);
		return given;
	}

	/**
	 * After the registry changed: starts the effects whose extension got in, composes the providers if they changed.
	 */
	#installed(): void {
		for (const given of this.#starting) {
			const kind = given.extension?.name;
			if (kind === undefined || this.#installs.installed("kind", kind) !== given.extension) continue;
			this.#starting.delete(given);
			// `#give` only marks a give whose result has an effect.
			this.#run(kind, given.part, given.result.effect!);
		}
		const composed = [...this.#given]
			.filter(([kind, { result }]) => (result.providers?.length ?? 0) > 0 && this.#installs.installed("kind", kind))
			.map(([kind, { result }]) => [kind, result.providers!] as const);
		if (!sameComposition(this.#providers, composed)) this.#compose(composed);
	}

	/**
	 * Runs `kind`'s effect `run` of `part`; once it ran, the kind's live give from `part` gets every task. Only the
	 * effect `#running` holds for its kind acts on its outcome: one ended (its kind gone, its part replaced, the harness
	 * closed) installs nothing, also when it returns after its abort.
	 */
	#run(kind: string, part: KindPart, run: NonNullable<HarnessPart["effect"]>): void {
		this.#end(kind);
		this.#generation++;
		const { context, cancel } = withCancel(this.#context);
		const effect: Effect = { part, ran: false, cancel, done: new Completion() };
		this.#running.set(kind, effect);
		// Called inside the async function, so a synchronous throw is a rejection like any other.
		(async () => run(this.#effects, context))()
			.then(
				() => {
					if (this.#running.get(kind) !== effect) return;
					effect.ran = true;
					// The kind is live with this part: its gone kind or a new part function ended the effect.
					const live = this.#given.get(kind);
					if (live?.full === undefined) return;
					live.extension = live.full;
					live.full = undefined;
					this.#installs.change("kind", new Map([[kind, live.extension]]));
					this.#installed();
				},
				(error: unknown) => {
					if (this.#running.get(kind) !== effect) return;
					// Its new tasks stay out until the part's next call runs the effect again.
					this.#running.delete(kind);
					this.#report(kind, "effect", error);
				},
			)
			.finally(() => effect.done.complete());
	}

	/**
	 * Ends `kind`'s effect, if one runs: it leaves `#running` first, so its late outcome changes nothing, and its
	 * waiters stop waiting for it (readiness waits for the effects that still count).
	 */
	#end(kind: string): void {
		const effect = this.#running.get(kind);
		this.#running.delete(kind);
		effect?.cancel();
		effect?.done.complete();
	}

	/** Gives `kind` again (its part asked: `again`), if `given` is still what it gives. */
	#refresh(kind: string, given: Given): void {
		if (this.#closed) return;
		this.#stale.set(kind, given);
		this.#settle();
	}

	/**
	 * `given`'s readiness for `settings`: its part's `ready` called the first time it is waited for with them, in a child
	 * of the harness's context that ends with the give (or with the next settings it is asked for: the earlier
	 * readiness ends, its waiters go round again); a failure is reported and counts as ready (also a synchronous
	 * throw).
	 */
	#readiness(kind: string, given: Given, settings: unknown): Completion {
		const before = given.readiness;
		if (before !== undefined && before.settings === settings) return before.done;
		if (before !== undefined) {
			before.cancel();
			before.done.complete();
			this.#generation++;
		}
		const { context, cancel } = withCancel(this.#context);
		const done = new Completion();
		given.readiness = { done, cancel, settings };
		// Called inside the async function, so a synchronous throw is a rejection like any other; only gives with a
		// `ready` are waited for.
		(async () => given.result.ready!(context))().then(
			() => done.complete(),
			(error: unknown) => {
				if (context.abortSignal?.aborted !== true) this.#report(kind, "ready", error);
				done.complete();
			},
		);
		return done;
	}

	/**
	 * `given` is no longer what `kind` gives: what it follows stops (a throwing stop reported), and its readiness ends,
	 * so no caller waits for a give that no longer counts.
	 */
	#leave(kind: string, given: Given): void {
		try {
			given.stop?.();
		} catch (error) {
			this.#report(kind, "stop", error);
		}
		given.readiness?.cancel();
		given.readiness?.done.complete();
	}

	/** A new `Models` with `composed`'s providers in order; a provider id given twice: the first wins, reported. */
	#compose(composed: readonly (readonly [string, readonly Provider[]])[]): void {
		const models = createModels();
		const taken = new Map<string, string>();
		for (const [kind, providers] of composed) {
			for (const provider of providers) {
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
		this.#providers = composed;
		this.#models = models;
		this.#composed();
	}

	/** Reports `error` about `key` once per `why`. */
	#report(key: string, why: string, error: unknown): void {
		const reported = `${key}:${why}`;
		if (this.#reported.has(reported)) return;
		this.#reported.add(reported);
		reportError(`p4 harness: session ${this.#session.session}: ${key}`, error, BACKGROUND_CONTEXT);
	}
}

/**
 * What each part is to be given, by the name its extension is installed under: each kind's part its kind's held things;
 * each plugin's interface-wide part (`<interface>@<plugin>`) the held things implementing its interface, of every kind,
 * the farthest first, then by thing id (the holding's order within a kind), the array it was given last while the same
 * things are (so an unchanged set gives nothing again). Each thing is held at its kind's current binding, the one the
 * holding holds; a part built against an older copy of the interface gets the binding selected for it with
 * ERNDL-1250's holding.
 */
function wantedOf({ holding, parts, interfaces }: Inputs, before: ReadonlyMap<string, Given>): Map<string, Wanted> {
	const wanted = new Map<string, Wanted>();
	for (const [kind, { value }] of parts)
		if (value.part !== undefined) wanted.set(kind, { part: value.part, things: holding.things.get(kind) ?? NOTHING });
	for (const [name, entries] of interfaces) {
		const things = implementing(holding, name);
		for (const { value, plugin } of entries) {
			const key = `${name}@${plugin}`;
			const old = before.get(key)?.things;
			// An interface part is given its things as interface references: the same objects (one binding per thing here).
			const part = value.part as unknown as KindPart;
			wanted.set(key, { part, things: old !== undefined && sameList(old, things) ? old : things });
		}
	}
	return wanted;
}

/** The held things implementing interface `name`, of every kind: the farthest first, then by thing id. */
function implementing(holding: Holding, name: string): readonly HeldThing[] {
	const found: HeldThing[] = [];
	for (const things of holding.things.values())
		for (const held of things) if (held.implements === name) found.push(held);
	if (found.length === 0) return NOTHING;
	return found.sort((a, b) => b.depth - a.depth || (a.thing < b.thing ? -1 : a.thing > b.thing ? 1 : 0));
}

/**
 * `kind`'s extension from its part's `result`, with `tasks`: named after the kind, also when it gives nothing; its
 * tools as the harness installs them (`installedTool`: behind code mode unless `direct`).
 */
export function extensionOf(kind: string, result: HarnessPart, tasks: HarnessPart["tasks"]): Extension {
	const sections = sectionsOf(result.prompt);
	return {
		name: kind,
		...(result.namespace === undefined ? {} : { namespace: result.namespace }),
		...(result.tools === undefined ? {} : { tools: result.tools.map(installedTool) }),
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
		samePrompt(a.prompt, b.prompt)
	);
}

/** A part's prompt sections as a list (it may give one section or several). */
function sectionsOf(prompt: HarnessPart["prompt"]): readonly PromptSection[] | undefined {
	return prompt === undefined || isList(prompt) ? prompt : [prompt];
}

/**
 * Whether two prompts give the same sections in the same order, without making a list of a single one: a section and
 * a list of that one section are the same, as are no prompt and an empty list.
 */
function samePrompt(a: HarnessPart["prompt"], b: HarnessPart["prompt"]): boolean {
	const count = sectionCount(a);
	if (count !== sectionCount(b)) return false;
	// A count above 0 only for a prompt given.
	for (let i = 0; i < count; i++) if (sectionAt(a!, i) !== sectionAt(b!, i)) return false;
	return true;
}

/** How many sections a prompt gives. */
function sectionCount(prompt: HarnessPart["prompt"]): number {
	return prompt === undefined ? 0 : isList(prompt) ? prompt.length : 1;
}

/** A prompt's section `i` (a single section is its section 0). */
function sectionAt(prompt: NonNullable<HarnessPart["prompt"]>, i: number): PromptSection | undefined {
	return isList(prompt) ? prompt[i] : prompt;
}

/** Whether a prompt is a list of sections (`Array.isArray` narrows a readonly array to `any[]`). */
function isList(prompt: NonNullable<HarnessPart["prompt"]>): prompt is readonly PromptSection[] {
	return Array.isArray(prompt);
}

/** Whether two lists hold the same objects in the same order (absent and empty are the same). */
function sameList<T>(a: readonly T[] | undefined, b: readonly T[] | undefined): boolean {
	const x = a ?? NOTHING;
	const y = b ?? NOTHING;
	return x.length === y.length && x.every((item, i) => item === y[i]);
}

/** Whether two compositions name the same kinds with the same providers arrays, in order. */
function sameComposition(
	a: readonly (readonly [string, readonly Provider[]])[],
	b: readonly (readonly [string, readonly Provider[]])[],
): boolean {
	return a.length === b.length && a.every(([kind, providers], i) => b[i]?.[0] === kind && b[i]?.[1] === providers);
}
