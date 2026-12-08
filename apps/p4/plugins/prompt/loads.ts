// The AGENTS.md files the agents' conversations work with, kept per location (as p2's watched prompt loads): one
// load per location (a machine and a folder) a conversation of the session works at now (the harness's `locations`: a
// running run's pinned place, else the wanted one), opened as the location appears (a move warms the new folder) and
// closed as it goes (the old folder's watchers stop), all closed at the worker's end. A load watches before it reads:
// the candidate files through the location's environment (the global folder and every folder from `/` down to the
// working one) and the server's global file, so a change made during a read is never missed. It reads once at its
// opening, and again at the first request after a change (a watcher's report marks it dirty), or after the switches
// it last read with changed; between them a request reads nothing. Where an environment can't watch (or its watcher
// failed), the load reads at every request instead (no timers). A request of a conversation whose location is not
// known (no harness yet) or nowhere reads through the request's environment, as before the loads. The loads count the
// most files one read gave (`count`, the AGENTS.md sections' number): it only grows, each growth told (`onGrow`), so
// the part is given again with one more section.

import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	type ConversationKey,
	conversationKey,
	type Location,
	reportError,
} from "@earendil-works/p4/v1";
import type { ConversationId, ExecutionEnv, OpenHarness } from "@earendil-works/p4/v1/worker";
import type { AgentsFilesSwitches } from "./contract.ts";
import { projectContextFiles, type WatchTarget, watchTargets } from "./project-context.ts";

/** A running watcher (Durable's `FileWatcher`). */
type Watcher = Extract<Awaited<ReturnType<ExecutionEnv["watch"]>>, { ok: true }>["value"];

/** The worker's loads (see the file's head); `server` reads the server's machine (this worker runs there). */
export class AgentsLoads {
	readonly #server: ExecutionEnv;
	readonly #loads = new Map<string, Load>();
	#harness: OpenHarness | undefined;
	/** The most files one read gave, at least one (the first section stays where there are none). */
	#count = 1;
	readonly #grown = new Set<() => void>();
	/** Settles at the first sync: the conversations' locations known once. */
	readonly #synced = Promise.withResolvers<void>();

	constructor(server: ExecutionEnv) {
		this.#server = server;
	}

	/** Takes `harness` (a reload's new one; `undefined`: none) for the conversations' locations and environments. */
	attach(harness: OpenHarness | undefined): void {
		this.#harness = harness;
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
		this.#synced.resolve();
	}

	/**
	 * Resolves once the conversations' locations were synced once and every load opened then read its files once (the
	 * part's readiness: the sections it gives counted before the first request, so a session's first request never
	 * meets one more section later, which would make Durable re-send the whole prompt); rejects when `context` ends.
	 */
	async ready(context: Context): Promise<void> {
		await awaitWithContext(this.#synced.promise, context);
		// A load warmed before the parts gave its environment (the worker's start) warms again now that they have.
		const warmed = [...this.#loads.values()].map((load) => load.warmedWithEnv());
		await awaitWithContext(Promise.all(warmed), context);
	}

	/** The most files one read gave, at least one: how many AGENTS.md sections the part gives. */
	get count(): number {
		return this.#count;
	}

	/** Calls `grown` at each growth of `count`; answers the stop. */
	onGrow(grown: () => void): () => void {
		this.#grown.add(grown);
		return () => this.#grown.delete(grown);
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
	): Promise<readonly string[]> {
		const harness = this.#harness;
		const location =
			harness === undefined || conversation === undefined
				? undefined
				: await harness.location(conversationKey(conversation), context);
		if (location === undefined) return this.#counted(await projectContextFiles(switches, this.#server, env, context));
		const key = keyOf(location);
		// A location the loads haven't heard of yet (`locations` comes after a run's pin): opened now, kept by the next sync.
		const load = this.#loads.get(key) ?? this.#open(key, location);
		return this.#counted(await load.files(switches, env, context));
	}

	/** `files`, with `count` grown to their number (told) when they are more. */
	#counted(files: readonly string[]): readonly string[] {
		if (files.length > this.#count) {
			this.#count = files.length;
			// A copy: a part given again at once subscribes anew, which the walk must not reach.
			for (const grown of [...this.#grown]) grown();
		}
		return files;
	}

	/** Lets go of the harness and closes every load (the worker's end, the object's): their watchers stop. */
	async close(): Promise<void> {
		this.#harness = undefined;
		const loads = [...this.#loads.values()];
		this.#loads.clear();
		await Promise.all(loads.map((load) => load.close()));
	}

	/** Opens the load of `location` under `key`: it watches, then reads (warming the folder). */
	#open(key: string, location: Location): Load {
		const load = new Load(
			this.#server,
			async (context) => this.#harness?.env(location, context),
			(files) => this.#counted(files),
		);
		this.#loads.set(key, load);
		load.warm();
		return load;
	}
}

/** A location's key in the loads' map: its machine and folder. */
function keyOf({ machine, folder }: Location): string {
	return `${machine}\n${folder}`;
}

/** What a load read last: its files (each tagged) and the switches it read with. */
type Read = { readonly switches: AgentsFilesSwitches; readonly files: readonly string[] };

/** One location's load (see the file's head). */
class Load {
	readonly #server: ExecutionEnv;
	readonly #envOf: (context: Context) => Promise<ExecutionEnv | undefined>;
	readonly #watchers: Watcher[] = [];
	/** The location's environment, once one was had (the harness's, else a request's). */
	#env: ExecutionEnv | undefined;
	/** The server's global file watched: whether it watches. */
	#serverWatch: Promise<boolean> | undefined;
	/** The location's files watched, once its environment was had: whether they are. */
	#envWatch: Promise<boolean> | undefined;
	#dirty = true;
	/** A watcher stopped for good: every request reads from then on. */
	#failed = false;
	#read: Read | undefined;
	/** The read under way, which a request joins. */
	#reading: Promise<Read> | undefined;
	#closed = false;

	/** Tells the loads what a read gave (they count the files). */
	readonly #told: (files: readonly string[]) => void;

	constructor(
		server: ExecutionEnv,
		envOf: (context: Context) => Promise<ExecutionEnv | undefined>,
		told: (files: readonly string[]) => void,
	) {
		this.#server = server;
		this.#envOf = envOf;
		this.#told = told;
	}

	/** Settles once the warming read ended (also failed: the first request reads then). */
	warmed: Promise<void> = Promise.resolve();

	/** Settles once a warming read with the location's environment ended (warming again when the last had none). */
	warmedWithEnv(): Promise<void> {
		if (this.#env === undefined && !this.#closed) this.warm();
		return this.warmed;
	}

	/** Watches, then reads with every switch on (the first request reads again only when its switches differ). */
	warm(): void {
		this.warmed = this.files(ALL_ON, undefined, BACKGROUND_CONTEXT).then(
			() => undefined,
			(error: unknown) => {
				if (!this.#closed) reportError("p4 prompt: an AGENTS.md load could not warm", error, BACKGROUND_CONTEXT);
			},
		);
	}

	/**
	 * The files by `switches`: what the last read gave, unless something changed since or a watch is missing (then read
	 * now); `requestEnv`, a request's environment at the location, stands in for the harness's until it has one.
	 */
	async files(
		switches: AgentsFilesSwitches,
		requestEnv: ExecutionEnv | undefined,
		context: Context,
	): Promise<readonly string[]> {
		const watching = await this.#watched(requestEnv, context);
		const last = this.#reading === undefined ? this.#read : await this.#reading;
		if (watching && !this.#dirty && last !== undefined && sameSwitches(last.switches, switches)) return last.files;
		return (await this.#readNow(switches, context)).files;
	}

	/** Stops the watchers; no watch starts after it. */
	async close(): Promise<void> {
		this.#closed = true;
		await Promise.all(this.#watchers.splice(0).map((watcher) => watcher.stop(BACKGROUND_CONTEXT)));
	}

	/**
	 * Watches before reading: the server's global file once, and the location's files once its environment is had (the
	 * harness's, else `requestEnv`); whether both watch (`false`: read now).
	 */
	async #watched(requestEnv: ExecutionEnv | undefined, context: Context): Promise<boolean> {
		this.#serverWatch ??= watchTargets(this.#server, false, context).then((targets) =>
			this.#watchOn(this.#server, targets, context),
		);
		if (this.#envWatch === undefined) {
			const env = (await this.#envOf(context)) ?? requestEnv;
			// No environment yet (the parts not given): nothing to watch there, the next request looks again.
			if (env === undefined) return false;
			// A read before had no environment: what it gave lacks the location's files.
			this.#env = env;
			this.#dirty = true;
			this.#envWatch ??= watchTargets(env, true, context).then((targets) => this.#watchOn(env, targets, context));
		}
		const both = await Promise.all([this.#serverWatch, this.#envWatch]);
		return !this.#failed && both.every(Boolean);
	}

	/** One read round: the change flag cleared before it, so a change during it makes the next request read again. */
	#readNow(switches: AgentsFilesSwitches, context: Context): Promise<Read> {
		this.#dirty = false;
		const reading = projectContextFiles(switches, this.#server, this.#env, context).then((files) => {
			// The warming read too counts the sections a place needs.
			this.#told(files);
			return { switches, files };
		});
		this.#reading = reading;
		return reading.then(
			(read) => {
				if (this.#reading === reading) {
					this.#read = read;
					this.#reading = undefined;
				}
				return read;
			},
			(error: unknown) => {
				if (this.#reading === reading) this.#reading = undefined;
				this.#dirty = true;
				throw error;
			},
		);
	}

	/** Watches `targets` on `fs`: each report marks the load dirty; whether it watches. */
	async #watchOn(fs: ExecutionEnv, targets: readonly WatchTarget[], context: Context): Promise<boolean> {
		if (this.#closed) return false;
		const started = await fs.watch(
			targets,
			(change) => {
				this.#dirty = true;
				// A watcher that stopped for good: from now on every request reads.
				if (change.kind === "failed") this.#failed = true;
			},
			context,
		);
		if (!started.ok) return false;
		if (this.#closed) {
			await started.value.stop(BACKGROUND_CONTEXT);
			return false;
		}
		this.#watchers.push(started.value);
		return true;
	}
}

/** Every switch on: a warming read takes every file a request could ask for. */
const ALL_ON: AgentsFilesSwitches = { serverGlobal: true, machineGlobal: true, workingFolder: true };

/** Whether two switch sets are the same, field by field. */
function sameSwitches(a: AgentsFilesSwitches, b: AgentsFilesSwitches): boolean {
	return (
		a.serverGlobal === b.serverGlobal && a.machineGlobal === b.machineGlobal && a.workingFolder === b.workingFolder
	);
}
