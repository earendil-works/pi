import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Address,
	allow,
	type ChordError,
	type ChordErrorCode,
	type Contract,
	constant,
	isChordError,
	memoryLinkPair,
	type ParamsOf,
	type PluginFacet,
	type Registry,
	type WebSocketLike,
	webSocketLink,
} from "@earendil-works/chord";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { NativeWatchable, Watchable } from "@earendil-works/chord/watch";
import type { ImageProcessor } from "@earendil-works/pi-durable/tools";
import { WebSocket as NodeWebSocket } from "ws";
import { type P2Server, type ServerOptions, startServer } from "../../src/hosts/server.ts";
import {
	type Ctx,
	createHost,
	defineFacet,
	type Facet,
	type FacetHost,
	type Host,
	type HostError,
	hostErrorText,
	type Ref,
	type Self,
	Server,
	serveNative,
} from "../../src/runtime/chord.ts";
import { localOwnerSignIn } from "../../src/runtime/local-owner.ts";
import { HOST, type P2Principal, SERVER } from "../../src/runtime/principals.ts";
import { expectGranted, follow, type HeldRef, type With, whenLive } from "../../src/runtime/refs.ts";
import {
	ServerNatives,
	type ServerParts,
	type SessionWorkerControl,
	serveServerRegistries,
} from "../../src/runtime/server.ts";
import { clientLinkPath } from "../../src/runtime/stale-page.ts";
import { webCoreFacet } from "../../src/runtime/web-core.ts";
import {
	HarnessHost,
	HarnessNative,
	type HarnessParts,
	Liveness,
	SessionLocation,
	serveWorkerRegistries,
	type WorkerParts,
	WorkerProcess,
} from "../../src/runtime/worker.ts";

// Chord's test-only parts, for the test files: they import Chord only through this module (and the plugin API), so the
// switch to Chord v2 changes these helpers rather than every test.
export { binaryCodec, ChordError, memoryLinkPair } from "@earendil-works/chord";
export { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";

/** Chord's reports of mistakes that would wait (a request nobody serves, a registry without provider): always a bug. */
const MISTAKES = new Set(["registry_undeclared", "unbound_long", "transaction_cancelled"]);

/** A test host's `onError`: mistakes are printed (the full run greps for them); `record` gets every error. */
const reportTo =
	(record: (error: HostError) => void = () => {}) =>
	(error: HostError): void => {
		if (MISTAKES.has(error.kind)) console.error(`p2 test host: ${hostErrorText(error)}`);
		record(error);
	};

/** The context of test calls made outside any Chord call (a test's own steps). */
export const TEST = BACKGROUND_CONTEXT;

/** What `clientHost` connects over: a WebSocket to a p2 server's `/chord` (`ws`'s or the global one). */
export type ClientSocket = NodeWebSocket | WebSocket;

/** A local owner session at a p2 server: its port, and the cookie pair the owner's browser or TUI sends there. */
export type LocalOwner = { readonly port: number; readonly cookie: string };

/** Signs in to `server` as its local owner, as the TUI on its host does (with the owner key of its data directory). */
export async function localOwner(server: Pick<P2Server, "port" | "dataDir">): Promise<LocalOwner> {
	const signIn = await localOwnerSignIn(new URL(`http://127.0.0.1:${server.port}`), server.dataDir);
	if (signIn.kind === "unavailable") throw new Error(signIn.message);
	return { port: server.port, cookie: signIn.cookie };
}

/**
 * A browser-like client host connected to a p2 server's `/chord`, as the web UI connects: as the local `owner`, or over
 * `socket` (one that sends headers: a tunnel Host, a guest cookie, a relay).
 */
export function clientHost(target: LocalOwner | ClientSocket, facets: readonly PluginFacet<P2Principal>[] = []): Host {
	const socket =
		target instanceof NodeWebSocket || target instanceof WebSocket
			? target
			: new NodeWebSocket(`ws://127.0.0.1:${target.port}${clientLinkPath("script")}`, {
					headers: { Cookie: target.cookie },
				});
	const host = createHost({ onError: reportTo() });
	// Both sockets have the subset of the WebSocket API the link uses; the types differ in their event signatures.
	host.connect(webSocketLink(socket as unknown as WebSocketLike), { principal: SERVER }, TEST);
	// Holds wait until the host has loaded (`facets`: web facets, say; the web's core is added for them).
	void host.load(facets.length ? [{ name: "@p2/web-core", facet: webCoreFacet }, ...facets] : [], TEST);
	return host;
}

export type Fixture = {
	readonly server: P2Server;
	readonly dataDir: string;
	readonly workspace: string;
	/** The local owner's session (needs the devices plugin, which signs it in). */
	readonly owner: LocalOwner;
	/**
	 * A browser-like client host of the local owner over a real WebSocket (as the web UI connects), with `facets` loaded
	 * (web facets).
	 */
	browser(facets?: readonly PluginFacet<P2Principal>[]): Host;
	/** A client host whose WebSocket sends `headers` (a tunnel Host, a guest cookie), and that socket. */
	client(headers: Record<string, string>): { host: Host; socket: NodeWebSocket };
	/** A memory-linked client the server accepts as `principal` (a relay owner, a worker, a guest of a test). */
	as(principal: P2Principal): Host;
	/** An HTTP request to the server as the local owner: its cookie, unless `options.headers` names another. */
	http(path: string, options?: HttpOptions): Promise<HttpResult>;
	close(): Promise<void>;
};

/** The p2 app directory, as the server tells facets (`Server.info.app`, `WorkerInit.app`). */
export const APP = fileURLToPath(new URL("../../", import.meta.url));

export async function startFixture(
	options: ServerOptions & {
		/** settings.json written into the data directory before the server starts (keys read at the start: `telemetry`). */
		readonly settings?: Readonly<Record<string, unknown>>;
	} = {},
): Promise<Fixture> {
	const root = mkdtempSync(join(tmpdir(), "p2-test-"));
	const dataDir = join(root, "data");
	const workspace = join(root, "workspace");
	mkdirSync(workspace, { recursive: true });
	const { settings, ...serverOptions } = options;
	if (settings !== undefined) {
		mkdirSync(dataDir, { recursive: true, mode: 0o700 });
		writeFileSync(join(dataDir, "settings.json"), JSON.stringify(settings), { mode: 0o600 });
	}
	let server: P2Server;
	try {
		server = await startServer({
			dataDir,
			port: 0,
			fake: true,
			web: false,
			...serverOptions,
		});
	} catch (error) {
		rmSync(root, { recursive: true, force: true });
		throw error;
	}
	const browsers: Host[] = [];
	const owner = server.plugins.includes("devices") ? await localOwner(server) : undefined;
	const ownerOf = (): LocalOwner => {
		if (owner === undefined) throw new Error("A fixture without the devices plugin has no local owner");
		return owner;
	};
	return {
		server,
		dataDir,
		workspace,
		get owner() {
			return ownerOf();
		},
		browser: (facets = []) => {
			const browser = clientHost(ownerOf(), facets);
			browsers.push(browser);
			return browser;
		},
		client: (headers) => {
			const socket = new NodeWebSocket(`ws://127.0.0.1:${server.port}${clientLinkPath("script")}`, { headers });
			const client = clientHost(socket);
			browsers.push(client);
			return { host: client, socket };
		},
		as: (principal) => {
			const [down, up] = memoryLinkPair();
			server.host.accept(down, { principal }, TEST);
			const client = createHost({ onError: reportTo() });
			client.connect(up, { principal: SERVER }, TEST);
			void client.load([], TEST);
			browsers.push(client);
			return client;
		},
		http: (path, options = {}) =>
			http(server.port, path, { ...options, headers: { Cookie: ownerOf().cookie, ...options.headers } }),
		close: async () => {
			for (const browser of browsers) await browser.close(TEST).catch(() => {});
			await server.close();
			rmSync(root, { recursive: true, force: true });
		},
	};
}

/**
 * `type(params)` held on `host`, live, with `members` granted: rejects `forbidden` (releasing it) when the host's
 * principal is not granted one of them, and with the error when the reference ends or fails broken.
 */
export async function holdWith<C extends Contract, const M extends keyof Ref<C>>(
	host: Pick<Host, "hold">,
	type: C,
	params: ParamsOf<C>,
	...members: M[]
): Promise<With<Ref<C>, M>> {
	const ref = host.hold(type, params, TEST);
	await whenLive(ref);
	return granting(ref, members);
}

/**
 * `holdWith` for an older contract version: fails, naming the state, when the reference does not bind (a version the
 * provider does not accept is left `failed { waiting }` with `contract_mismatch`, where `holdWith` would wait).
 */
export async function boundWith<C extends Contract, const M extends keyof Ref<C>>(
	host: Pick<Host, "hold">,
	type: C,
	params: ParamsOf<C>,
	...members: M[]
): Promise<With<Ref<C>, M>> {
	return granting(await bound(host.hold(type, params, TEST)), members);
}

/** `ref` once live; fails, naming the state, when it fails instead (`contract_mismatch`, say). */
export async function bound<R extends HeldRef>(ref: R): Promise<R> {
	const state = await until(ref.state, (value) => value.kind === "live" || value.kind === "failed");
	assert.equal(state.kind, "live", `not bound: ${JSON.stringify(state)}`);
	return ref;
}

/** A live `ref` with `members` granted; rejects `forbidden` (releasing it) without one of them. */
function granting<C extends Contract, M extends keyof Ref<C>>(ref: Ref<C>, members: readonly M[]): With<Ref<C>, M> {
	try {
		// A remote reference has `granted`; the type of a generic contract's reference cannot say so.
		return expectGranted(ref as Ref<C> & { readonly granted: ReadonlySet<string> }, ...members);
	} catch (error) {
		ref.release();
		throw error;
	}
}

/**
 * A stub's in-memory state member (v1's `self.state`): the member itself plus `replace`/`change` for the test to drive
 * it. The context arguments are kept for the tests' call shape and unused.
 */
export type Cell<T> = {
	readonly value: T;
	replace(ctx: unknown, value: T): void;
	change(ctx: unknown, fn: (draft: T) => void): void;
};

/** What a stub factory gets: its object's `self`, plus `state` for in-memory state members. */
export type StubSelf = Self & {
	state<T>(initial: T): Cell<T>;
};

/**
 * A stub factory: `(params, principal, self)` returning its members, flat, as v1 factories did. Methods may return
 * nothing; cells come from `self.state`.
 */
export type StubFactory = (params: never, principal: P2Principal, self: StubSelf) => Record<string, unknown>;

/** What a stub of a contract with ticks grants: the tick names, or the tick names for a principal. */
export type StubGrants = readonly string[] | ((principal: P2Principal) => readonly string[]);

/**
 * A stub is a contract plus its members, or a factory of them; for a contract with ticks, also the ticks its admission
 * grants (the stub implements the members they give, and its plain members).
 */
export type Stub = readonly [Contract, Record<string, unknown> | StubFactory, StubGrants?];

const CELL = Symbol("p2.test-cell");

/** `self` with `state`: each cell is a writable exposed through a derive (state members must be JSON watchables). */
function stubSelf(self: Self): StubSelf {
	const state = <T>(initial: T): Cell<T> => {
		const writable = self.writable(initial);
		const member = self.derive([writable], ([value]) => value as never);
		return {
			[CELL]: member,
			get value() {
				return writable.value;
			},
			replace: (_ctx, value) => writable.set(value),
			change: (_ctx, fn) => {
				const draft = structuredClone(writable.value);
				fn(draft);
				writable.set(draft);
			},
		} as Cell<T>;
	};
	// Self's methods use its private fields: they are called on the object itself.
	return new Proxy(self, {
		get: (target, key) => {
			if (key === "state") return state;
			const value: unknown = Reflect.get(target, key, target);
			return typeof value === "function" ? value.bind(target) : value;
		},
	}) as StubSelf;
}

/**
 * A stub's members as Chord takes them: cells as their members (granted ones as builders), methods answering `null`
 * for nothing.
 */
function members(flat: Record<string, unknown>, granted: ReadonlySet<string> = new Set()): Record<string, unknown> {
	return Object.fromEntries(
		Object.entries(flat).map(([name, value]) => {
			if (value && typeof value === "object" && CELL in value) {
				const member = (value as { [CELL]: unknown })[CELL];
				return [name, granted.has(name) ? () => member : member];
			}
			if (typeof value === "function")
				return [
					name,
					async (...args: unknown[]) => (await (value as (...args: unknown[]) => unknown)(...args)) ?? null,
				];
			return [name, value];
		}),
	);
}

/** Serves `stub` on `host`: a local type's factory gets `(params, self)`, a remote one's `(params, principal, self)`. */
function serveStub(host: FacetHost, [type, value, grants]: Stub): void {
	const factory: StubFactory = typeof value === "function" ? value : () => value;
	const remote = (type as { readonly kind?: string }).kind === "remote";
	// The stub's contract is any contract: its factory is checked by the test's behaviour, not by its types.
	const serve = host.serve as unknown as (
		type: Contract,
		factory: (...args: never[]) => unknown,
		options?: { admit: (params: never, principal: P2Principal) => unknown },
	) => void;
	const granted = (principal: P2Principal) => (typeof grants === "function" ? grants(principal) : (grants ?? []));
	if (!remote) serve(type, (params: never, self: Self) => members(factory(params, HOST, stubSelf(self))));
	else if (grants === undefined)
		serve(type, (params: never, principal: P2Principal, self: Self) =>
			members(factory(params, principal, stubSelf(self))),
		);
	else
		serve(
			type,
			(params: never, principal: P2Principal, admitted: { readonly granted: ReadonlySet<string> }, self: Self) =>
				members(factory(params, principal, stubSelf(self)), admitted.granted),
			{ admit: (_params, principal) => constant(allow({ granted: [...granted(principal)] })) },
		);
}

/** A facet that serves single-native registry `registry` and contributes `value` (a stub for a plugin's native). */
export function nativeFacet<V>(registry: Registry<V, V | undefined>, value: V): Facet {
	return defineFacet((host, self) => {
		serveNative(host, registry);
		self.contribute(registry, value);
	});
}

/** A test server's workers: none run, and none can be controlled. */
const NO_WORKERS: SessionWorkerControl = {
	generation: () => 0,
	running: () => [],
	relocate: async () => {
		throw new Error("no workers in a test host");
	},
	pause: async () => {
		throw new Error("no workers in a test host");
	},
	retry: async () => ({ running: false, generation: 0, error: "no workers in a test host" }),
	resume: async () => {},
	stop: async () => {},
	suspend: async () => {},
	subscribe: () => () => {},
	observe: () => ({ value: {}, detach: () => {} }),
};

/** The image processor of test workers: one that is asked to prepare an image fails the test. */
export const NO_IMAGES: ImageProcessor = {
	prepare: async () => {
		throw new Error("no image processor in this test worker");
	},
};

/**
 * A worker host's natives for a bare test host (`kind: "worker"`): the session's Harness (`harnessOf`) and the worker
 * process (`workerOf`). Unset parts are inert: no location moves, liveness counts nothing, roots run on `TEST`.
 */
export function workerFacet(parts: {
	readonly harness: HarnessParts;
	readonly worker?: Partial<WorkerParts>;
	/** The host the worker's roots run on (`WorkerParts.root`); none: roots are refused. */
	readonly host?: () => Host;
}): Facet {
	return defineFacet((host, self) => {
		serveNative(host, HarnessNative);
		serveNative(host, WorkerProcess);
		host.serve(HarnessHost, () => ({}));
		self.contribute(HarnessNative, parts.harness);
		self.contribute(WorkerProcess, {
			init: {} as WorkerParts["init"],
			liveness: new Liveness(),
			location: new SessionLocation({ cwd: "/", env: null }),
			root: (fn, context) => {
				if (!parts.host) throw new Error("no root in this test worker");
				return parts.host().root(fn, context);
			},
			copyFilesTo: async () => {
				throw new Error("no files in this test worker");
			},
			images: NO_IMAGES,
			...parts.worker,
		});
	});
}

export type TestHost = {
	readonly host: Host;
	readonly errors: readonly unknown[];
	root<T>(fn: (ctx: Ctx) => T | Promise<T>, options?: { readonly principal?: P2Principal }): Promise<T>;
	/** A memory-linked client whose principal is stamped by the bare host, just as by the server. */
	client(principal: P2Principal): Host;
	/** `client`, once it loaded `facets` (TUI facets, say). */
	clientWith(principal: P2Principal, facets: readonly PluginFacet<P2Principal>[]): Promise<Host>;
	/** Reloads the host with `facets` in place of the loaded ones (the same base and stubs); rejects a failed plugin. */
	reload(facets: readonly Facet[]): Promise<void>;
	close(): Promise<void>;
};

/**
 * One or more facets without processes, HTTP, SQLite or a provider, on a host at `address` (the server by default)
 * with the base registries of its kind. Install only the stubs these facets need. `principal`: whom `root` acts as.
 */
export async function testHost(options: {
	readonly address?: Address;
	readonly kind?: "server" | "worker";
	readonly principal?: P2Principal;
	readonly facets: readonly Facet[];
	readonly stubs?: readonly Stub[];
	/** Runs before `load`: routes (`host.route`) are declared there. */
	readonly beforeLoad?: (host: Host) => void;
	/** The server's natives (a server host): no workers and no resource options unless given. */
	readonly server?: Partial<ServerParts>;
}): Promise<TestHost> {
	const errors: unknown[] = [];
	const clients: Host[] = [];
	const worker = options.kind === "worker";
	const host = createHost({
		address: options.address ?? Server(),
		principal: worker ? HOST : SERVER,
		onError: reportTo((error) => errors.push(error)),
	});
	const base = defineFacet((facet, self) => {
		if (worker) serveWorkerRegistries(facet);
		else {
			serveServerRegistries(facet);
			serveNative(facet, ServerNatives);
			self.contribute(ServerNatives, {
				resourceOptions: {},
				workers: NO_WORKERS,
				root: (fn, context) => host.root(fn, context),
				plugins: { root: "", reload: async () => ({ refused: "no plugins here", plugins: [], logs: [] }) },
				...options.server,
			});
		}
		for (const stub of options.stubs ?? []) serveStub(facet, stub);
	});
	options.beforeLoad?.(host);
	const plugins = (facets: readonly Facet[]) => [
		{ name: "@p2/test-base", facet: base },
		...facets.map((facet, index) => ({ name: `test-facet-${index}`, facet })),
	];
	try {
		const report = await host.load(plugins(options.facets), TEST);
		const failed = report.failed[0];
		if (failed) throw failed.error;
	} catch (error) {
		await host.close(TEST);
		throw error;
	}
	const connect = (principal: P2Principal): Host => {
		const [down, up] = memoryLinkPair();
		host.accept(down, { principal }, TEST);
		const client = createHost({ onError: reportTo((error) => errors.push(error)) });
		client.connect(up, { principal: worker ? HOST : SERVER }, TEST);
		clients.push(client);
		return client;
	};
	let closing: Promise<void> | undefined;
	return {
		host,
		errors,
		root: (fn, rootOptions) =>
			host.root(async (ctx) => fn(ctx), TEST, { principal: rootOptions?.principal ?? options.principal }),
		client: (principal) => {
			const client = connect(principal);
			void client.load([], TEST);
			return client;
		},
		clientWith: async (principal, facets) => {
			const client = connect(principal);
			const report = await client.load(facets, TEST);
			if (report.failed[0]) throw report.failed[0].error;
			return client;
		},
		reload: async (facets) => {
			const report = await host.reload(plugins(facets), TEST);
			if (report.failed[0]) throw report.failed[0].error;
		},
		close: () => {
			closing ??= (async () => {
				for (const client of clients) await client.close(TEST);
				await host.close(TEST);
			})();
			return closing;
		},
	};
}

/**
 * The waits under way in the running case (`settled`, `until`, `poll`): what each waits for and where it was made, and
 * what ends it. No wait has a deadline of its own: a deadline races the machine's speed (ERNDL-1412); the case's timeout
 * is the hang guard, and a case that timed out prints the waits it stopped in.
 */
const waits = new Map<() => string, AbortController>();

// Under the test runner (`node --test` runs each file with NODE_TEST_CONTEXT set).
if (process.env.NODE_TEST_CONTEXT !== undefined) {
	afterEach((context) => {
		// A hook after each case: its context is the case's, its signal aborted when the case timed out.
		const test = context as TestContext;
		const stopped = [...waits];
		waits.clear();
		if (!test.signal.aborted || stopped.length === 0) return;
		for (const [, end] of stopped) end.abort(new Error("the case ended"));
		console.error(`${test.name}: stopped waiting for:\n${stopped.map(([what]) => `  ${what()}`).join("\n")}`);
	});
}

/** Marks a wait under way, `what` saying what it waits for (with the line of its caller); the signal ends it. */
function waiting(what: () => string): { readonly signal: AbortSignal; readonly done: () => void } {
	// Frames: this function, the wait helper, its caller.
	const at = new Error().stack?.split("\n")[3]?.trim() ?? "";
	const describe = () => `${what()} (${at})`;
	const end = new AbortController();
	waits.set(describe, end);
	return { signal: end.signal, done: () => void waits.delete(describe) };
}

/** What `settled` and `until` follow: a state member, a derive, a registry value, a reference's state. */
export type Followed<T> = Watchable<T> | NativeWatchable<T>;

/** Resolves with a defined value after a quiet publication window, not after future/background work finishes.
 * Await the producing call/reference first; use `until` for an expected revision or asynchronous transition.
 */
export function settled<T>(source: Followed<T>, quietMs = 25): Promise<Exclude<T, undefined>> {
	const wait = waiting(() => "settled: a quiet window");
	return new Promise((resolve, reject) => {
		let stop: (() => void) | undefined;
		let quiet: ReturnType<typeof setTimeout> | undefined;
		wait.signal.addEventListener("abort", () => {
			clearTimeout(quiet);
			stop?.();
			reject(wait.signal.reason);
		});
		stop = follow(source, (value) => {
			clearTimeout(quiet);
			if (value === undefined) return;
			quiet = setTimeout(() => {
				wait.done();
				stop?.();
				resolve(value as Exclude<T, undefined>);
			}, quietMs);
		});
	});
}

/** Asserts a stable ChordError code rather than matching an implementation's error wording. */
export async function expectChord(promise: Promise<unknown>, code: ChordErrorCode): Promise<ChordError> {
	try {
		await promise;
	} catch (error) {
		assert(
			isChordError(error, code) || (error as { code?: unknown } | undefined)?.code === code,
			`expected ChordError ${code}, got ${String(error)}`,
		);
		return error as ChordError;
	}
	assert.fail(`expected ChordError ${code}, promise resolved`);
}

/**
 * The error of `ref`'s first failure or end, whatever its cause: a type nobody serves leaves a hold `failed { waiting }`
 * (it would bind once served), which `whenLive` keeps waiting through.
 */
export async function failureOf(ref: HeldRef): Promise<ChordError> {
	const state = await until(ref.state, (value) => value.kind === "failed" || value.kind === "ended");
	return (
		state.kind === "ended" ? state.error : state.kind === "failed" ? state.cause.error : undefined
	) as ChordError;
}

/** Resolves with the first value of `source` that satisfies `predicate` (following it meanwhile). */
export function until<T>(source: Followed<T>, predicate: (value: T) => boolean): Promise<T> {
	let last: T | undefined;
	const wait = waiting(() => `until; last value: ${JSON.stringify(last)?.slice(0, 500)}`);
	return new Promise((resolve, reject) => {
		let done = false;
		// `follow` may call at once, before `stop` exists.
		const stop = follow(source, (value) => {
			last = value;
			if (done || !predicate(value)) return;
			done = true;
			wait.done();
			queueMicrotask(() => stop());
			resolve(value);
		});
		wait.signal.addEventListener("abort", () => {
			stop();
			reject(wait.signal.reason);
		});
	});
}

/**
 * Resolves after `ms` when `predicate` held for no value of `source` meanwhile, else rejects with that value: a check that
 * something does not happen, for a window (a loaded machine can only make it pass more easily, never fail it).
 */
export function never<T>(source: Followed<T>, predicate: (value: T) => boolean, ms: number): Promise<void> {
	return new Promise((resolve, reject) => {
		const window = setTimeout(() => {
			stop();
			resolve();
		}, ms);
		// `follow` may call at once, before `stop` exists.
		const stop = follow(source, (value) => {
			if (!predicate(value)) return;
			clearTimeout(window);
			queueMicrotask(() => stop());
			reject(new Error(`happened: ${JSON.stringify(value)?.slice(0, 500)}`));
		});
	});
}

/** Resolves once `check` holds, tried every 25 ms; `what` names it if the case times out meanwhile. */
export async function poll(check: () => boolean | Promise<boolean>, what = "condition"): Promise<void> {
	const wait = waiting(() => `poll: ${what}`);
	try {
		while (!(await check())) {
			wait.signal.throwIfAborted();
			await new Promise((resolve) => setTimeout(resolve, 25));
		}
	} finally {
		wait.done();
	}
}

/** A file index's (or cache's) answer for `args` once its search walked the whole directory. */
export async function searched<Result extends { complete: boolean }, Context>(
	index: { complete(args: { query: string; limit?: number }, context: Context): Promise<Result> },
	args: { query: string; limit?: number },
	context: Context,
): Promise<Result> {
	let result = await index.complete(args, context);
	await poll(
		async () => {
			result = await index.complete(args, context);
			return result.complete;
		},
		`the search for ${JSON.stringify(args.query)} completes`,
	);
	return result;
}

export type HttpResult = {
	status: number;
	headers: Record<string, string | string[] | undefined>;
	body: string;
	/** The body as sent, for binary responses. */
	bytes: Buffer;
};
export type HttpOptions = { method?: string; headers?: Record<string, string>; body?: string | Buffer };

/** An HTTP request to the fixture's server (any Host, cookie and body). */
export function http(port: number, path: string, options: HttpOptions = {}): Promise<HttpResult> {
	return new Promise((resolve, reject) => {
		const req = request(
			{ host: "127.0.0.1", port, path, method: options.method ?? "GET", headers: options.headers },
			(response) => {
				const chunks: Buffer[] = [];
				response.on("data", (chunk: Buffer) => chunks.push(chunk));
				response.on("end", () => {
					const bytes = Buffer.concat(chunks);
					resolve({
						status: response.statusCode ?? 0,
						headers: response.headers,
						body: bytes.toString("utf8"),
						bytes,
					});
				});
			},
		);
		req.on("error", reject);
		req.end(options.body);
	});
}

/** What the app page loads now (the web surface's): its base hash, base script, combined plugins file, stylesheets. */
export type WebAssets = {
	readonly base: string;
	readonly script: string;
	readonly plugins: string;
	readonly styles: readonly string[];
};

/** What the app page at `/` loads now, as `headers` (a cookie or tunnel Host) may read it. */
export async function webAssets(port: number, headers: Record<string, string> = {}): Promise<WebAssets> {
	const response = await http(port, "/", { headers });
	assert.equal(response.status, 200, response.body);
	const base = /data-web-version="([0-9a-f]+)"/.exec(response.body)?.[1];
	const scripts = [...response.body.matchAll(/<script (?:defer|type="module") src="([^"]+)"/g)].map(([, src]) => src!);
	const styles = [...response.body.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(([, href]) => href!);
	const plugins = scripts.find((src) => src.includes("/plugins."));
	const script = scripts.find((src) => src.includes("/base."));
	assert(base && plugins && script, response.body);
	return { base, script, plugins, styles };
}
