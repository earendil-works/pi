// The AGENTS.md files the agents' conversations work with, kept per location (as p2's watched prompt loads): one
// load per location (a machine and a folder) a conversation of the session works at now (the harness's `locations`: a
// running run's pinned place, else the wanted one), opened as the location appears (a move warms the new folder) and
// closed as it goes (the old folder's watchers stop), all closed at the worker's end. A load watches before it reads:
// the candidate files through the location's environment (the global folder and every folder from `/` down to the
// working one) and the server's global file (one watcher for all the loads, each report marking every load), so a
// change made during a read is never missed. It reads once at its
// opening, again at once after a watcher's report (in the background, every switch on: one read at a time, one more
// when a report came during it), so the keys change before the next request, and at a request whose switches differ
// from the last read's; between them a request reads nothing (one during a read joins it). Where an environment can't watch (or its watcher
// failed), the load reads at every request instead (no timers). A request reads through its own environment (the
// harness's for that request): one with none at its location (Work withdrawn, the machine gone) gets only the server's
// file, and the load lets the location's watchers and read go, watching and reading again at the next request with one.
// A request of a conversation whose location is not known (no harness yet) or nowhere reads through the request's
// environment, as before the loads. The loads know the files' keys (`keys`, one AGENTS.md section each): those of
// every load's files, merged in prompt order, and of the reads outside a load; a read with every switch on gives a
// load's (or the outside reads') keys anew, one with fewer adds what it found. A change of that set is told (`onKeys`),
// so the part is given again with a section more or less: a file created anywhere adds one, a file gone from every
// location (or its location left) drops one. A file on another machine is keyed with that machine's name, read at
// each read from what the agents hold (`attachHolding`: the machine they work on is held). Each file is kept with its path beside its tagged text, and every
// watcher report is told (`onChange`): the prompt context object (`prompt-context-object.ts`) reads again at once
// (`current`, through the location's environment as the harness gives it), so its list follows a file created, edited
// or removed without waiting for the next request. Work several callers share (a read, a watch's start) runs under
// the loads' own context, ended at their close (a load's own close only stops its watchers: a read under way still
// answers): each caller only waits on it with its own, so one leaving ends it for no other.

import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	type ConversationKey,
	conversationKey,
	type Location,
	MachineV1,
	type NativeWatchable,
	reportError,
	withCancel,
} from "@earendil-works/p4/v1";
import type { ConversationId, ExecutionEnv, Holding, InterfaceHeld, OpenHarness } from "@earendil-works/p4/v1/worker";
import type { AgentsFilesSwitches } from "./contract.ts";
import { type ContextFile, projectContextFiles, type WatchTarget, watchTargets } from "./project-context.ts";

/** A running watcher (Durable's `FileWatcher`). */
type Watcher = Extract<Awaited<ReturnType<ExecutionEnv["watch"]>>, { ok: true }>["value"];

/** The worker's loads (see the file's head); `server` reads the server's machine (this worker runs there). */
export class AgentsLoads {
	readonly #server: ExecutionEnv;
	readonly #loads = new Map<string, Load>();
	#harness: OpenHarness | undefined;
	/** What the agents hold: the machines' names, which key their files. */
	#held: NativeWatchable<Holding | undefined | null> | undefined;
	/** The files' keys of the reads outside a load (a conversation whose location is not known, or nowhere). */
	#outside: readonly string[] = [];
	/** The outside reads' warming read (with no load at the first `ready`), once. */
	#outsideWarm: Promise<void> | undefined;
	/** Every file's key the loads know, in prompt order (see the file's head). */
	#keys: readonly string[] = [];
	readonly #keysChanged = new Set<() => void>();
	readonly #changed = new Set<() => void>();
	/** Settles at the first sync: the conversations' locations known once. */
	readonly #synced = Promise.withResolvers<void>();
	/** The server's global file watched once for every load: whether it watches, and its watcher. */
	#serverWatch: Promise<boolean> | undefined;
	readonly #serverWatching: Watching = { watchers: [], failed: false };
	/** What the shared server watch runs under: no caller's, so a caller leaving never ends it for the others. */
	readonly #own = withCancel(BACKGROUND_CONTEXT);
	#closed = false;

	constructor(server: ExecutionEnv) {
		this.#server = server;
	}

	/** Takes `harness` (a reload's new one; `undefined`: none) for the conversations' locations and environments. */
	attach(harness: OpenHarness | undefined): void {
		this.#harness = harness;
	}

	/** Takes what the agents hold (`HeldThings`), for the names of the machines the loads read on. */
	attachHolding(held: NativeWatchable<Holding | undefined | null>): void {
		this.#held = held;
	}

	/** Opens a load for each location of `locations` without one, closes those no conversation works at any more. */
	sync(locations: Readonly<Record<ConversationKey, Location>>): void {
		const wanted = new Map<string, Location>();
		for (const location of Object.values(locations)) wanted.set(keyOf(location), location);
		for (const [key, load] of this.#loads) {
			if (wanted.has(key)) continue;
			this.#loads.delete(key);
			void load.close();
		}
		for (const [key, location] of wanted) if (!this.#loads.has(key)) this.#open(key, location);
		// A location left takes the files only it had.
		this.#learn();
		this.#synced.resolve();
	}

	/**
	 * Resolves once the conversations' locations were synced once and every load opened then read its files once (with
	 * no load, the server's file read once outside one): the part's readiness, so the first request has a section for
	 * each of its files; rejects when `context` ends.
	 */
	async ready(context: Context): Promise<void> {
		await awaitWithContext(this.#synced.promise, context);
		// A load warmed before the parts gave its environment (the worker's start) warms again now that they have.
		const warmed = [...this.#loads.values()].map((load) => load.warmedWithEnv());
		if (this.#loads.size === 0) warmed.push(this.#warmOutside());
		await awaitWithContext(Promise.all(warmed), context);
	}

	/** Every file's key the loads know, in prompt order: the AGENTS.md sections the part gives besides the heading. */
	get keys(): readonly string[] {
		return this.#keys;
	}

	/** Calls `changed` at each change of `keys`; answers the stop. */
	onKeys(changed: () => void): () => void {
		this.#keysChanged.add(changed);
		return () => this.#keysChanged.delete(changed);
	}

	/** Calls `changed` at each watcher report (a file the loads read may have changed); answers the stop. */
	onChange(changed: () => void): () => void {
		this.#changed.add(changed);
		return () => this.#changed.delete(changed);
	}

	/** How many `onChange` listeners there are now (what a test reads to see a follow end). */
	get listening(): number {
		return this.#changed.size;
	}

	/**
	 * The files (each tagged) for a request of `conversation` (its environment `env`) by `switches`: its location's
	 * load's, read again only when dirty; read now through `env` when its location is not known or nowhere.
	 */
	async files(
		conversation: ConversationId | undefined,
		env: ExecutionEnv | undefined,
		switches: AgentsFilesSwitches,
		context: Context,
	): Promise<readonly ContextFile[]> {
		const harness = this.#harness;
		const location =
			harness === undefined || conversation === undefined
				? undefined
				: await harness.location(conversationKey(conversation), context);
		return this.#filesAt(location, env, switches, context);
	}

	/**
	 * The files (each with its path and switch) a request of `conversation` would get now by `switches`: as `files`,
	 * through the environment `harness` gives at the conversation's location (none there: only the server's file, as a
	 * request gets); with the homes of the machines they were read on.
	 */
	async current(
		harness: OpenHarness,
		conversation: ConversationKey,
		switches: AgentsFilesSwitches,
		context: Context,
	): Promise<CurrentFiles> {
		const location = await harness.location(conversation, context);
		const env = location === undefined ? undefined : await harness.env(location, context);
		const [files, serverHome, sessionHome] = await Promise.all([
			this.#filesAt(location, env, switches, context),
			homeOf(this.#server, context),
			env === undefined ? undefined : homeOf(env, context),
		]);
		return { files, serverHome, sessionHome };
	}

	/** The files at `location` through `env`: its load's; read now when the location is not known. */
	async #filesAt(
		location: Location | undefined,
		env: ExecutionEnv | undefined,
		switches: AgentsFilesSwitches,
		context: Context,
	): Promise<readonly ContextFile[]> {
		// Closed (the worker's end), nothing is watched any more: a late caller reads once, opening no load.
		if (location === undefined || this.#closed) {
			const files = await projectContextFiles(switches, this.#server, env, context);
			this.#outside = knownAfter(this.#outside, files, switches);
			this.#learn();
			return files;
		}
		const key = keyOf(location);
		// A location the loads haven't heard of yet (`locations` comes after a run's pin): opened now, kept by the next sync.
		const load = this.#loads.get(key) ?? this.#open(key, location);
		return load.files(switches, env, context);
	}

	/** Reads the server's file outside a load once, every switch on, for the keys (see `ready`). */
	#warmOutside(): Promise<void> {
		this.#outsideWarm ??= projectContextFiles(ALL_ON, this.#server, undefined, this.#own.context).then(
			(files) => {
				this.#outside = knownAfter(this.#outside, files, ALL_ON);
				this.#learn();
			},
			(error: unknown) => {
				if (!this.#closed)
					reportError("p4 prompt: the server's AGENTS.md file could not be read", error, BACKGROUND_CONTEXT);
			},
		);
		return this.#outsideWarm;
	}

	/** Takes the keys the loads and the outside reads know now; tells a change of their set. */
	#learn(): void {
		const keys = merged([this.#outside, ...[...this.#loads.values()].map((load) => load.known)]);
		if (sameKeys(keys, this.#keys)) return;
		this.#keys = keys;
		// A copy: a part given again at once subscribes anew, which the walk must not reach.
		for (const changed of [...this.#keysChanged]) changed();
	}

	/** Lets go of the harness and closes every load (the worker's end, the object's): their watchers stop. */
	async close(): Promise<void> {
		this.#harness = undefined;
		this.#closed = true;
		this.#own.cancel(new Error("p4 prompt: the AGENTS.md loads closed"));
		const loads = [...this.#loads.values()];
		this.#loads.clear();
		const server = this.#serverWatching.watchers.splice(0).map((watcher) => watcher.stop(BACKGROUND_CONTEXT));
		await Promise.all([...loads.map((load) => load.close()), ...server]);
	}

	/** Opens the load of `location` under `key`: it watches, then reads (warming the folder). */
	#open(key: string, location: Location): Load {
		const load = new Load(
			this.#server,
			this.#own.context,
			(context) => this.#serverWatched(context),
			async (context) => this.#harness?.env(location, context),
			() => this.#machineName(location),
			() => this.#learn(),
			() => {
				// A copy: a listener may stop itself while told.
				for (const changed of [...this.#changed]) changed();
			},
		);
		this.#loads.set(key, load);
		load.warm();
		return load;
	}

	/**
	 * The name of `location`'s machine as people named it, read now from the holding (`undefined` before it is there):
	 * the agents hold the machines they work on. A holding lists a few slots of a few things, so the walk is short.
	 */
	#machineName({ machine }: Location): string | undefined {
		for (const things of this.#held?.value?.things.values() ?? []) {
			for (const held of things) {
				// A kind implementing `MachineV1` has the interface's members, its name among them, which `HeldThing`'s
				// reference of any kind can't show.
				if (held.thing === machine && held.implements === MachineV1.name)
					return (held as unknown as InterfaceHeld<typeof MachineV1>).ref.name.value;
			}
		}
		return undefined;
	}

	/**
	 * Whether the server's global file is watched (`false`: every request reads it): one watcher for every load, each
	 * report marking them all changed, started at the first load that asks.
	 */
	async #serverWatched(context: Context): Promise<boolean> {
		if (this.#serverWatch === undefined) {
			const own = this.#own.context;
			this.#serverWatch = watchTargets(this.#server, false, own).then((targets) =>
				startWatch(
					this.#server,
					targets,
					this.#serverWatching,
					() => {
						for (const load of this.#loads.values()) load.changed();
					},
					() => !this.#closed,
					own,
				),
			);
			// A caller that left no longer waits on it: its failure is never unhandled (the next caller meets it).
			this.#serverWatch.catch(() => {});
		}
		return (await awaitWithContext(this.#serverWatch, context)) && !this.#serverWatching.failed;
	}
}

/**
 * What a conversation's agent gets now (`AgentsLoads.current`): the files, the home of the server's machine and of the
 * session's (`undefined`: unknown, or no environment there), for showing paths with `~`.
 */
export type CurrentFiles = {
	readonly files: readonly ContextFile[];
	readonly serverHome: string | undefined;
	readonly sessionHome: string | undefined;
};

/** The home folder of `fs`'s machine (`~` resolved there); `undefined` when it doesn't resolve. */
async function homeOf(fs: ExecutionEnv, context: Context): Promise<string | undefined> {
	const home = await fs.absolutePath("~", context);
	return home.ok ? home.value : undefined;
}

/**
 * The keys known after a read of `files` by `switches` that knew `known` before: every switch on, the read's alone (a
 * file gone drops out); fewer, the read's added (it can't tell a file gone from one switched off).
 */
function knownAfter(
	known: readonly string[],
	files: readonly ContextFile[],
	switches: AgentsFilesSwitches,
): readonly string[] {
	const read = files.map((file) => file.key);
	return sameSwitches(switches, ALL_ON) ? read : merged([known, read]);
}

/**
 * The keys of `lists` once each, every list's in its order: a key new to the result goes right after the one before
 * it in its list (the first of a list at the start), so a file found in a middle folder lands between its folders'.
 */
function merged(lists: readonly (readonly string[])[]): readonly string[] {
	const keys: string[] = [];
	for (const list of lists) {
		let at = 0;
		for (const key of list) {
			const found = keys.indexOf(key);
			if (found === -1) keys.splice(at++, 0, key);
			else at = found + 1;
		}
	}
	return keys;
}

/** Whether two key lists hold the same keys, in any order. */
function sameKeys(a: readonly string[], b: readonly string[]): boolean {
	if (a.length !== b.length) return false;
	const inB = new Set(b);
	return a.every((key) => inB.has(key));
}

/** A location's key in the loads' map: its machine and folder. */
function keyOf({ machine, folder }: Location): string {
	return `${machine}\n${folder}`;
}

/** What a load read last: its files (each tagged) and the switches it read with. */
type Read = { readonly switches: AgentsFilesSwitches; readonly files: readonly ContextFile[] };

/** Watchers started for one purpose (the server's file, or a binding's location), and whether one stopped for good. */
type Watching = { readonly watchers: Watcher[]; failed: boolean };

/** The location's environment a load watches through: its watchers, and whether they started. */
type Binding = { readonly env: ExecutionEnv; readonly into: Watching; readonly watching: Promise<boolean> };

/** One location's load (see the file's head). */
class Load {
	readonly #server: ExecutionEnv;
	/** Whether the server's global file is watched (the loads' one watcher). */
	readonly #serverWatched: (context: Context) => Promise<boolean>;
	readonly #envOf: (context: Context) => Promise<ExecutionEnv | undefined>;
	/** The name of the location's machine now: its files' keys name it. */
	readonly #machine: () => string | undefined;
	/** The location's environment watched, while a request or the warming had one: gone when a request has none. */
	#binding: Binding | undefined;
	#dirty = true;
	#read: Read | undefined;
	/** The read under way, which a request joins. */
	#reading: Promise<Read> | undefined;
	/**
	 * What the shared work (a read, the location's watch) runs under: the loads' own, so a caller that leaves (a holder
	 * closing Settings, a request's Stop) never ends it for the others, and a read under way when the load closes (its
	 * location left) still answers its callers; each caller waits with its own context. Ended at the loads' close.
	 */
	readonly #own: Context;
	#closed = false;

	/** The keys of the files this load knows (`knownAfter` its reads). */
	#known: readonly string[] = [];
	/** Tells the loads this load's keys may have changed. */
	readonly #told: () => void;
	/** Tells the loads a watcher reported a change. */
	readonly #reported: () => void;

	/** Whether a background read after a report is under way, and whether another report came during it. */
	#refreshing = false;
	#refreshAgain = false;

	/** Settles once the warming read ended (also failed: the first request reads then). */
	warmed: Promise<void> = Promise.resolve();

	constructor(
		server: ExecutionEnv,
		own: Context,
		serverWatched: (context: Context) => Promise<boolean>,
		envOf: (context: Context) => Promise<ExecutionEnv | undefined>,
		machine: () => string | undefined,
		told: () => void,
		reported: () => void,
	) {
		this.#server = server;
		this.#own = own;
		this.#serverWatched = serverWatched;
		this.#envOf = envOf;
		this.#machine = machine;
		this.#told = told;
		this.#reported = reported;
	}

	/** The keys of the files this load knows: those of its last read with every switch on, and what later reads found. */
	get known(): readonly string[] {
		return this.#known;
	}

	/**
	 * Something it reads changed (a watcher's report): the loads are told, and the load reads again at once in the
	 * background, every switch on, so a file created or removed changes the keys before the next request (whose sections
	 * are fixed before it renders); a request before that read ends joins it.
	 */
	changed(): void {
		this.#dirty = true;
		this.#reported();
		this.#refresh();
	}

	/** Reads again in the background: one read at a time, and one more after it when a report came during it. */
	#refresh(): void {
		if (this.#closed) return;
		if (this.#refreshing) {
			this.#refreshAgain = true;
			return;
		}
		this.#refreshing = true;
		void this.#warm()
			.catch((error: unknown) => {
				if (!this.#closed)
					reportError("p4 prompt: an AGENTS.md load could not read again", error, BACKGROUND_CONTEXT);
			})
			.finally(() => {
				this.#refreshing = false;
				if (!this.#refreshAgain) return;
				this.#refreshAgain = false;
				this.#refresh();
			});
	}

	/** Settles once a warming read with the location's environment ended (warming again when the last had none). */
	warmedWithEnv(): Promise<void> {
		if (this.#binding === undefined && !this.#closed) this.warm();
		return this.warmed;
	}

	/**
	 * Watches, then reads with every switch on (the first request reads again only when its switches differ), through
	 * the location's environment as the harness gives it; with none, only the server's file is read (its keys known).
	 */
	warm(): void {
		this.warmed = this.#warm().catch((error: unknown) => {
			if (!this.#closed) reportError("p4 prompt: an AGENTS.md load could not warm", error, BACKGROUND_CONTEXT);
		});
	}

	async #warm(): Promise<void> {
		const env = await this.#envOf(BACKGROUND_CONTEXT);
		if (env === undefined)
			this.#learn(await projectContextFiles(ALL_ON, this.#server, undefined, BACKGROUND_CONTEXT), ALL_ON);
		else await this.#filesThrough(ALL_ON, env, BACKGROUND_CONTEXT);
	}

	/**
	 * The files by `switches` for a request whose environment at the location is `env`: what the last read gave, unless
	 * something changed since or a watch is missing (then read now through `env`). A request with no environment (Work
	 * withdrawn, the machine gone) gets only the server's file, and the load lets the location's watchers and read go;
	 * the next request with one watches and reads again.
	 */
	async files(
		switches: AgentsFilesSwitches,
		env: ExecutionEnv | undefined,
		context: Context,
	): Promise<readonly ContextFile[]> {
		if (env !== undefined) return this.#filesThrough(switches, env, context);
		await this.#unbind();
		return this.#learn(await projectContextFiles(switches, this.#server, undefined, context), switches);
	}

	/** Takes the keys of `files`, read by `switches`, and tells the loads; answers `files`. */
	#learn(files: readonly ContextFile[], switches: AgentsFilesSwitches): readonly ContextFile[] {
		this.#known = knownAfter(this.#known, files, switches);
		this.#told();
		return files;
	}

	/** Stops the location's watchers; no watch starts after it. */
	async close(): Promise<void> {
		this.#closed = true;
		const watchers = this.#binding?.into.watchers.splice(0) ?? [];
		await Promise.all(watchers.map((watcher) => watcher.stop(BACKGROUND_CONTEXT)));
	}

	/** `files` with an environment: watched first, read again only when needed. */
	async #filesThrough(
		switches: AgentsFilesSwitches,
		env: ExecutionEnv,
		context: Context,
	): Promise<readonly ContextFile[]> {
		const watching = await this.#watched(env, context);
		const last = this.#reading === undefined ? this.#read : await awaitWithContext(this.#reading, context);
		if (watching && !this.#dirty && last !== undefined && sameSwitches(last.switches, switches)) return last.files;
		return (await this.#readNow(switches, env, context)).files;
	}

	/**
	 * Watches before reading: the server's global file once, and the location's files through `env` (bound again when
	 * it sees other files than the bound one: another namespace); whether both watch (`false`: read now).
	 */
	async #watched(env: ExecutionEnv, context: Context): Promise<boolean> {
		const server = this.#serverWatched(context);
		if (this.#binding !== undefined && this.#binding.env.id !== env.id) await this.#unbind();
		if (this.#binding === undefined) {
			const into: Watching = { watchers: [], failed: false };
			const own = this.#own;
			const watching = watchTargets(env, true, own).then((targets) =>
				startWatch(
					env,
					targets,
					into,
					() => this.changed(),
					// One that starts once its binding was let go (or the load closed) stops at once.
					() => !this.#closed && this.#binding?.into === into,
					own,
				),
			);
			// A caller that left no longer waits on it: its failure is never unhandled (the next caller meets it).
			watching.catch(() => {});
			this.#binding = { env, into, watching };
			// What was read before had no environment: it lacks the location's files.
			this.#dirty = true;
		}
		const binding = this.#binding;
		const both = await awaitWithContext(Promise.all([server, binding.watching]), context);
		return !binding.into.failed && both.every(Boolean);
	}

	/** Lets the location's environment go: its watchers stop, what was read through it is dropped. */
	async #unbind(): Promise<void> {
		const binding = this.#binding;
		if (binding === undefined) return;
		this.#binding = undefined;
		this.#read = undefined;
		this.#reading = undefined;
		this.#dirty = true;
		await Promise.all(binding.into.watchers.splice(0).map((watcher) => watcher.stop(BACKGROUND_CONTEXT)));
	}

	/**
	 * One read round through `env`, under the load's own context (others join it), `context` only the caller's wait: the
	 * change flag cleared before it, so a change during it reads again next time.
	 */
	#readNow(switches: AgentsFilesSwitches, env: ExecutionEnv, context: Context): Promise<Read> {
		this.#dirty = false;
		const reading = projectContextFiles(switches, this.#server, env, this.#own, this.#machine()).then((files) => ({
			switches,
			files: this.#learn(files, switches),
		}));
		const settled = reading.then(
			(read) => {
				if (this.#reading === settled) {
					this.#read = read;
					this.#reading = undefined;
				}
				return read;
			},
			(error: unknown) => {
				if (this.#reading === settled) this.#reading = undefined;
				this.#dirty = true;
				throw error;
			},
		);
		this.#reading = settled;
		// Nobody may be waiting when it fails (its callers left): the failure is theirs, never unhandled.
		settled.catch(() => {});
		return awaitWithContext(settled, context);
	}
}

/**
 * Watches `targets` on `fs` into `into`, calling `changed` at each report (a watcher that stopped for good marks `into`
 * failed: from then on every request reads); whether it watches. One that starts once `live` says no stops at once.
 */
async function startWatch(
	fs: ExecutionEnv,
	targets: readonly WatchTarget[],
	into: Watching,
	changed: () => void,
	live: () => boolean,
	context: Context,
): Promise<boolean> {
	if (!live()) return false;
	const started = await fs.watch(
		targets,
		(change) => {
			changed();
			if (change.kind === "failed") into.failed = true;
		},
		context,
	);
	if (!started.ok) return false;
	if (!live()) {
		await started.value.stop(BACKGROUND_CONTEXT);
		return false;
	}
	into.watchers.push(started.value);
	return true;
}

/** Every switch on: a warming read takes every file a request could ask for. */
const ALL_ON: AgentsFilesSwitches = { serverGlobal: true, machineGlobal: true, workingFolder: true };

/** Whether two switch sets are the same, field by field. */
function sameSwitches(a: AgentsFilesSwitches, b: AgentsFilesSwitches): boolean {
	return (
		a.serverGlobal === b.serverGlobal && a.machineGlobal === b.machineGlobal && a.workingFolder === b.workingFolder
	);
}
