// A sessions server for built-in plugins' tests (the sessions plugin's own wrap it with its server facet as a module,
// `plugins/sessions/test/sessions.ts`): the sessions plugin's server facet, built as a Pi builds it, beside the things
// plugin's on a kind server's host (`kindServerOn`), with the base's `ServerRuntime` and `WorkerRunners` as a test sets
// them: each session's current worker (what the report fence compares with), a work root of the test's own, a runner
// keeping what a test says it keeps and recording each removal, and the starts the start pass asks (its holds of
// `SessionStart`, recorded instead of routed: this tier has no session workers); a test's stand-ins for other objects
// a session's worker serves, held through the server's roots (`WorkerStandIn`).

import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type Context,
	type Ctx,
	contribute,
	defineFacet,
	type FolderPath,
	type Host,
	type PiRoamPrincipal,
	type PluginFacet,
	type Reference,
	type SessionId,
	sessionOf,
	type ThingId,
	type ThingKind,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	OneThing,
	ServerRuntime,
	type WorkerRunner,
	WorkerRunners,
	WorkerRunnerWraps,
} from "@earendil-works/pi-roam/v1/server";
import { AgentKind, type AgentThingId, SessionStart, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	builtInPlugin,
	ids,
	type KindServer,
	pluginFacet,
	serveConfigFiles,
	standInConfig,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import fauxServer from "../src/api/v1/testing/faux-model-provider/server.ts";
import type { ThingsHost } from "../src/api/v1/testing/things-host.ts";
import { usedRunner } from "../src/server.ts";
import { BOXES } from "./test-machine.ts";
import { BY, kindServerOn } from "./things/kind-server.ts";
import type { Recording } from "./things/world.ts";

/** The environments plugin's name as `pluginFacet` names it: its folder's. */
const ENVIRONMENTS = "environments";

/** The environments plugin and a second machine kind (`test.box`): This device in Pi, boxes people make. */
export async function withMachines(context: Context): Promise<readonly PluginFacet<PiRoamPrincipal>[]> {
	return [await pluginFacet(builtInPlugin(ENVIRONMENTS), "server", context), BOXES];
}

/** Auth, Providers and the test model provider (`testModelProvider`): models a session's agents are offered. */
export async function withModels(context: Context): Promise<readonly PluginFacet<PiRoamPrincipal>[]> {
	return [
		await pluginFacet(builtInPlugin("auth"), "server", context),
		await pluginFacet(builtInPlugin("providers"), "server", context),
		{ name: "pi.test-model-provider", facet: fauxServer },
	];
}

/** A session defaults thing's input presetting nothing (shared sessions). */
export const NO_PRESET = { defaults: { model: null, location: null, shared: true, opensWith: null } } as const;

/** The sessions plugin's folder (its worker facet's root). */
const ROOT = builtInPlugin("sessions");

/**
 * A runner as a test drives it: what it keeps, every removal asked (`attempts`) and those done (`removed`), a removal
 * that fails while `failing` names it.
 */
export type TestRunner = WorkerRunner & {
	readonly kept: Set<SessionId>;
	readonly attempts: SessionId[];
	readonly removed: SessionId[];
	readonly failing: Set<SessionId>;
};

/**
 * What a test answers for a hold of a contract a session's worker serves (by the contract's name and the session the
 * hold names), as the server's roots hold it: the object the hold gives, or `undefined` for the host's own (this tier
 * has no workers: a broker's `SessionControl`, a stand-in recording its calls).
 */
export type WorkerStandIn = (contract: string, session: SessionId) => unknown;

/** A test's sessions server: the kind server, and the base's parts a test sets. */
export type SessionsServer = {
	readonly n: KindServer<typeof AgentKind> & { readonly world: ThingsHost };
	/** Each session's current worker's incarnation, as the base records it. */
	readonly current: Map<SessionId, string>;
	/** The sessions the start pass started, in order. */
	readonly starts: SessionId[];
	/** The most starts the start pass had under way at once. */
	readonly mostAtOnce: () => number;
	/** Holds every start from now until the returned function lets them all answer. */
	holdStarts(): () => void;
	/** The runners made so far, the current one last (a reload of the base's facet makes new ones, a staged one too). */
	readonly runners: readonly TestRunner[];
	/** Renews the base's facet: its runner is withdrawn and a new one appears, as after a reload of the runner plugin. */
	newRunner(): Promise<void>;
	/** The sessions every runner so far removed the data of, in order. */
	removed(): SessionId[];
	/** This device's home (the server option's stand-in), in the test's own folder. */
	readonly home: FolderPath;
	/**
	 * A real folder on This device for a location named `name` (`"/a"`, `"/work/p3"`), made in the test's own folder:
	 * its full path, as the machine spells it, so a write that places it stores it unchanged.
	 */
	folder(name: string): Promise<FolderPath>;
	/** Makes session `name` below `parent` (Pi by default) as server code with `input`, its `made` run; its id. */
	session(name: string, input?: object, parent?: WorkspaceId): Promise<SessionId>;
	/** Session `session`'s agent thing. */
	agentOf(session: SessionId): Promise<AgentThingId>;
	close(): Promise<void>;
};

/** A runner that keeps `kept` and records removals (see `TestRunner`). */
export function testRunner(kept: Iterable<SessionId> = []): TestRunner {
	const runner: TestRunner = {
		kept: new Set(kept),
		attempts: [],
		removed: [],
		failing: new Set(),
		start: () => Promise.reject(new Error("test runner: the start pass starts through SessionStart here")),
		stop: async () => {},
		retry: () => {},
		remove: async (id) => {
			runner.attempts.push(id);
			if (runner.failing.has(id)) throw new Error(`test runner: ${id} can't be removed`);
			runner.removed.push(id);
			runner.kept.delete(id);
		},
		stored: async () => [...runner.kept],
		state: () => ({}),
		pids: () => [],
		reload: async () => ({ hosts: [] }),
	};
	return runner;
}

/**
 * Starts the sessions plugin's server facet (`sessions`, its built facet by default) on a test host (see the file's
 * head), `beside` loaded too, recording telemetry as `telemetry` says (a bench's memory and timing passes: none), the
 * server's holds of a worker's objects answered by `workers` where it gives one.
 */
export async function sessionsServer(
	context: Context,
	beside: readonly PluginFacet<PiRoamPrincipal>[] = [],
	telemetry: Recording = "recorded",
	sessions?: PluginFacet<PiRoamPrincipal>,
	workers?: WorkerStandIn,
): Promise<SessionsServer> {
	const facet = sessions ?? (await pluginFacet(ROOT, "server", context));
	// The test's own folder: This device's home and Pi's data directory inside (a real path, as the server's are).
	const own = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-sessions-")));
	const home = ids.folder(join(own, "home"));
	await mkdir(home);
	const current = new Map<SessionId, string>();
	const starts: SessionId[] = [];
	let held: Promise<void> | undefined;
	let underWay = 0;
	let most = 0;
	/** A start the start pass asks (its hold of `SessionStart`), recorded, answering at once (or once `held` is). */
	const start = async (session: SessionId) => {
		starts.push(session);
		most = Math.max(most, ++underWay);
		try {
			await held;
		} finally {
			underWay--;
		}
		return {};
	};
	// The server's host as the base's is (the providers plugin holds through it), but `SessionStart` recorded in its
	// roots instead of routed (this tier has no workers): every other hold of a root goes to the test's host (a choice's
	// check holds `SessionModels` as the server).
	let real: Host<PiRoamPrincipal> | undefined;
	const root = async <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>, ctx: Context) =>
		(await hostOf.promise).root(
			(inner) =>
				fn(
					new Proxy(inner, {
						get: (target, name) => {
							if (name !== "get") {
								const value = Reflect.get(target, name, target);
								return typeof value === "function" ? value.bind(target) : value;
							}
							// By name: the built sessions plugin holds its own copy of the contract.
							return (type: { readonly name?: string }, params: { session: SessionId }, ...rest: unknown[]) => {
								if (type.name === SessionStart.name) return start(params.session);
								const standIn = type.name === undefined ? undefined : workers?.(type.name, params.session);
								if (standIn !== undefined) return Promise.resolve(standIn);
								return (target.get as (...args: unknown[]) => unknown)(type, params, ...rest);
							};
						},
					}),
				),
			ctx,
		);
	const recording = new Proxy({} as Host<PiRoamPrincipal>, {
		get: (_target, name) => {
			if (name === "root") return root;
			const value = Reflect.get(real!, name, real);
			return typeof value === "function" ? value.bind(real) : value;
		},
	});
	const runners: TestRunner[] = [];
	// The runner the route would use, as the base composes it (the wraps over the one runner), on the test's host once
	// it is there (the start pass asks for it as the host loads).
	const hostOf = Promise.withResolvers<Host<PiRoamPrincipal>>();
	let used: ReturnType<typeof usedRunner> | undefined;
	const runner = async (ctx: Context) => {
		used ??= usedRunner(await hostOf.promise, context);
		return used.now(ctx);
	};
	const base: PluginFacet<PiRoamPrincipal> = {
		name: "pi.server",
		facet: defineFacet((facet) => {
			serveConfigFiles(facet);
			facet.serve(ServerRuntime, {
				// What the sessions, things, environments and providers plugins read of it: the machine, This device's home,
				// Pi's data, state and cache directories, the current workers, and the host the start pass starts workers through
				// (recording them).
				compose: () =>
					({
						machine: { user: "ann", hostname: "test" },
						config: standInConfig(),
						home,
						dataDir: join(own, "data"),
						stateDir: join(own, "state"),
						cacheDir: join(own, "cache"),
						// No live model catalog: the shipped models.
						modelCatalogOrigin: null,
						currentWorker: (session: SessionId) => current.get(session),
						runner,
						host: recording,
					}) as unknown as ServerRuntime,
			});
			facet.serve(WorkerRunners, { compose: (table) => table[0]?.value });
			facet.serve(WorkerRunnerWraps, { compose: (table) => table.map(({ value }) => value) });
			contribute(facet, "test.runner", (self) => {
				const runner = testRunner(runners.at(-1)?.kept);
				runners.push(runner);
				self.contribute(WorkerRunners, runner);
			});
		}),
	};
	// Sessions contributes to files (`PlaceFolders`): a real Pi always has files with sessions.
	const files = await pluginFacet(builtInPlugin("files"), "server", context);
	const n = await kindServerOn(
		{ name: facet.name, root: ROOT, server: facet.facet },
		AgentKind,
		context,
		[base, files, ...beside],
		telemetry,
	);
	real = n.host;
	hostOf.resolve(n.host);
	// With the environments plugin, This device is seeded in Pi as it starts: the cases make sessions there at once.
	if (beside.some(({ name }) => name === ENVIRONMENTS)) {
		const device = await n.host.get(OneThing, { kind: ThisDevice.name }, context);
		await until(device.thing, (id) => id !== "", within("This device", context));
	}
	const agentOf = (session: SessionId) => agentThingOf(n.host, session, context);
	return {
		n,
		current,
		starts,
		mostAtOnce: () => most,
		holdStarts: () => {
			const release = Promise.withResolvers<void>();
			held = release.promise;
			return () => {
				held = undefined;
				release.resolve();
			};
		},
		runners,
		newRunner: () => n.world.reload("pi.server", context),
		removed: () => runners.flatMap((runner) => runner.removed),
		home,
		folder: async (name) => {
			const folder = join(own, "folders", name);
			await mkdir(folder, { recursive: true });
			return ids.folder(folder);
		},
		session: async (name, input = {}, parent = n.pi) => {
			const session = sessionOf(
				await n.things.makeWorkspace(
					{ kind: SessionWorkspace.name, workspace: parent, name, input, by: BY },
					context,
				),
			);
			// Its agent thing's `made` run (until then it can't be archived), as a session is once its maker sees it.
			const agentThing = await agentOf(session);
			await until(
				n.things.madePending,
				(pending) => !pending.some(({ thing }) => thing === agentThing),
				within(`session ${name}'s made`, context),
			);
			return session;
		},
		agentOf,
		close: async () => {
			try {
				await n.close();
			} finally {
				await rm(own, { recursive: true, force: true });
			}
		},
	};
}

/** Runs `fn` as session `session`'s worker on `s`'s host. */
export function asWorker<T>(
	s: SessionsServer,
	session: SessionId,
	fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	context: Context,
): Promise<T> {
	return s.n.host.root(fn, context, { principal: { kind: "worker", session } });
}

/** Runs `fn` as `principal` holding workspace `workspace`'s `Workspace` on `s`'s host. */
export function onWorkspace<T>(
	s: SessionsServer,
	principal: PiRoamPrincipal,
	workspace: WorkspaceId,
	fn: (ref: Reference<typeof Workspace>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	context: Context,
): Promise<T> {
	return s.n.host.root(
		async (ctx) => fn(await ctx.get(Workspace, { workspace }, { readyTimeout: 500 }), ctx),
		context,
		{ principal },
	);
}

/** Which of the `Workspace`'s methods for making, moving, renaming, hiding and sharing `ref` has, in that order. */
export function workspaceMethods(ref: Reference<typeof Workspace>): readonly string[] {
	return (["makeThing", "moveThing", "removeThing", "setName", "renameThing", "hideThing", "setRole"] as const).filter(
		(name) => ref[name] !== undefined,
	);
}

/** The ticks and members `principal` is granted on thing `thing` of `Kind` held at `workspace`, sorted. */
export function grantedOn(
	s: SessionsServer,
	principal: PiRoamPrincipal,
	workspace: WorkspaceId,
	Kind: ThingKind,
	thing: ThingId,
	context: Context,
): Promise<string[]> {
	return s.n.host.root(
		async (ctx) => {
			const ref = await ctx.get(Kind.contract, { workspace, thing }, { readyTimeout: 500 });
			try {
				return [...ref.granted].sort();
			} finally {
				ref.release();
			}
		},
		context,
		{ principal },
	);
}

/**
 * Runs `fn` with session `session`'s agent thing held as the session's agents (its worker) on `host` (a test server's
 * or a kind server's): what the agents may do to their session (choose models and locations, spawn, archive and
 * switch conversations), checked as for them.
 */
export async function asAgents<T>(
	host: Host<PiRoamPrincipal>,
	session: SessionId,
	fn: (agent: Reference<(typeof AgentKind)["contract"]>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	context: Context,
): Promise<T> {
	const thing = await agentThingOf(host, session, context);
	return host.root(
		async (ctx) => {
			const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
			try {
				return await fn(agent, ctx);
			} finally {
				agent.release();
			}
		},
		context,
		{ principal: { kind: "worker", session } },
	);
}

/**
 * Session `session`'s agent thing on `host` (a test server's or a kind server's): the agent kind's thing living there,
 * made in the session's own make.
 */
export async function agentThingOf(
	host: Host<PiRoamPrincipal>,
	session: SessionId,
	context: Context,
): Promise<AgentThingId> {
	const places = await (await thingsStore(host, context)).placesIn(session, context);
	// Every session's make makes its agent thing (sessions.md); a thing of the agent kind is an agent thing.
	return places.find(({ kind }) => kind === AgentKind.name)!.thing as AgentThingId;
}
