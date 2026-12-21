// The servers of `mcp.json` files on a session's worker (`FileServers`), one place per location the session works at.
// A place watches its files before it reads them, so a change made during a read is never missed. One reconcile at a
// time per place, one more when something changed during it. A place opened again at a location whose earlier place
// still closes waits for that close first, so a server never runs twice at one location. Where an environment can't
// watch (or its watcher failed), the files are read again only at the next change told from outside (no timers).
//
// A server by URL whose key (`serverKey`) an MCP server thing on the session's path has doesn't run: the Settings
// server is used, for the agents it gives its tools to only (`take`). Its tokens come from the server, through the
// nearest MCP files thing held (`authFor`); a sign-in kept or dropped for its key, or another MCP files thing, starts it
// over. A switch turned off (or the thing no longer held) withdraws a place's servers at once, before any await: none
// answers a call or starts a program under switches that no longer allow it; the reconcile then starts what may run.
//
// A place's work runs under a context of its own, ended first at its close, so a close never waits on a machine that
// doesn't answer; a caller only waits on it with its own.

import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	type Reference,
	reportError,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import { type ExecutionEnv, mcpNamespace } from "@earendil-works/pi-roam/v1/worker";
import type { MachineFetcher, MachineProcessStarter } from "@earendil-works/pi-roam/v1/worker/environments";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import type { McpServerKey } from "./contract.ts";
import { type McpFileAuth, SIGN_IN } from "./file-auth.ts";
import {
	type FileConfig,
	type FileProblem,
	type FileServer,
	locationConfig,
	type ProjectConfig,
	parseMachineFile,
	parseProjectFile,
	sameServer,
} from "./file-config.ts";
import { type FileAuth, FileServerRun } from "./file-server.ts";
import type { McpFilesId, McpFilesSwitches } from "./files-kind.ts";
import { serverKey } from "./own.ts";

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
 * at the location), or the files read (those whose switch is on) with the servers by URL that don't run because an MCP
 * server thing on the session's path has their key (`replaced`: the Settings server is used).
 */
export type PlaceState =
	| { readonly kind: "reading" }
	| { readonly kind: "off" }
	| { readonly kind: "noMachine" }
	| { readonly kind: "read"; readonly files: readonly FileRead[]; readonly replaced: Replaced[] };

/** A server by URL a Settings server replaces: its name and address. */
export type Replaced = { readonly name: string; readonly url: string };

/**
 * The nearest MCP files thing the agents hold: its id, its switches, and its sign-ins (by server key, a revision that
 * changes with each one).
 */
export type Wanted = {
	readonly thing: McpFilesId;
	readonly switches: McpFilesSwitches;
	readonly signIns: Readonly<Record<string, string>>;
};

/** The server's side of the sign-ins (`McpFileAuth`'s methods, as the worker holds it). */
export type AuthSink = Pick<Reference<typeof McpFileAuth>, "token" | "unauthorized">;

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

/** A fetcher whose every request is refused. */
const REFUSING_FETCHER: MachineFetcher = {
	fetch: () => () => Promise.reject(new Error("mcp: no request leaves while the machine part is not here")),
};

/** The fetcher while none is attached: every request refused (the attempts try again). */
const UNATTACHED_FETCHER = (): MachineFetcher => REFUSING_FETCHER;

/** `server`'s key at `location` (`serverKey`), for a server by URL; `undefined` for a program. */
export function fileKey(server: FileServer, location: Location): McpServerKey | undefined {
	const { transport } = server;
	return transport.kind === "http" ? serverKey(mcpNamespace(server.name), transport.url, location.machine) : undefined;
}

/** The servers of `mcp.json` files on this worker (see the file's head). */
export class FileServers {
	#harness: OpenHarness | undefined;
	#starter: () => MachineProcessStarter = NO_STARTER;
	#fetcher: () => MachineFetcher = UNATTACHED_FETCHER;
	/** The server's side of the sign-ins (`undefined`: none yet). */
	#auth: AuthSink | undefined;
	/** The keys of the MCP server things on the session's path: a server by URL with one doesn't run. */
	/** `undefined` until the server's first answer: no server by URL starts before it. */
	#taken: ReadonlySet<McpServerKey> | undefined;
	/** The nearest MCP files thing the agents hold (`undefined`: none held, nothing runs). */
	#wanted: Wanted | undefined;
	readonly #places = new Map<string, Place>();
	/** Places closing, by key: one opened again at that key waits for it. */
	readonly #closing = new Map<string, Promise<void>>();
	readonly #toolsChanged = new Set<() => void>();
	readonly #statusChanged = new Set<() => void>();
	/** Settles once the locations were synced and the switches told, once each. */
	readonly #synced = Promise.withResolvers<void>();
	readonly #wantKnown = Promise.withResolvers<void>();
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

	/** Takes the machine part's fetcher, read at each attempt (`undefined`: none any more, every request refused). */
	attachFetcher(fetcher: (() => MachineFetcher) | undefined): void {
		this.#fetcher = fetcher ?? UNATTACHED_FETCHER;
	}

	/** Takes the server's side of the sign-ins (`undefined`: none any more, every server by URL asks for a sign-in). */
	attachAuth(auth: AuthSink | undefined): void {
		this.#auth = auth;
	}

	/**
	 * Takes the nearest MCP files thing the agents hold (`undefined`: none held): every place follows a change of the
	 * switches; a server by URL starts over when its sign-in changed, or the thing did (its sign-ins are another's).
	 */
	want(wanted: Wanted | undefined): void {
		const before = this.#wanted;
		this.#wanted = wanted;
		this.#wantKnown.resolve();
		const thingChanged = before?.thing !== wanted?.thing;
		for (const { location, run } of this.runs()) {
			const key = fileKey(run.server, location);
			if (key === undefined) continue;
			if (thingChanged || before?.signIns[key] !== wanted?.signIns[key]) run.restart();
		}
		const was = before?.switches;
		const now = wanted?.switches;
		if (was?.machineFile === now?.machineFile && was?.projectFile === now?.projectFile) return;
		// A switch turned off (or the hold lost): every server here goes now, before any await, so none answers a call
		// or starts a program under switches that no longer allow it; the reconcile starts again what still may run.
		const narrowed =
			(was?.machineFile === true && now?.machineFile !== true) ||
			(was?.projectFile === true && now?.projectFile !== true);
		for (const place of this.#places.values()) {
			if (narrowed) place.withdraw();
			place.refresh();
		}
	}

	/**
	 * Takes the keys of the MCP server things on the session's path (`null`: not known, none any more); every place
	 * follows a change of the set (one key twice counts once).
	 */
	take(keys: readonly McpServerKey[] | null): void {
		const before = this.#taken;
		const after = keys === null ? undefined : new Set(keys);
		if (before === undefined ? after === undefined : after !== undefined && sameSet(before, after)) return;
		this.#taken = after;
		for (const place of this.#places.values()) place.reconcile();
	}

	/** The keys of the MCP server things on the session's path; `undefined` while not known. */
	get taken(): ReadonlySet<McpServerKey> | undefined {
		return this.#taken;
	}

	/** The tokens of `server` at `location` (`FileAuth`), through the nearest MCP files thing held when asked. */
	authFor(server: FileServer, location: Location): FileAuth {
		const { transport } = server;
		const key = fileKey(server, location);
		const ask = (wanted: Wanted | undefined) =>
			transport.kind === "http" && wanted !== undefined
				? { files: wanted.thing, alias: server.name, url: transport.url, machine: location.machine }
				: undefined;
		return {
			token: async (context) => {
				const asked = ask(this.#wanted);
				const auth = this.#auth;
				return asked === undefined || auth === undefined ? SIGN_IN : auth.token(asked, context);
			},
			unauthorized: async (token, challenge, context) => {
				const asked = ask(this.#wanted);
				const auth = this.#auth;
				if (asked === undefined || auth === undefined) return SIGN_IN;
				return auth.unauthorized({ ...asked, token, challenge }, context);
			},
			signedIn: () => {
				const signIns = this.#wanted?.signIns;
				return key !== undefined && signIns !== undefined && Object.hasOwn(signIns, key);
			},
		};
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
		await awaitWithContext(Promise.all([this.#synced.promise, this.#wantKnown.promise]), context);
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
		return this.#wanted?.switches;
	}

	/** Opens the place of `location` under `key`, after the earlier place there closed. */
	#open(key: string, location: Location): void {
		const place = new Place(location, this.#closing.get(key), {
			servers: this,
			own: this.#own.context,
			starter: () => this.#starter(),
			fetcher: () => this.#fetcher(),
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

/** Whether two sets hold the same members. */
function sameSet<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean {
	return a.size === b.size && [...a].every((member) => b.has(member));
}

/** A location's key: its machine and folder. */
function keyOf({ machine, folder }: Location): string {
	return `${machine}\n${folder}`;
}

/**
 * What a place works with: its owner's switches, harness, taken keys and sign-ins, the starter and fetcher, the context
 * of shared work, its events.
 */
type PlaceParts = {
	readonly servers: FileServers;
	readonly own: Context;
	readonly starter: () => MachineProcessStarter;
	readonly fetcher: () => MachineFetcher;
	readonly tools: () => void;
	readonly status: () => void;
};

/** Keep the file namespace, not the environment: the watch can outlive the plugin that gave it. */
type Binding = {
	readonly fileSystemId: string;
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
	/** Counts the reads made stale (a change told, a switch, another binding): a read older than the count is dropped. */
	#readGeneration = 0;
	#state: PlaceState = { kind: "reading" };
	/** The reconcile under way: a close waits for it, so nothing it starts outlives the place. */
	#reconciling: Promise<void> | undefined;
	#again = false;
	/** The stops of servers withdrawn (`withdraw`): a reconcile and a close wait for them. */
	#withdrawing: Promise<void> = Promise.resolve();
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
		this.#stale();
		this.#rewatch = true;
		this.#schedule();
	}

	/**
	 * Takes every server here out at once (their stops begun, their calls refused, their tools gone) and drops what was
	 * read: the switches narrowed. The next reconcile waits for those stops before it starts any server.
	 */
	withdraw(): void {
		const runs = [...this.#runs.values()];
		this.#runs.clear();
		this.#stale();
		if (runs.length === 0) return;
		const before = this.#withdrawing;
		this.#withdrawing = Promise.all([before, ...runs.map((run) => run.stop())]).then(() => undefined);
		this.#parts.tools();
		this.#parts.status();
	}

	/** The taken keys changed: reconcile with the files as read. */
	reconcile(): void {
		this.#schedule();
	}

	/** Stops every server (their programs gone) and the watcher; nothing reconciles after it. */
	async close(): Promise<void> {
		this.#closed = true;
		// First: a reconcile waiting on its machine (one that doesn't answer) ends, so the close never waits on it.
		this.#scope.cancel(new Error("mcp: the place closed"));
		await this.#reconciling;
		await this.#idle(this.#state);
		await this.#withdrawing;
		this.#reconciled.resolve();
	}

	/**
	 * `binding`'s watcher reported `change`: read again and reconcile (a failed one is replaced at the next refresh).
	 */
	#filesChanged(binding: Binding, change: FileChange): void {
		if (binding !== this.#binding) return;
		if (change.kind === "failed") binding.failed = true;
		this.#stale();
		this.#schedule();
	}

	/** Drops what was read: the next reconcile reads again, and a read under way now is dropped once it answers. */
	#stale(): void {
		this.#read = undefined;
		this.#readGeneration++;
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
		// The switches changed while the environment or binding was awaited: the reconcile scheduled with that change
		// reads under the new ones, never this one under those it began with.
		if (this.#closed || !sameSwitches(servers.switches, switches)) return;
		if (this.#read === undefined) {
			const generation = this.#readGeneration;
			const machine = switches.machineFile
				? await readMachine(env, binding.paths.machine, own)
				: await notRead(env, "machine", binding.paths.machine, own);
			const project = switches.projectFile
				? await readProject(env, binding.paths.project, machine.config?.servers ?? [], own)
				: await notRead(env, "project", binding.paths.project, own);
			// Made stale while it read: the next reconcile, scheduled with that change, reads again.
			if (generation !== this.#readGeneration) return;
			this.#read = { machine, project };
		}
		if (this.#closed) return;
		const read = this.#read;
		const { machine, project } = read;
		const configured = locationConfig(machine.config, project.config).servers;
		// A server by URL whose key an MCP server thing on the path has doesn't run: the Settings server is used. None
		// starts before those keys are known.
		const taken = servers.taken;
		const isReplaced = (server: FileServer) => {
			const key = fileKey(server, this.location);
			return key !== undefined && taken?.has(key) === true;
		};
		const wanted = configured.filter(
			(server) => !isReplaced(server) && (server.transport.kind !== "http" || taken !== undefined),
		);
		const replaced = configured.flatMap((server) =>
			server.transport.kind === "http" && isReplaced(server)
				? [{ name: server.name, url: server.transport.url }]
				: [],
		);
		const byName = new Map(wanted.map((server) => [server.name, server] as const));
		const stopping = [...this.#runs].filter(([name, run]) => {
			const server = byName.get(name);
			return server === undefined || !sameServer(server, run.server);
		});
		for (const [name] of stopping) this.#runs.delete(name);
		await Promise.all([this.#withdrawing, ...stopping.map(([, run]) => run.stop())]);
		// Withdrawn or made stale while it waited (a switch, a change told): the reconcile scheduled with it starts what
		// may run, never this one from what it read before.
		if (this.#closed || this.#read !== read) return;
		const starting = wanted.filter((server) => !this.#runs.has(server.name));
		for (const server of starting) {
			const run = new FileServerRun(
				server,
				this.location,
				{
					harness: () => servers.harness,
					starter: this.#parts.starter,
					fetcher: this.#parts.fetcher,
					auth: servers.authFor(server, this.location),
				},
				{ tools: this.#parts.tools, status: this.#parts.status },
			);
			this.#runs.set(server.name, run);
			run.start(own);
		}
		this.#state = {
			kind: "read",
			files: [machine.read, project.read].filter((read) => read !== undefined),
			replaced,
		};
		// The tools are each run's to tell: a stopped one told them gone, a new one tells its first listing.
		this.#parts.status();
	}

	/**
	 * The binding through `env`, watching both files first: a binding through another environment (another file
	 * namespace), or whose watcher failed once a refresh came, is let go and made anew.
	 */
	async #bound(env: ExecutionEnv): Promise<Binding> {
		const old = this.#binding;
		if (old !== undefined && old.fileSystemId === env.id && !(old.failed && this.#rewatch)) return old;
		this.#rewatch = false;
		await this.#unbind();
		const own = this.#scope.context;
		const machine = await env.absolutePath(MACHINE_FILE, own);
		const project = await env.joinPath([this.location.folder, ".pi", "mcp.json"], own);
		const binding: Binding = {
			fileSystemId: env.id,
			paths: { machine: machine.ok ? machine.value : MACHINE_FILE, project: project.ok ? project.value : "" },
			watcher: undefined,
			failed: false,
		};
		this.#binding = binding;
		this.#stale();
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
		this.#stale();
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
const MACHINE_FILE = "~/.config/pi/mcp.json";

/** The largest file read: an `mcp.json` file is a few entries; a larger one is refused, never read whole. */
const MAX_FILE_BYTES = 256 * 1024;

/**
 * A file read and checked: what the person sees of it (`undefined`: nothing, its switch off and no file) and its
 * config.
 */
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

/** Whether two switches say the same (`undefined`: none held). */
function sameSwitches(a: McpFilesSwitches | undefined, b: McpFilesSwitches | undefined): boolean {
	return a?.machineFile === b?.machineFile && a?.projectFile === b?.projectFile;
}
