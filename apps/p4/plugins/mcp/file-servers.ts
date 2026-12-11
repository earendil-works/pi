// The servers of `mcp.json` files on a session's worker (`FileServers`), kept per location as the prompt plugin keeps
// its AGENTS.md loads: one place per location (a machine and a folder) a conversation of the session works at now (the
// open harness's `locations`), opened as the location appears and closed as it goes, all closed at the worker object's
// end. A place reads its files through the environment the harness gives at the location (the machine's own file,
// `~/.pi/p4/mcp.json` there, and the project's, `.pi/mcp.json` in the folder; each by its switch of the nearest MCP
// files thing the agents hold, `want`), watching both before it reads (a change made during a read is never missed),
// checks them (`file-config.ts`), and runs each server the files give there (`FileServerRun`): a server another file
// text starts differently restarts, one gone or disabled stops, a new one starts. One reconcile at a time per place,
// one more when something changed during it. With no MCP files thing held, or no environment at the location (Work
// withdrawn, the machine gone), the place stops its servers and its watchers, and starts again at the next change
// that gives one (`refresh`: what the agents hold changed). A place opened again at a location whose earlier place
// still closes waits for that close first, so a server never runs twice at one location. A file is read only up to
// `MAX_FILE_BYTES`; a missing one gives no servers. Where an environment can't watch (or its watcher failed), the
// files are read again only at the next change told from outside (no timers): a failed watcher is replaced then. Each
// place keeps what the person sees (`PlaceState`): the files read with the entries they left out, or why nothing runs.
// A place's work (a reconcile, its servers' attempts) runs under a context of its own, ended first at its close, so a
// close never waits on a machine that doesn't answer; a caller (a ready wait, a call) only waits on it with its own.

import { awaitWithContext, BACKGROUND_CONTEXT, type Context, reportError, withCancel } from "@earendil-works/p4/v1";
import type { ConversationKey, Location } from "@earendil-works/p4/v1/harness";
import type { ExecutionEnv } from "@earendil-works/p4/v1/worker";
import type { MachineProcessStarter } from "@earendil-works/p4/v1/worker/environments";
import type { OpenHarness } from "@earendil-works/p4/v1/worker/harness";
import {
	type FileConfig,
	type FileProblem,
	locationConfig,
	type ProjectConfig,
	parseMachineFile,
	parseProjectFile,
	sameServer,
} from "./file-config.ts";
import { FileServerRun } from "./file-server.ts";
import type { McpFilesSwitches } from "./files-kind.ts";

/** A running watcher (Durable's `FileWatcher`). */
type Watcher = Extract<Awaited<ReturnType<ExecutionEnv["watch"]>>, { ok: true }>["value"];

/** What a watcher reports (Durable's `FileChange`). */
type FileChange = Parameters<Parameters<ExecutionEnv["watch"]>[1]>[0];

/** Which file of a location: the machine's own, or the project's. */
export type FileSource = "machine" | "project";

/**
 * A file a place read: which one, its full path on the machine, whether it was there, whether it was left unread
 * because its switch is off (`off`: there, but not read, so the person sees why its servers don't run), and the
 * entries it left out (or why it couldn't be read: `server` undefined).
 */
export type FileRead = {
	readonly source: FileSource;
	readonly path: string;
	readonly found: boolean;
	readonly off: boolean;
	readonly problems: readonly FileProblem[];
};

/**
 * What a place shows: reading (before its first reconcile), off (no MCP files thing held), no machine (no environment
 * at the location), or the files read (those whose switch is on).
 */
export type PlaceState =
	| { readonly kind: "reading" }
	| { readonly kind: "off" }
	| { readonly kind: "noMachine" }
	| { readonly kind: "read"; readonly files: readonly FileRead[] };

/** A server running at a location, as the tools read it. */
export type PlacedRun = { readonly location: Location; readonly run: FileServerRun };

/** A place as the status reads it: its location, what it shows and its servers. */
export type PlaceView = {
	readonly location: Location;
	readonly state: PlaceState;
	readonly runs: readonly FileServerRun[];
};

/** How long readiness waits for the servers' first connects (see `FileServers.ready`). */
const CONNECT_WAIT_MS = 1_000;

/** A starter refusing every start. */
const REFUSING: MachineProcessStarter = {
	start: () => Promise.reject(new Error("mcp: no program starts while the machine part is not here")),
};

/** The starter while none is attached: every start refused (the attempts try again). */
const NO_STARTER = (): MachineProcessStarter => REFUSING;

/** The servers of `mcp.json` files on this worker (see the file's head). */
export class FileServers {
	#harness: OpenHarness | undefined;
	#starter: () => MachineProcessStarter = NO_STARTER;
	/** The nearest MCP files thing's switches (`undefined`: none held, nothing runs). */
	#switches: McpFilesSwitches | undefined;
	readonly #places = new Map<string, Place>();
	/** Places closing, by key: one opened again at that key waits for it. */
	readonly #closing = new Map<string, Promise<void>>();
	readonly #toolsChanged = new Set<() => void>();
	readonly #statusChanged = new Set<() => void>();
	/** Settles once the locations were synced and the switches told, once each. */
	readonly #synced = Promise.withResolvers<void>();
	readonly #wanted = Promise.withResolvers<void>();
	/** What the places' work runs under: no caller's, ended at the close. */
	readonly #own = withCancel(BACKGROUND_CONTEXT);
	#closed = false;
	#known = false;

	/** Takes `harness` (a reload's new one; `undefined`: none) for the environments at the locations. */
	attach(harness: OpenHarness | undefined): void {
		this.#harness = harness;
	}

	/** Takes the machine part's starter, read at each start (`undefined`: none any more, every start refused). */
	attachStarter(starter: (() => MachineProcessStarter) | undefined): void {
		this.#starter = starter ?? NO_STARTER;
	}

	/** Takes the nearest MCP files thing's switches (`undefined`: none held); every place follows a change. */
	want(switches: McpFilesSwitches | undefined): void {
		const before = this.#switches;
		this.#switches = switches;
		this.#wanted.resolve();
		if (before?.machineFile === switches?.machineFile && before?.projectFile === switches?.projectFile) return;
		for (const place of this.#places.values()) place.refresh();
	}

	/** Every place reconciles again: what the agents hold changed (a machine's Work given or taken back). */
	refresh(): void {
		for (const place of this.#places.values()) place.refresh();
	}

	/** Opens a place for each location of `locations` without one, closes those no conversation works at any more. */
	sync(locations: Readonly<Record<ConversationKey, Location>>): void {
		const wanted = new Map<string, Location>();
		for (const location of Object.values(locations)) wanted.set(keyOf(location), location);
		for (const [key, place] of this.#places) {
			if (wanted.has(key)) continue;
			this.#places.delete(key);
			this.#closeLater(key, place);
		}
		if (!this.#closed) {
			for (const [key, location] of wanted) if (!this.#places.has(key)) this.#open(key, location);
		}
		this.#known = true;
		this.#synced.resolve();
		this.#tellStatus();
	}

	/** Whether the conversations' locations were synced once. */
	get known(): boolean {
		return this.#known;
	}

	/**
	 * Resolves once the locations and the switches were known once, every place then reconciled once (its files read,
	 * its servers started), and each of its servers' first attempt connected or failed or `CONNECT_WAIT_MS` passed: the
	 * part's readiness. A quick server's tools are in the first request; one slow to start (a program that launches an
	 * app first) gives them at a later request, as they are behind code mode, instead of holding up the session's
	 * resume and sends for the harness's whole bound. Rejects when `context` ends.
	 */
	async ready(context: Context): Promise<void> {
		await awaitWithContext(Promise.all([this.#synced.promise, this.#wanted.promise]), context);
		const places = [...this.#places.values()];
		await awaitWithContext(Promise.all(places.map((place) => place.reconciled)), context);
		const { context: bounded, cancel } = withCancel(context);
		const timer = setTimeout(() => cancel(new Error("mcp: still connecting")), CONNECT_WAIT_MS);
		try {
			await Promise.all(places.flatMap((place) => [...place.runs.values()].map((run) => run.settled(bounded))));
		} catch (error) {
			// Past the bound the servers still connecting give their tools once listed; only the caller's end rejects.
			if (context.abortSignal?.aborted === true) throw error;
		} finally {
			clearTimeout(timer);
			cancel();
		}
	}

	/** Every server running now, at its location. */
	runs(): readonly PlacedRun[] {
		return [...this.#places.values()].flatMap((place) =>
			[...place.runs.values()].map((run) => ({ location: place.location, run })),
		);
	}

	/** The servers running at `location` now. */
	runsAt(location: Location): readonly FileServerRun[] {
		return [...(this.#places.get(keyOf(location))?.runs.values() ?? [])];
	}

	/** Each place's location, state and servers now. */
	places(): readonly PlaceView[] {
		return [...this.#places.values()].map((place) => ({
			location: place.location,
			state: place.state,
			runs: [...place.runs.values()],
		}));
	}

	/** The open harness, while there is one: where a conversation works now. */
	get harness(): OpenHarness | undefined {
		return this.#harness;
	}

	/** Calls `changed` at each change of the servers' tools (one started, stopped, or listed); answers the stop. */
	onTools(changed: () => void): () => void {
		this.#toolsChanged.add(changed);
		return () => this.#toolsChanged.delete(changed);
	}

	/** Calls `changed` at each change of what the person sees (a place's state, a server's status); answers the stop. */
	onStatus(changed: () => void): () => void {
		this.#statusChanged.add(changed);
		return () => this.#statusChanged.delete(changed);
	}

	/** How many listeners there are now (what a test reads to see a follow end). */
	get listening(): number {
		return this.#toolsChanged.size + this.#statusChanged.size;
	}

	/** Closes every place (their servers stopped, their programs gone, their watchers stopped); none opens after it. */
	async close(): Promise<void> {
		this.#closed = true;
		this.#harness = undefined;
		this.sync({});
		await Promise.all(this.#closing.values());
		this.#own.cancel(new Error("mcp: the file servers closed"));
	}

	/** The switches now (`undefined`: no MCP files thing held). */
	get switches(): McpFilesSwitches | undefined {
		return this.#switches;
	}

	/** Opens the place of `location` under `key`, after the earlier place there closed. */
	#open(key: string, location: Location): void {
		const place = new Place(location, this.#closing.get(key), {
			servers: this,
			own: this.#own.context,
			starter: () => this.#starter(),
			tools: () => this.#tell(this.#toolsChanged),
			status: () => this.#tellStatus(),
		});
		this.#places.set(key, place);
		place.refresh();
	}

	/** Closes `place` (once at `key`); a place opened there again waits for it. */
	#closeLater(key: string, place: Place): void {
		const closed = place.close().finally(() => {
			if (this.#closing.get(key) === closed) this.#closing.delete(key);
			this.#tellStatus();
		});
		this.#closing.set(key, closed);
	}

	#tellStatus(): void {
		this.#tell(this.#statusChanged);
	}

	/** Calls every listener of `listeners`. */
	#tell(listeners: ReadonlySet<() => void>): void {
		// A copy: a part given again at once subscribes anew, which the walk must not reach.
		for (const changed of [...listeners]) changed();
	}
}

/** A location's key: its machine and folder. */
function keyOf({ machine, folder }: Location): string {
	return `${machine}\n${folder}`;
}

/** What a place works with: its owner's switches and harness, the starter, the context of shared work, its events. */
type PlaceParts = {
	readonly servers: FileServers;
	readonly own: Context;
	readonly starter: () => MachineProcessStarter;
	readonly tools: () => void;
	readonly status: () => void;
};

/** The files a place watches through an environment: its watcher, and whether it stopped for good. */
type Binding = {
	readonly env: ExecutionEnv;
	readonly paths: { readonly machine: string; readonly project: string };
	watcher: Watcher | undefined;
	failed: boolean;
};

/** One location's servers (see the file's head). */
class Place {
	readonly location: Location;
	readonly #parts: PlaceParts;
	/** The earlier place at this location, closing: this one reconciles only after it. */
	readonly #after: Promise<void> | undefined;
	readonly #runs = new Map<string, FileServerRun>();
	#binding: Binding | undefined;
	/** The files read last (`undefined`: not read since a change or a switch). */
	#read: { readonly machine: Parsed<FileConfig>; readonly project: Parsed<ProjectConfig> } | undefined;
	#state: PlaceState = { kind: "reading" };
	/** The reconcile under way: a close waits for it, so nothing it starts outlives the place. */
	#reconciling: Promise<void> | undefined;
	#again = false;
	/** Set by a refresh from outside: a failed watcher is replaced at the next reconcile. */
	#rewatch = false;
	#closed = false;
	/** Settles once the first reconcile ended (or the place closed). */
	readonly #reconciled = Promise.withResolvers<void>();
	/** What the place's work runs under (its reads, its servers' attempts): ended first at its close. */
	readonly #scope: ReturnType<typeof withCancel>;

	constructor(location: Location, after: Promise<void> | undefined, parts: PlaceParts) {
		this.location = location;
		this.#after = after;
		this.#parts = parts;
		this.#scope = withCancel(parts.own);
	}

	/** The servers running here, by name. */
	get runs(): ReadonlyMap<string, FileServerRun> {
		return this.#runs;
	}

	/** What the person sees here now. */
	get state(): PlaceState {
		return this.#state;
	}

	/** Settles once the first reconcile ended. */
	get reconciled(): Promise<void> {
		return this.#reconciled.promise;
	}

	/** Something outside changed (the switches, what the agents hold): read again and reconcile. */
	refresh(): void {
		this.#read = undefined;
		this.#rewatch = true;
		this.#schedule();
	}

	/** Stops every server (their programs gone) and the watcher; nothing reconciles after it. */
	async close(): Promise<void> {
		this.#closed = true;
		// First: a reconcile waiting on its machine (one that doesn't answer) ends, so the close never waits on it.
		this.#scope.cancel(new Error("mcp: the place closed"));
		await this.#reconciling;
		await this.#idle(this.#state);
		this.#reconciled.resolve();
	}

	/** `binding`'s watcher reported `change`: read again and reconcile (a failed one is replaced at the next refresh). */
	#filesChanged(binding: Binding, change: FileChange): void {
		if (binding !== this.#binding) return;
		if (change.kind === "failed") binding.failed = true;
		this.#read = undefined;
		this.#schedule();
	}

	/** Reconciles in the background: one at a time, one more after it when something changed during it. */
	#schedule(): void {
		if (this.#closed) return;
		if (this.#reconciling !== undefined) {
			this.#again = true;
			return;
		}
		this.#reconciling = this.#reconcile()
			.catch((error: unknown) => {
				if (!this.#closed) reportError("mcp: the mcp.json servers could not reconcile", error, BACKGROUND_CONTEXT);
			})
			.finally(() => {
				this.#reconciling = undefined;
				this.#reconciled.resolve();
				if (!this.#again) return;
				this.#again = false;
				this.#schedule();
			});
	}

	/** Brings the servers here in line with the switches, the environment and the files now. */
	async #reconcile(): Promise<void> {
		await this.#after;
		const { servers } = this.#parts;
		const own = this.#scope.context;
		const switches = servers.switches;
		if (switches === undefined) return this.#idle(OFF);
		const env = await servers.harness?.env(this.location, own);
		if (this.#closed) return;
		if (env === undefined) return this.#idle(NO_MACHINE);
		const binding = await this.#bound(env);
		if (this.#closed) return;
		if (this.#read === undefined) {
			const machine = switches.machineFile
				? await readMachine(env, binding.paths.machine, own)
				: await notRead(env, "machine", binding.paths.machine, own);
			const project = switches.projectFile
				? await readProject(env, binding.paths.project, machine.config?.servers ?? [], own)
				: await notRead(env, "project", binding.paths.project, own);
			this.#read = { machine, project };
		}
		if (this.#closed) return;
		const { machine, project } = this.#read;
		const wanted = locationConfig(machine.config, project.config).servers;
		const byName = new Map(wanted.map((server) => [server.name, server] as const));
		const stopping = [...this.#runs].filter(([name, run]) => {
			const server = byName.get(name);
			return server === undefined || !sameServer(server, run.server);
		});
		for (const [name] of stopping) this.#runs.delete(name);
		await Promise.all(stopping.map(([, run]) => run.stop()));
		if (this.#closed) return;
		const starting = wanted.filter((server) => !this.#runs.has(server.name));
		for (const server of starting) {
			const run = new FileServerRun(
				server,
				this.location,
				{ harness: () => servers.harness, starter: this.#parts.starter },
				{ tools: this.#parts.tools, status: this.#parts.status },
			);
			this.#runs.set(server.name, run);
			run.start(own);
		}
		this.#state = { kind: "read", files: [machine.read, project.read].filter((read) => read !== undefined) };
		// The tools are each run's to tell: a stopped one told them gone, a new one tells its first listing.
		this.#parts.status();
	}

	/**
	 * The binding through `env`, watching both files first: a binding through another environment (another file
	 * namespace), or whose watcher failed once a refresh came, is let go and made anew.
	 */
	async #bound(env: ExecutionEnv): Promise<Binding> {
		const old = this.#binding;
		if (old !== undefined && old.env.id === env.id && !(old.failed && this.#rewatch)) return old;
		this.#rewatch = false;
		await this.#unbind();
		const own = this.#scope.context;
		const machine = await env.absolutePath(MACHINE_FILE, own);
		const project = await env.joinPath([this.location.folder, ".pi", "mcp.json"], own);
		const binding: Binding = {
			env,
			paths: { machine: machine.ok ? machine.value : MACHINE_FILE, project: project.ok ? project.value : "" },
			watcher: undefined,
			failed: false,
		};
		this.#binding = binding;
		this.#read = undefined;
		const targets = [binding.paths.machine, binding.paths.project].filter((path) => path !== "");
		const watched = await env.watch(
			targets.map((path) => ({ path })),
			(change) => this.#filesChanged(binding, change),
			own,
		);
		if (!watched.ok) binding.failed = true;
		else if (this.#binding !== binding) await watched.value.stop(BACKGROUND_CONTEXT);
		else binding.watcher = watched.value;
		return binding;
	}

	/** Lets the binding go: its watcher stops, what was read through it is dropped. */
	async #unbind(): Promise<void> {
		const binding = this.#binding;
		if (binding === undefined) return;
		this.#binding = undefined;
		this.#read = undefined;
		await binding.watcher?.stop(BACKGROUND_CONTEXT);
	}

	/** Stops every server and the watcher, showing `state`. */
	async #idle(state: PlaceState): Promise<void> {
		const runs = [...this.#runs.values()];
		this.#runs.clear();
		await Promise.all([...runs.map((run) => run.stop()), this.#unbind()]);
		this.#state = state;
		this.#parts.status();
	}
}

/** Nothing runs: no MCP files thing held. */
const OFF: PlaceState = { kind: "off" };

/** Nothing runs: no environment at the location. */
const NO_MACHINE: PlaceState = { kind: "noMachine" };

/** The machine's own file, before `~` is resolved there (the AGENTS.md files' global folder). */
const MACHINE_FILE = "~/.pi/p4/mcp.json";

/** The largest file read: an `mcp.json` file is a few entries; a larger one is refused, never read whole. */
const MAX_FILE_BYTES = 256 * 1024;

/** A file read and checked: what the person sees of it (`undefined`: nothing, its switch off and no file) and its config. */
type Parsed<C> = { readonly read: FileRead | undefined; readonly config: C | undefined };

/** A file whose switch is off at `path` through `env`: not read; shown as off when it is there. */
async function notRead(env: ExecutionEnv, source: FileSource, path: string, context: Context): Promise<Parsed<never>> {
	const info = path === "" ? undefined : await env.fileInfo(path, context);
	const there = info?.ok === true && info.value.kind !== "directory";
	return { read: there ? { source, path, found: true, off: true, problems: [] } : undefined, config: undefined };
}

/** The machine's file at `path` through `env`, checked. */
async function readMachine(env: ExecutionEnv, path: string, context: Context): Promise<Parsed<FileConfig>> {
	const text = await readText(env, path, context);
	if (text.kind !== "text") return unread("machine", path, text);
	const config = parseMachineFile(text.text);
	return { read: { source: "machine", path, found: true, off: false, problems: config.problems }, config };
}

/** The project's file at `path` through `env`, checked beside the machine's servers `machine`. */
async function readProject(
	env: ExecutionEnv,
	path: string,
	machine: FileConfig["servers"],
	context: Context,
): Promise<Parsed<ProjectConfig>> {
	const text = await readText(env, path, context);
	if (text.kind !== "text") return unread("project", path, text);
	const config = parseProjectFile(text.text, machine);
	return { read: { source: "project", path, found: true, off: false, problems: config.problems }, config };
}

/** A file that gave no text: missing (no servers), or unreadable (its reason, no servers). */
function unread(source: FileSource, path: string, text: Exclude<Text, { kind: "text" }>): Parsed<never> {
	const problems = text.kind === "missing" ? [] : [{ server: undefined, reason: text.reason }];
	return { read: { source, path, found: text.kind !== "missing", off: false, problems }, config: undefined };
}

/** A file's text, or that it is missing, or why it can't be read. */
type Text =
	| { readonly kind: "text"; readonly text: string }
	| { readonly kind: "missing" }
	| { readonly kind: "unreadable"; readonly reason: string };

/** The text of the file at `path` through `env`, up to `MAX_FILE_BYTES`. */
async function readText(env: ExecutionEnv, path: string, context: Context): Promise<Text> {
	const info = await env.fileInfo(path, context);
	if (!info.ok) return info.error.code === "not_found" ? MISSING : { kind: "unreadable", reason: info.error.message };
	if (info.value.kind === "directory") return { kind: "unreadable", reason: "a folder, not a file" };
	if (info.value.size > MAX_FILE_BYTES) {
		return { kind: "unreadable", reason: `larger than ${MAX_FILE_BYTES / 1024} KiB` };
	}
	const read = await env.readTextFile(path, context);
	if (!read.ok) return read.error.code === "not_found" ? MISSING : { kind: "unreadable", reason: read.error.message };
	return { kind: "text", text: read.value };
}

/** A file that isn't there. */
const MISSING: Text = { kind: "missing" };
