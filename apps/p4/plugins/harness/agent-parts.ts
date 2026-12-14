// What a session's agent gets from what it holds and the kinds' tools (target §6; decisions 135, 142): one Durable
// registry, one `Models` and the execution environments, kept in step with the holding (`HeldThings`: the held things
// and the session's objects), the shaping kinds' parts on this worker (`ThingHarnessParts`), the interface-wide parts
// (`InterfaceHarnessParts`), the acting kinds' tools (`KindTools`) and the always-installed extensions
// (`HarnessPlugins`). At open the harness's own extensions and the always-installed ones are installed (code mode, the
// `HarnessPlugins` ones, image fitting); each kind's part is called with every held thing of its kind (also none) and
// the session's objects, each plugin's interface-wide part with the things the holding lists at its slot
// (`<interface>@<plugin>`: those implementing its interface, whatever their kind, at the binding selected for the
// part; also none); a kind with tools gets them built once per declaration and objects, renamed under its agent form
// (`agentTool`). Each slot's extension is installed under its kind's name or its slot (`installs.ts`: one owner per
// name and per tool name, departures before arrivals, never reordered but image fitting kept last): its part's tools
// first, then the kind's, behind code mode unless direct (`installed-tool.ts`), each name checked (`tool-names.ts`);
// its part's hooks only while one of its things is held, its tools' hooks always; its namespace named after the kind's
// (or interface's) agent form with the declaration's (or the part's; an interface's owner plugin's) description. A part
// is another plugin's code: every call into it is guarded per kind. An effect runs once per kind, part function and
// objects, after the extension that holds the part's new tasks back is installed; once it ran, those tasks are
// installed. Providers of the installed kinds compose into a new `Models` when they change. A tool waiting for its
// thing to be given (`SessionObjects.given`) is answered from the installed gives (`given-waits.ts`).
import {
	agentKind,
	agentTool,
	type Context,
	type Provider,
	type SessionId,
	type TableItem,
	withCancel,
} from "@earendil-works/p4/v1";
import {
	createModels,
	type ExecutionEnv,
	type Extension,
	type Models,
	type PromptSection,
	type Registry,
} from "@earendil-works/p4/v1/worker";
import type { Holding } from "./contract.worker.ts";
import { GivenWaits } from "./given-waits.ts";
import type {
	HarnessEffects,
	HarnessLocation,
	HarnessPart,
	HarnessTool,
	HeldThing,
	SessionObjects,
} from "./harness-part.ts";
import { installedTool } from "./installed-tool.ts";
import { Installs, type Own, type Source } from "./installs.ts";
import { pairState } from "./pair.ts";
import { NO_REFUSALS, Reports } from "./reports.ts";
import { type InterfaceHarness, interfaceSlot, type KindPart, type ThingHarness } from "./thing-harness.ts";
import type { KindToolsEntry } from "./thing-tools.ts";
import { type ToolNaming, toolNameRefusal, verbRefusal } from "./tool-names.ts";
import { Completion } from "./waits.ts";

/** The kinds' parts by kind name (the composed `ThingHarnessParts`). */
export type Parts = ReadonlyMap<string, TableItem<ThingHarness>>;

/** The interface-wide parts by interface name, each plugin's (the composed `InterfaceHarnessParts`). */
export type InterfaceParts = ReadonlyMap<string, readonly TableItem<InterfaceHarness>[]>;

/** The acting kinds' tools by kind name (the composed `KindTools`). */
export type KindToolsTable = ReadonlyMap<string, TableItem<KindToolsEntry>>;

/**
 * Each installed interface's owner by interface name: Chord's name of the plugin that registered it
 * (`ThingKindsView.interfaces`), whose part's description names the interface's namespace.
 */
export type Owners = Readonly<Record<string, { readonly plugin: string }>>;

/** The always-installed extensions by name (the composed `HarnessPlugins`). */
export type Plugins = ReadonlyMap<string, TableItem<Extension>>;

/** What the parts are given besides the holding: the registries' tables and the interfaces' owners. */
export type Tables = {
	readonly parts: Parts;
	readonly interfaces: InterfaceParts;
	readonly tools: KindToolsTable;
	readonly owners: Owners;
};

/** What the agent's parts are made with. */
export type AgentPartsOptions = {
	/** The registry Durable opened with. */
	readonly registry: Registry;
	/** The session's id, for reports. */
	readonly session: SessionId;
	/** The harness's own extensions, installed at once. */
	readonly own: Own;
	/** The always-installed extensions at the start. */
	readonly plugins: Plugins;
	/** What effects run with. */
	readonly effects: HarnessEffects;
	/** Told each new `Models`. */
	readonly composed: () => void;
	/** How long `SessionObjects.given` waits at most (the harness's ready bound). */
	readonly readyMs: number;
};

/**
 * What one slot gives now, and what it was given from: its held things, its part and the objects (its identity), and
 * the kind's tools' declaration its extension was last built with.
 */
type Given = {
	readonly things: readonly HeldThing[];
	readonly part: KindPart | undefined;
	readonly objects: SessionObjects;
	entry: KindToolsEntry | undefined;
	/** The part's tools, their names checked once for the give (those failing left out). */
	partTools: readonly HarnessTool[];
	/** What the part answered; nothing (`{}`) when there is none, or it or its `again` threw. Set once given. */
	result: HarnessPart;
	/** Whether its part or `again` threw. */
	failed: boolean;
	/** The tasks the extension holds now: its part's, less the new ones while its effect has not run. */
	tasks: HarnessPart["tasks"];
	/** What the slot wants installed; `undefined`: nothing (its part or its `again` threw). */
	extension: Extension | undefined;
	/** The extension with every task, while `extension` holds the new ones back for the part's effect. */
	full: Extension | undefined;
	/** What `extension` was built from: its namespace, tools (before the harness's install rules) and hooks. */
	built: Built | undefined;
	/** Stops following what the part asked to follow (`again`). */
	stop: (() => void) | undefined;
	/** Its `ready`, called once for the give when first waited for; ends with the give. */
	readiness: Readiness | undefined;
};

/** What a slot's extension is built from. */
type Built = {
	readonly namespace: Extension["namespace"];
	readonly namespaces: Extension["namespaces"];
	readonly tools: readonly HarnessTool[];
	readonly hooks: Extension["hooks"];
	readonly tasks: HarnessPart["tasks"];
	readonly result: HarnessPart;
	/** Whether a tool of it is behind code mode (its namespace groups them): found once, when the tools are built. */
	readonly codeMode: boolean;
};

/**
 * One give's `ready` under way or done, in a context of its own that ends with the give, and the session's settings it
 * was asked with (a part's readiness is for what the session chose: other settings ask it again).
 */
type Readiness = { readonly done: Completion; readonly cancel: () => void; readonly settings: unknown };

/** One slot's effect, run once per part function and objects: running (its new tasks held back) or ran. */
type Effect = {
	readonly part: KindPart;
	readonly objects: SessionObjects;
	ran: boolean;
	/** Comes once it ran, failed or ended: what readiness waits for (each waiter detachable). */
	readonly done: Completion;
	/** Ends it: its slot is gone, its part or objects replaced, the holding withdrawn, or the harness closed. */
	readonly cancel: () => void;
};

/** What the parts were last given: the holding and the tables. */
type Inputs = { readonly holding: Holding; readonly tables: Tables };

/**
 * What one slot is to be given: its part (if any), the held things it is called with, its kind's tools (a kind's slot),
 * and the declared name its namespace and its part's code-mode tools are named after (the kind's or the interface's).
 */
type Wanted = {
	readonly part: KindPart | undefined;
	readonly things: readonly HeldThing[];
	readonly entry: KindToolsEntry | undefined;
	readonly name: string;
	/** A kind's slot, or an interface's, with its owner plugin's slot (whose part's description names the namespace). */
	readonly slot: { readonly kind: "kind" } | { readonly kind: "interface"; readonly owner: string | undefined };
};

/** A kind's slot. */
const KIND_SLOT: Wanted["slot"] = { kind: "kind" };

/**
 * A kind's tools as built for one objects value: renamed under its agent form, those failing a check left out; with
 * what the build refused (each left-out name with why) and, for a declaration whose `tools` threw, the error. Kept
 * with the build so a declaration that is active again reports as of then (`Reports`).
 */
type BuiltTools = {
	readonly objects: SessionObjects;
	readonly tools: readonly HarnessTool[];
	readonly refused: ReadonlyMap<string, unknown>;
	readonly failure: { readonly error: unknown } | undefined;
};

/** A contributed extension as installed (`#installedPlugin`), and the tool names it left out, each with why. */
type InstalledPlugin = { readonly extension: Extension; readonly refused: ReadonlyMap<string, unknown> };

/** No held thing (the same array for every kind not held, so it never counts as a change). */
const NOTHING: readonly HeldThing[] = Object.freeze([]);

/** What a slot gives whose part or `again` threw, or that has no part. */
const NO_RESULT: HarnessPart = Object.freeze({});

/** No tools. */
const NO_TOOLS: readonly HarnessTool[] = Object.freeze([]);

/** The agent's registry, models and environments over what it holds and the kinds' tools. */
export class AgentParts {
	readonly #installs: Installs;
	readonly #effects: HarnessEffects;
	/** The harness's context: effects run in a child of it, and it is aborted when the harness closes. */
	readonly #context: Context;
	#models: Models = createModels();
	/** Told each new `Models` (the settings follower writes a model only once the models have it). */
	readonly #composed: () => void;
	/** What each slot gives, by slot, in the order of first install; a new map per apply that changed it. */
	#given: ReadonlyMap<string, Given> = new Map();
	/** The names of the `HarnessPlugins` extensions given last. */
	#plugins: Plugins = new Map();
	/**
	 * Each contributed `HarnessPlugins` extension as installed (its tools through `installedTool`, those failing a name
	 * check left out), by the contributed object: an unchanged contribution keeps its installed object, which `Installs`
	 * compares by identity.
	 */
	readonly #installedPlugins = new WeakMap<Extension, InstalledPlugin>();
	/** Each kind's tools as built for the objects last given (again for new objects or a new declaration). */
	readonly #kindTools = new WeakMap<KindToolsEntry, BuiltTools>();
	/** The session's objects for the holding's pair: one object per pair of references. */
	#objects: SessionObjects | undefined;
	/** What the parts are to be given (`undefined`: no holding), and what they were given last. */
	#inputs: Inputs | undefined;
	#applied: Inputs | undefined;
	/** The slots whose part asked to be given again (`again`), with the give that asked. */
	#stale = new Map<string, Given>();
	/** Whether an apply runs (a refresh asked during it is taken by its next round). */
	#applying = false;
	#closed = false;
	/** Counts what readiness must wait for anew: each new set of gives, each effect started. */
	#generation = 0;
	/** Each slot's effect, by slot. */
	readonly #running = new Map<string, Effect>();
	/** Gives whose effect starts once their extension is installed. */
	readonly #starting = new Set<Given>();
	/** The providers the current `Models` was composed from: each installed slot that gives some, in order. */
	#providers: readonly (readonly [string, readonly Provider[]])[] = [];
	/** The tools waiting for a thing to be given (`SessionObjects.given`). */
	readonly #waits: GivenWaits;
	/** What was reported per slot and has not worked since (`reports.ts`). */
	readonly #reports: Reports;

	/**
	 * The agent's parts for the session, kept in `options.registry` (the one Durable opened with), with its own and its
	 * always-installed extensions installed at once; effects run in a child of `context`.
	 */
	constructor(options: AgentPartsOptions, context: Context) {
		const { registry, own, plugins } = options;
		this.#reports = new Reports(options.session);
		this.#effects = options.effects;
		this.#composed = options.composed;
		this.#waits = new GivenWaits(options.readyMs);
		this.#context = context;
		this.#installs = new Installs(registry, own, {
			failed: (source, name, why, error) => this.#reports.failed(slotKey(source, name), why, error),
			worked: (source, name, why) => this.#reports.worked(slotKey(source, name), why),
		});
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
	 * The environment at `location`: the first installed slot's that gives one there (a slot left out, refused or
	 * losing its name, gives none, as it gives no providers); `undefined`: none does. The gives are those of the call's
	 * start: one replaced or withdrawn meanwhile is skipped before it is asked, and its answer, a failure included,
	 * counts for nothing (the next slot is asked).
	 */
	async env(location: HarnessLocation, context: Context): Promise<ExecutionEnv | undefined> {
		// The map of the call's start: an apply makes a new one, never changes it.
		for (const [kind, given] of this.#given) {
			const current = () => this.#given.get(kind) === given;
			if (given.result.env === undefined || !current() || this.#installs.installed("kind", kind) === undefined)
				continue;
			try {
				const env = await given.result.env(location, context);
				// A give replaced meanwhile answers for nothing: its success clears no failure of the current one.
				if (!current()) continue;
				this.#reports.worked(kind, "env");
				if (env !== undefined) return env;
			} catch (error) {
				if (context.abortSignal?.aborted === true) throw error;
				if (current()) this.#reports.failed(kind, "env", error);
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
		for (const name of this.#plugins.keys()) {
			if (plugins.has(name)) continue;
			changes.set(name, undefined);
			this.#reports.gone(slotKey("plugin", name));
		}
		for (const [name, { value }] of plugins) {
			const installed = this.#installedPlugin(value);
			changes.set(name, installed.extension);
			// A contribution new under its name (a reload, back after leaving): what it refuses is told as of now.
			if (this.#plugins.get(name)?.value !== value)
				this.#reports.refused(slotKey("plugin", name), "tools", installed.refused);
		}
		this.#plugins = plugins;
		this.#installs.change("plugin", changes);
		this.#installed();
	}

	/**
	 * `extension` as the harness installs it: its tools as a part's (`installedTool`), a tool whose name is no identifier
	 * a script calls as it is left out (kept with it, for `plugins` to report); one object per contribution.
	 */
	#installedPlugin(extension: Extension): InstalledPlugin {
		let installed = this.#installedPlugins.get(extension);
		if (installed === undefined) {
			const refused = new Map<string, unknown>();
			installed = {
				extension:
					extension.tools === undefined
						? extension
						: { ...extension, tools: this.#named(extension.tools, { kind: "free" }, refused).map(installedTool) },
				refused,
			};
			this.#installedPlugins.set(extension, installed);
		}
		return installed;
	}

	/**
	 * Applies `holding` with `tables`: calls each part whose held things, function or objects changed (or that asked
	 * again), builds the kinds' tools for new objects, installs what changed, and composes the providers again when they
	 * changed. Synchronous, so a submit that applies first never runs against an older registry. The caller gives only a
	 * holding whose objects are live.
	 */
	apply(holding: Holding, tables: Tables): void {
		if (holding !== this.#inputs?.holding || tables !== this.#inputs.tables) this.#inputs = { holding, tables };
		this.#settle();
	}

	/**
	 * The holding is withdrawn (no plugin gives one, or its objects are not live): every slot's extension leaves, its
	 * effect and watch end, and every tool waiting for a give is answered `"not-given"`.
	 */
	withdraw(): void {
		this.#inputs = undefined;
		this.#settle();
	}

	/**
	 * The session's objects of the holding applied now (its pair live, or only loading within its bound); `undefined`
	 * while none is (before the first, once withdrawn): what work done as the agents outside a part runs with.
	 */
	get objects(): SessionObjects | undefined {
		return this.#applied === undefined ? undefined : this.#objects;
	}

	/**
	 * Resolves once every slot's contribution is complete (`ready`: a model provider's models) and every effect under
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
	 * Ends what the parts follow (`again`), their effects and the waits for gives: the harness these parts were given to
	 * closed. An effect leaves `#running` before it is cancelled (`#end`), so one that returns after its abort installs
	 * nothing.
	 */
	close(): void {
		this.#closed = true;
		for (const [kind, given] of this.#given) this.#leave(kind, given);
		for (const kind of [...this.#running.keys()]) this.#end(kind);
		this.#waits.end();
	}

	/**
	 * Applies until the parts were given what they are to be given and no slot asks again. A holding whose pair is gone
	 * (denied, failed or ended: the harness hears of it a moment later) is withdrawn first. A pair only loading (the
	 * harness keeps it within its bound, `pair.ts`) keeps what is installed and gives nothing anew: a part's refresh, a
	 * new give and an effect's start wait, and are applied once, when the harness applies the pair live again (or are
	 * dropped with a withdrawal). So no part is called, and no effect started, with a pair that isn't live.
	 */
	#settle(): void {
		if (this.#applying || this.#closed) return;
		const state = this.#inputs === undefined ? undefined : pairState(this.#inputs.holding);
		if (state === "loading") return;
		if (state === "gone") this.#inputs = undefined;
		this.#applying = true;
		try {
			while (this.#inputs !== this.#applied || this.#stale.size > 0) this.#applyOnce();
		} finally {
			this.#applying = false;
		}
		// An effect whose extension got in while the pair was loading starts now.
		if (this.#starting.size > 0) this.#installed();
		// No holding: nothing will be given until one is applied again.
		if (this.#inputs === undefined) this.#waits.end();
	}

	/**
	 * One round of `#settle`: gives the slots that changed, builds every slot's extension (an unchanged one keeps its
	 * object), installs what changed, ends what is gone.
	 */
	#applyOnce(): void {
		const inputs = this.#inputs;
		const stale = this.#stale;
		this.#applied = inputs;
		this.#stale = new Map();
		const before = this.#given;
		const next = new Map<string, Given>();
		const wanted = inputs === undefined ? new Map<string, Wanted>() : wantedOf(inputs);
		const objects = inputs === undefined ? undefined : this.#objectsOf(inputs.holding);
		for (const kind of [...before.keys(), ...wanted.keys()]) {
			const want = wanted.get(kind);
			if (want === undefined || next.has(kind)) continue;
			const old = before.get(kind);
			const same =
				old !== undefined &&
				old.things === want.things &&
				old.part === want.part &&
				old.objects === objects &&
				stale.get(kind) !== old;
			// `objects` is set whenever something is wanted (a holding is applied).
			next.set(kind, same ? old : this.#give(kind, want, objects!, old));
		}
		// Built once every slot was given: an interface's namespace takes its owner's part's description, so a kept give
		// may get a new extension.
		const rebuilt = new Set<string>();
		for (const [kind, given] of next) {
			const fresh = before.get(kind) !== given;
			if (this.#extend(kind, given, wanted.get(kind)!, next, fresh)) rebuilt.add(kind);
		}
		const changes = new Map<string, Extension | undefined>();
		for (const [kind, given] of before) {
			if (next.get(kind) === given) continue;
			this.#leave(kind, given);
			this.#starting.delete(given);
			if (next.has(kind)) continue;
			changes.set(kind, undefined);
			this.#end(kind);
			this.#reports.gone(kind);
		}
		for (const [kind, given] of next) {
			if (before.get(kind) === given && !rebuilt.has(kind)) continue;
			changes.set(kind, given.extension);
			// An effect of the slot's earlier part function or objects (a reload, a new pair) ends; the new one runs once
			// installed.
			const effect = this.#running.get(kind);
			if (effect?.part !== given.part || effect?.objects !== given.objects) this.#end(kind);
		}
		// Every new give, every rebuilt extension and every departure is in `changes`: the gives changed exactly then.
		if (changes.size > 0) this.#generation++;
		this.#given = next;
		this.#installs.change("kind", changes);
		this.#installed();
	}

	/** The session's objects for `holding`'s pair: the same object while the pair is the same. */
	#objectsOf({ here, agent }: Holding): SessionObjects {
		const objects = this.#objects;
		if (objects?.here === here && objects.agent === agent) return objects;
		const made: SessionObjects = {
			here,
			agent,
			// Closed or withdrawn, nothing is given (a caller that kept these objects gets no stale answer).
			given: (Kind, thing, context) =>
				this.#closed || this.#inputs === undefined
					? Promise.resolve("not-given")
					: this.#waits.wait(Kind.name, thing, this.#installedGive, context),
		};
		this.#objects = made;
		return made;
	}

	/**
	 * The things of `kind`'s give whose part gave (it has one and it didn't throw) and whose extension is installed now
	 * (`undefined`: none is): an acting kind's tools installed alone certify no shaping give.
	 */
	readonly #installedGive = (kind: string): readonly HeldThing[] | undefined => {
		const given = this.#given.get(kind);
		if (given === undefined || given.part === undefined || given.failed || given.extension === undefined)
			return undefined;
		return this.#installs.installed("kind", kind) === given.extension ? given.things : undefined;
	};

	/**
	 * What `kind`'s held things give through its part with `objects` (no part: nothing), starting from `old`'s extension
	 * (kept when nothing it is built from changed). A new task waits for the part's effect, which starts once the
	 * extension is installed. A part or `again` that throws gives that slot nothing of its part, reported.
	 */
	#give(kind: string, { part, things, name }: Wanted, objects: SessionObjects, old: Given | undefined): Given {
		const given: Given = {
			things,
			part,
			objects,
			entry: old?.entry,
			partTools: NO_TOOLS,
			result: NO_RESULT,
			failed: false,
			tasks: undefined,
			extension: old?.extension,
			full: undefined,
			built: old?.built,
			stop: undefined,
			readiness: undefined,
		};
		// No part, or one that throws, gives no tools of its own: none refused either.
		if (part === undefined) {
			this.#reports.refused(kind, "tools", NO_REFUSALS);
			return given;
		}
		try {
			const result = part(things, objects);
			// Attached before the give is current: a refresh it asks for at once is taken by the apply's next round.
			given.stop = result.again?.(() => this.#refresh(kind, given));
			given.result = result;
			this.#reports.worked(kind, "part");
		} catch (error) {
			// A kind's part is another plugin's code: its failure gives that slot nothing of it, the others keep theirs.
			this.#reports.failed(kind, "part", error);
			this.#reports.refused(kind, "tools", NO_REFUSALS);
			given.failed = true;
			return given;
		}
		const { result } = given;
		const refused = new Map<string, unknown>();
		given.partTools = this.#named(result.tools ?? NO_TOOLS, { kind: "under", name }, refused);
		this.#reports.refused(kind, "tools", refused);
		const effect = this.#running.get(kind);
		const fresh = effect?.part !== part || effect.objects !== objects;
		const waits = result.effect !== undefined && (fresh || !effect.ran);
		const installed = new Set(this.#installs.installed("kind", kind)?.tasks?.map((task) => task.definition.name));
		given.tasks = waits ? result.tasks?.filter((task) => installed.has(task.definition.name)) : result.tasks;
		if (waits && fresh) this.#starting.add(given);
		return given;
	}

	/**
	 * Builds `given`'s extension (and its `full` one while an effect holds tasks back), keeping the object it has when
	 * nothing it is built from changed: its namespace, its part's tools then its kind's, its hooks (the part's only while
	 * a thing of the kind is held: target §12; the kind's tools' always), its tasks and sections. A kept give (`fresh`
	 * false) is built again only when its kind's tools' declaration changed, and an interface slot's namespace looked at
	 * again (its owner's part or the owners may have changed); nothing else of it changes. A slot whose part threw and
	 * that has no tools of its kind keeps nothing. Whether its extension changed.
	 */
	#extend(kind: string, given: Given, wanted: Wanted, next: ReadonlyMap<string, Given>, fresh: boolean): boolean {
		const before = given.extension;
		const { entry } = wanted;
		const declared = given.entry !== entry;
		given.entry = entry;
		// The kind's tools' declaration gone: nothing of it refused or failing any more.
		if (declared && entry === undefined) {
			this.#reports.refused(kind, "kind tools", NO_REFUSALS);
			this.#reports.worked(kind, "kind tools");
		}
		if (!fresh && !declared && wanted.slot.kind === "kind") return false;
		if (given.failed && entry === undefined) {
			given.extension = undefined;
			given.built = undefined;
			given.full = undefined;
			return before !== undefined;
		}
		const namespace = namespaceOf(wanted, given, next);
		const built: Built =
			!fresh && !declared && given.built !== undefined
				? { ...given.built, namespace }
				: this.#built(kind, given, entry, namespace);
		// Reported once the namespace's source is known (a kind's slot, or an interface slot whose owner is).
		const settled = wanted.slot.kind === "kind" || wanted.slot.owner !== undefined;
		if (settled && namespace === undefined && built.codeMode)
			this.#reports.failed(
				kind,
				"namespace",
				new Error("tools behind code mode with no namespace (no description)"),
			);
		else if (settled) this.#reports.worked(kind, "namespace");
		const kept = given.extension !== undefined && given.built !== undefined && sameBuilt(given.built, built);
		if (!kept) {
			given.built = built;
			given.extension = extensionOf(kind, built, given.tasks);
		}
		// While the effect holds new tasks back, the extension with every task, installed once it ran.
		if (given.tasks === given.result.tasks) given.full = undefined;
		else if (!kept || given.full === undefined) given.full = extensionOf(kind, built, given.result.tasks);
		return given.extension !== before;
	}

	/**
	 * What `given`'s extension is built from: `namespace`, its part's checked tools then its kind's (`entry`'s, built once
	 * per declaration and objects), its hooks.
	 */
	#built(kind: string, given: Given, entry: KindToolsEntry | undefined, namespace: Extension["namespace"]): Built {
		const { result, things, partTools } = given;
		const kindTools = entry === undefined ? NO_TOOLS : this.#kindToolsOf(kind, entry, given.objects);
		const tools = kindTools.length === 0 ? partTools : [...partTools, ...kindTools];
		const partHooks = things.length > 0 ? result.hooks : undefined;
		const hooks = entry?.hooks === undefined ? partHooks : [...(partHooks ?? []), ...entry.hooks];
		// A tool in a namespace of its own (an MCP server's) needs none of its slot's.
		const codeMode = tools.some((tool) => tool.direct !== true && tool.namespace === undefined);
		return { namespace, namespaces: result.namespaces, tools, hooks, tasks: given.tasks, result, codeMode };
	}

	/**
	 * `entry`'s tools for `objects`, built once per declaration and objects (`#builtTools`), and reported as of now: the
	 * slot's extension is being built from them, so what they refuse, or the declaration's failure, is told again where
	 * it was let go of since (a reload, the holding withdrawn and applied again).
	 */
	#kindToolsOf(kind: string, entry: KindToolsEntry, objects: SessionObjects): readonly HarnessTool[] {
		let built = this.#kindTools.get(entry);
		if (built?.objects !== objects) {
			built = this.#builtTools(kind, entry, objects);
			this.#kindTools.set(entry, built);
		}
		if (built.failure === undefined) this.#reports.worked(kind, "kind tools");
		else this.#reports.failed(kind, "kind tools", built.failure.error);
		this.#reports.refused(kind, "kind tools", built.refused);
		return built.tools;
	}

	/**
	 * `entry`'s tools for `objects`: each verb checked and installed under `kind`'s agent form, the refused ones left out
	 * (each kept with why); a `tools` that throws gives the kind no tools of its own (its error kept).
	 */
	#builtTools(kind: string, entry: KindToolsEntry, objects: SessionObjects): BuiltTools {
		try {
			const refused = new Map<string, unknown>();
			const verbs = entry.tools(objects).filter((tool) => {
				const refusal = verbRefusal(kind, tool.name);
				if (refusal !== undefined) refused.set(tool.name, new Error(refusal));
				return refusal === undefined;
			});
			const tools = this.#named(
				verbs.map((tool) => ({ ...tool, name: agentTool(kind, tool.name) })),
				{ kind: "free" },
				refused,
			);
			return { objects, tools, refused, failure: undefined };
		} catch (error) {
			return { objects, tools: NO_TOOLS, refused: NO_REFUSALS, failure: { error } };
		}
	}

	/** `tools` less those whose names fail `naming` (`tool-names.ts`), each one's refusal put in `refused` by its name. */
	#named<T extends { readonly name: string; readonly direct?: true }>(
		tools: readonly T[],
		naming: ToolNaming,
		refused: Map<string, unknown>,
	): readonly T[] {
		let kept: T[] | undefined;
		tools.forEach((tool, i) => {
			const refusal = toolNameRefusal(tool, tool.direct === true ? { kind: "free" } : naming);
			if (refusal === undefined) {
				kept?.push(tool);
				return;
			}
			refused.set(tool.name, new Error(refusal));
			kept ??= tools.slice(0, i);
		});
		return kept ?? tools;
	}

	/**
	 * After the registry changed: starts the effects whose extension got in, answers the tools waiting for a give,
	 * composes the providers if they changed.
	 */
	#installed(): void {
		for (const given of this.#starting) {
			const kind = given.extension?.name;
			if (kind === undefined || this.#installs.installed("kind", kind) !== given.extension) continue;
			// No effect starts with a pair that isn't live: it waits for the pair (`#settle`) or goes with the give.
			if (pairState(given.objects) !== "live") continue;
			this.#starting.delete(given);
			// `#give` only marks a give whose part has an effect.
			this.#run(kind, given, given.result.effect!);
		}
		this.#waits.check(this.#installedGive);
		const composed = [...this.#given]
			.filter(([kind, { result }]) => (result.providers?.length ?? 0) > 0 && this.#installs.installed("kind", kind))
			.map(([kind, { result }]) => [kind, result.providers!] as const);
		if (!sameComposition(this.#providers, composed)) this.#compose(composed);
	}

	/**
	 * Runs `kind`'s effect `run` of `given`'s part and objects; once it ran, the slot's live give from them gets every
	 * task. Only the effect `#running` holds for its slot acts on its outcome: one ended (its slot gone, its part or
	 * objects replaced, the harness closed) installs nothing, also when it returns after its abort.
	 */
	#run(kind: string, given: Given, run: NonNullable<HarnessPart["effect"]>): void {
		this.#end(kind);
		this.#generation++;
		const { context, cancel } = withCancel(this.#context);
		// `#give` marks only a give with a part.
		const effect: Effect = { part: given.part!, objects: given.objects, ran: false, cancel, done: new Completion() };
		this.#running.set(kind, effect);
		// Called inside the async function, so a synchronous throw is a rejection like any other.
		(async () => run(this.#effects, context))()
			.then(
				() => {
					if (this.#running.get(kind) !== effect) return;
					effect.ran = true;
					this.#reports.worked(kind, "effect");
					// The slot is live with this part and objects: a gone slot or a new part or pair ended the effect.
					const live = this.#given.get(kind);
					if (live?.full === undefined) return;
					live.extension = live.full;
					live.tasks = live.result.tasks;
					live.built = live.built === undefined ? undefined : { ...live.built, tasks: live.tasks };
					live.full = undefined;
					this.#installs.change("kind", new Map([[kind, live.extension]]));
					this.#installed();
				},
				(error: unknown) => {
					if (this.#running.get(kind) !== effect) return;
					// Its new tasks stay out until the part's next call runs the effect again; what it held goes with it.
					this.#running.delete(kind);
					effect.cancel();
					this.#reports.failed(kind, "effect", error);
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
		// A readiness ended meanwhile (another give, other settings) answers for nothing, either way.
		(async () => given.result.ready!(context))().then(
			() => {
				if (context.abortSignal?.aborted !== true) this.#reports.worked(kind, "ready");
				done.complete();
			},
			(error: unknown) => {
				if (context.abortSignal?.aborted !== true) this.#reports.failed(kind, "ready", error);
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
		if (given.stop !== undefined) {
			try {
				given.stop();
				this.#reports.worked(kind, "stop");
			} catch (error) {
				this.#reports.failed(kind, "stop", error);
			}
		}
		given.readiness?.cancel();
		given.readiness?.done.complete();
	}

	/**
	 * A new `Models` with `composed`'s providers in order; a provider id given twice: the first wins, the later ones
	 * refused (`Reports.refused`, for every slot that gave providers before or gives some now).
	 */
	#compose(composed: readonly (readonly [string, readonly Provider[]])[]): void {
		const models = createModels();
		const taken = new Map<string, string>();
		const refused = new Map<string, Map<string, unknown>>();
		for (const [kind, providers] of composed) {
			for (const provider of providers) {
				const first = taken.get(provider.id);
				if (first !== undefined) {
					const ofKind = refused.get(kind) ?? new Map<string, unknown>();
					refused.set(kind, ofKind.set(provider.id, new Error(`provider ${provider.id} is ${first}'s already`)));
					continue;
				}
				taken.set(provider.id, kind);
				models.setProvider(provider);
			}
		}
		// Every slot that gave providers before or gives some now: one that no longer does refuses none.
		for (const kind of new Set([...this.#providers, ...composed].map(([kind]) => kind)))
			this.#reports.refused(kind, "providers", refused.get(kind) ?? NO_REFUSALS);
		this.#providers = composed;
		this.#models = models;
		this.#composed();
	}
}

/** A slot's key in the reports: a kind's name, else its source and name (`plugin <name>`, `own <name>`). */
function slotKey(source: Source, name: string): string {
	return source === "kind" ? name : `${source} ${name}`;
}

/**
 * What each slot is to be given, by the name its extension is installed under: each kind's part its kind's held things
 * (with its kind's tools when it has some); each plugin's interface-wide part the things the holding lists at its slot
 * (`interfaceSlot`, `<interface>@<plugin>`): the things implementing its interface, of every kind, nearest last, each
 * held at the binding the holding selected for that part's interface version; each kind with tools and no part its
 * tools alone. The holding keeps a slot's array while its things stay the same, so an unchanged list gives nothing
 * again.
 */
function wantedOf({ holding, tables }: Inputs): Map<string, Wanted> {
	const { parts, interfaces, tools, owners } = tables;
	const wanted = new Map<string, Wanted>();
	for (const [kind, { value }] of parts) {
		if (value.part === undefined) continue;
		const things = holding.things.get(kind) ?? NOTHING;
		wanted.set(kind, { part: value.part, things, entry: tools.get(kind)?.value, name: kind, slot: KIND_SLOT });
	}
	for (const [name, entries] of interfaces) {
		const owner = owners[name]?.plugin;
		for (const { value, plugin } of entries) {
			const slot = interfaceSlot(name, plugin);
			// The holding lists at an interface part's slot only things held at a binding of that interface's version.
			const part = value.part as unknown as KindPart;
			const things = holding.things.get(slot) ?? NOTHING;
			wanted.set(slot, {
				part,
				things,
				entry: undefined,
				name,
				slot: { kind: "interface", owner: owner === undefined ? undefined : interfaceSlot(name, owner) },
			});
		}
	}
	for (const [kind, { value }] of tools)
		if (!wanted.has(kind))
			wanted.set(kind, { part: undefined, things: NOTHING, entry: value, name: kind, slot: KIND_SLOT });
	return wanted;
}

/**
 * A slot's namespace, named after its kind's (or interface's) agent form: its description and instructions from its
 * kind's tools' declaration, else its own part's answer (a kind's slot), or its interface's owner plugin's part's (an
 * interface slot; none while the owner is unknown or gives none). No description, no namespace.
 */
function namespaceOf(
	{ slot, entry, name }: Wanted,
	given: Given,
	next: ReadonlyMap<string, Given>,
): Extension["namespace"] {
	const source: Pick<HarnessPart, "description" | "instructions"> | undefined =
		entry ??
		(slot.kind === "kind" ? given.result : slot.owner === undefined ? undefined : next.get(slot.owner)?.result);
	const description = source?.description;
	if (description === undefined) return undefined;
	const instructions = source?.instructions;
	return { name: agentKind(name), description, ...(instructions === undefined ? {} : { instructions }) };
}

/**
 * A slot's extension from what it is `built` from, with `tasks`: named after the slot, also when it gives nothing; its
 * tools as the harness installs them (`installedTool`: behind code mode unless `direct`).
 */
function extensionOf(kind: string, built: Built, tasks: HarnessPart["tasks"]): Extension {
	const sections = sectionsOf(built.result.prompt);
	return {
		name: kind,
		...(built.namespace === undefined ? {} : { namespace: built.namespace }),
		...(built.namespaces === undefined ? {} : { namespaces: built.namespaces }),
		...(built.tools.length === 0 ? {} : { tools: built.tools.map(installedTool) }),
		...(sections === undefined ? {} : { sections }),
		...(built.hooks === undefined ? {} : { hooks: built.hooks }),
		...(tasks === undefined ? {} : { tasks }),
	};
}

/** Whether two builds give the same extension: the same namespaces, tools, hooks, tasks and sections. */
function sameBuilt(a: Built, b: Built): boolean {
	const namespaces = a.namespaces ?? NO_NAMESPACES;
	const others = b.namespaces ?? NO_NAMESPACES;
	return (
		sameNamespace(a.namespace, b.namespace) &&
		namespaces.length === others.length &&
		namespaces.every((namespace, i) => sameNamespace(namespace, others[i])) &&
		sameList(a.tools, b.tools) &&
		sameList(a.hooks, b.hooks) &&
		sameList(a.tasks, b.tasks) &&
		samePrompt(a.result.prompt, b.result.prompt)
	);
}

/** No namespaces declared besides the tools'. */
const NO_NAMESPACES: NonNullable<Extension["namespaces"]> = [];

/** Whether `a` and `b` declare the same namespace, field by field (a part makes its namespaces anew at each call). */
function sameNamespace(a: Extension["namespace"], b: Extension["namespace"]): boolean {
	return (
		a?.name === b?.name &&
		a?.description === b?.description &&
		a?.instructions === b?.instructions &&
		a?.pending === b?.pending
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
	// One list (a kept give's): nothing to walk.
	if (a === b) return true;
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
