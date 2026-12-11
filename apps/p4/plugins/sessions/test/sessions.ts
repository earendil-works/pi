// The sessions plugin's tests' server: its server facet beside the things plugin's on the things plugin's test host
// (`kindServer`), with the base's `ServerRuntime` and `WorkerRunners` as a test sets them: each session's current
// worker (what the report fence compares with), whether its worker runs (what `followWorker` tells), a work root of the test's own, a runner keeping what a test says it
// keeps and recording each removal, and the starts the start pass asks (its holds of `SessionStart`, recorded instead
// of routed: this tier has no session workers).

import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Context,
	type Ctx,
	contribute,
	defineFacet,
	type FolderPath,
	type FollowAttach,
	type FollowObserver,
	type Host,
	type P4Principal,
	type PluginFacet,
	type Reference,
	type SessionId,
	sessionOf,
	type ThingId,
	type ThingKind,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import {
	OneThing,
	ServerRuntime,
	type WorkerRunner,
	WorkerRunners,
	WorkerRunnerWraps,
} from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import fauxServer from "../../../src/api/v1/testing/faux-model-provider/server.ts";
import { usedRunner } from "../../../src/server.ts";
import { BY, type KindServer, kindServer } from "../../../test/things/kind-server.ts";
import type { Recording } from "../../../test/things/world.ts";
import { within } from "../../../test/until.ts";
import environmentsServer from "../../environments/server.ts";
import { BOXES } from "../../environments/test/test-machine.ts";
import providersServer from "../../providers/server.ts";
import { AgentKind, type AgentThingId, SessionStart, SessionWorkspace } from "../contract.ts";
import sessionsFacet from "../server.ts";
import { AgentStore } from "../store.ts";

/** The environments plugin and a second machine kind (`test.box`): This device in Pi, boxes people make. */
export const WITH_MACHINES: readonly PluginFacet<P4Principal>[] = [
	{ name: "pi.environments", facet: environmentsServer },
	BOXES,
];

/** The providers plugin and the test model provider (`testModelProvider`): models a session's agents are offered. */
export const WITH_MODELS: readonly PluginFacet<P4Principal>[] = [
	{ name: "pi.providers", facet: providersServer },
	{ name: "pi.test-model-provider", facet: fauxServer },
];

/** A session defaults thing's input presetting nothing (shared sessions). */
export const NO_PRESET = { defaults: { model: null, location: null, shared: true, opensWith: null } } as const;

/** The sessions plugin's name. */
export const SESSIONS = "pi.sessions";

/** The sessions plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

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

/** A test's sessions server: the kind server, and the base's parts a test sets. */
export type SessionsServer = {
	readonly n: KindServer<typeof AgentKind>;
	readonly store: Reference<typeof AgentStore>;
	/** Each session's current worker's incarnation, as the base records it. */
	readonly current: Map<SessionId, string>;
	/** Says whether session `session`'s worker runs now, to the followers of `ServerRuntime.followWorker`. */
	running(session: SessionId, running: boolean): void;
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
 * Starts the sessions plugin's server facet on a test host (see the file's head), `beside` loaded too, recording
 * telemetry as `telemetry` says (a bench's memory and timing passes: none).
 */
export async function sessionsServer(
	context: Context,
	beside: readonly PluginFacet<P4Principal>[] = [],
	telemetry: Recording = "recorded",
): Promise<SessionsServer> {
	// The test's own folder: This device's home and Pi's data directory inside (a real path, as the server's are).
	const own = await realpath(await mkdtemp(join(tmpdir(), "p4-sessions-")));
	const home = ids.folder(join(own, "home"));
	await mkdir(home);
	const current = new Map<SessionId, string>();
	const runs = new Map<SessionId, { running: boolean; observers: Set<FollowObserver<unknown>> }>();
	const runOf = (session: SessionId) => {
		let run = runs.get(session);
		if (run === undefined) {
			run = { running: false, observers: new Set() };
			runs.set(session, run);
		}
		return run;
	};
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
	let real: Host<P4Principal> | undefined;
	const root = async <T>(fn: (ctx: Ctx<P4Principal>) => Promise<T>, ctx: Context) =>
		(await hostOf.promise).root(
			(inner) =>
				fn(
					new Proxy(inner, {
						get: (target, name) => {
							if (name !== "get") {
								const value = Reflect.get(target, name, target);
								return typeof value === "function" ? value.bind(target) : value;
							}
							return (type: unknown, params: { session: SessionId }, ...rest: unknown[]) =>
								type === SessionStart
									? start(params.session)
									: (target.get as (...args: unknown[]) => unknown)(type, params, ...rest);
						},
					}),
				),
			ctx,
		);
	const recording = new Proxy({} as Host<P4Principal>, {
		get: (_target, name) => {
			if (name === "root") return root;
			const value = Reflect.get(real!, name, real);
			return typeof value === "function" ? value.bind(real) : value;
		},
	});
	const runners: TestRunner[] = [];
	// The runner the route would use, as the base composes it (the wraps over the one runner), on the test's host once
	// it is there (the start pass asks for it as the host loads).
	const hostOf = Promise.withResolvers<Host<P4Principal>>();
	let used: ReturnType<typeof usedRunner> | undefined;
	const runner = async (ctx: Context) => {
		used ??= usedRunner(await hostOf.promise, context);
		return used.now(ctx);
	};
	const base: PluginFacet<P4Principal> = {
		name: "pi.server",
		facet: defineFacet((facet) => {
			facet.serve(ServerRuntime, {
				// What the sessions, things and environments plugins read of it: the machine, This device's home and Pi's
				// data directory, the current workers, and the host the start pass starts workers through (recording them).
				compose: () =>
					({
						machine: { user: "ann", hostname: "test" },
						home,
						dataDir: join(own, "data"),
						currentWorker: (session: SessionId) => current.get(session),
						followWorker:
							(session: SessionId): FollowAttach<boolean> =>
							async (observer) => {
								const run = runOf(session);
								run.observers.add(observer);
								return { value: run.running, detach: () => void run.observers.delete(observer) };
							},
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
	const n = await kindServer(
		{ name: SESSIONS, root: ROOT, server: sessionsFacet },
		AgentKind,
		context,
		[base, ...beside],
		telemetry,
	);
	real = n.host;
	hostOf.resolve(n.host);
	// With the environments plugin, This device is seeded in Pi as it starts: the cases make sessions there at once.
	if (beside.some(({ name }) => name === "pi.environments")) {
		const device = await n.host.get(OneThing, { kind: ThisDevice.name }, context);
		await until(device.thing, (id) => id !== "", within("This device", context));
	}
	const store = await n.host.get(AgentStore, {}, context);
	return {
		n,
		store,
		current,
		running: (session, running) => {
			const run = runOf(session);
			run.running = running;
			for (const observer of run.observers) {
				observer.advance({ kind: "value", value: running, ops: [["r", running]], retired: false }, context);
			}
		},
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
		session: async (name, input = {}, parent = n.pi) => {
			const session = sessionOf(
				await n.things.makeWorkspace(
					{ kind: SessionWorkspace.name, workspace: parent, name, input, by: BY },
					context,
				),
			);
			// Its agent thing's `made` run (until then it can't be archived), as a session is once its maker sees it.
			const agentThing = (await store.agents.ofSession.page({ session }, 1, context)).items[0]?.agentThing;
			await until(
				n.things.madePending,
				(pending) => !pending.some(({ thing }) => thing === agentThing),
				within(`session ${name}'s made`, context),
			);
			return session;
		},
		agentOf: async (session) => (await store.agents.ofSession.page({ session }, 1, context)).items[0]!.agentThing,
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
	fn: (ctx: Ctx<P4Principal>) => Promise<T>,
	context: Context,
): Promise<T> {
	return s.n.host.root(fn, context, { principal: { kind: "worker", session } });
}

/** Runs `fn` as `principal` holding workspace `workspace`'s `Workspace` on `s`'s host. */
export function onWorkspace<T>(
	s: SessionsServer,
	principal: P4Principal,
	workspace: WorkspaceId,
	fn: (ref: Reference<typeof Workspace>, ctx: Ctx<P4Principal>) => Promise<T>,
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
	principal: P4Principal,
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
