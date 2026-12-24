// The server's bootstrap (`src/server.ts`) apart from its workers' processes: the base's registries (`LinkOpened` calls
// every plugin's hook on its own and its disposer keeps no request, `ServerCommands` keeps a name's first command and
// reports a second), the order of its close (the data directory's socket, its lock, last, after the store), its answers
// on that socket (the control plugin's `apply`, an unknown command, a command while it starts), a failed plugin of the
// user's root reported, the runner it uses (the one runner, a second reported and not used, the wraps composed over it
// once) and the route's start of a worker (while no runner is contributed; a refused start told on the runner's own
// object). A page with no sign-in's scripts follow an apply (the rest: `test/page-head-scripts.test.ts`).
// Each case closes its server, changes its facets or applies. Keep just the plugins it exercises, except for the
// check that none of the old routes is served. Runner cases use real worker processes with a shared compile cache.

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, it, mock, type TestContext } from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import { createHost, type HostError, type Link, memoryLinkPair, openStore, sqliteBackend } from "@earendil-works/chord";
import { type Context, BACKGROUND_CONTEXT as context, withAbortSignal } from "@earendil-works/chord/context";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import { contribute, defineFacet, type PiRoamPrincipal, Session, until, WebScripts } from "@earendil-works/pi-roam/v1";
import {
	type HttpRequest,
	LinkOpened,
	type LinkOpenedHook,
	ServerCommands,
	type ServerRuntime,
	type StartedWorker,
	type WorkerRunner,
	WorkerRunners,
	WorkerRunnerWraps,
} from "@earendil-works/pi-roam/v1/server";
import { ids, type TestServerOptions, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { PLUGINS } from "../src/install.ts";
import { exchange, serverSocket } from "../src/local-socket.ts";
import { type RunningServer, serverCoreFacet, startWorker, usedRunner } from "../src/server.ts";
import {
	ANN,
	constantContract,
	constantPlugin,
	type Facets,
	held,
	manifestOf,
	onlyBuiltIns,
	pageHtml,
	scriptPlugin,
	starting,
	written,
} from "./support.ts";
import { collected, eventually } from "./until.ts";
import { warmWorkers } from "./worker-cache.ts";

/**
 * A host with the base's facet and one plugin per entry of `plugins`, each contributing what its facet does; on a store
 * in memory, as the base's facet serves the plugins' state (`selection-store.ts`) from one.
 */
async function hostWith(t: TestContext, plugins: Readonly<Record<string, ReturnType<typeof defineFacet>>>) {
	const errors: HostError[] = [];
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
	const host = createHost<PiRoamPrincipal>({ store, onError: (error) => errors.push(error) });
	t.after(async () => {
		await host.close(context);
		await store.close(context);
	});
	// The base's facet reads nothing of the runtime here.
	const core = serverCoreFacet({} as ServerRuntime);
	const facets = Object.entries(plugins).map(([name, facet]) => ({ name, facet }));
	await host.load([{ name: "pi.server", facet: core }, ...facets], context);
	return { host, errors };
}

/** A plugin's facet contributing `hook` to `LinkOpened`. */
function hooking(hook: LinkOpenedHook) {
	return defineFacet((_host, self) => self.contribute(LinkOpened, hook));
}

describe("the base's registries", () => {
	// Sol, review round 2 (S3): one plugin's hook that threw kept every later plugin from seeing the link, and one
	// disposer that threw kept the later ones from running.
	it("`LinkOpened` calls every plugin's hook and disposer on its own: one that throws is reported, the rest run", async (t) => {
		const seen: string[] = [];
		const { host } = await hostWith(t, {
			a: hooking(() => () => void seen.push("a ended")),
			b: hooking(() => {
				throw new Error("b's hook");
			}),
			c: hooking(() => {
				seen.push("c opened");
				return () => {
					throw new Error("c's disposer");
				};
			}),
			d: hooking(() => () => void seen.push("d ended")),
		});
		const reported: string[] = [];
		const spy = mock.method(console, "error", (line: string) => void reported.push(line));
		try {
			const opened = (await host.registry(LinkOpened, context)).value;
			const end = opened({} as HttpRequest, () => {});
			assert.deepEqual(seen, ["c opened"]);
			end?.();
		} finally {
			spy.mock.restore();
		}
		assert.deepEqual(seen, ["c opened", "a ended", "d ended"]);
		assert.equal(reported.length, 2);
		assert.match(reported[0]!, /pi-roam: b's link hook: Error: b's hook/);
		assert.match(reported[1]!, /pi-roam: c's link hook: Error: c's disposer/);
	});

	// Opus S3 and Fable S2, ERNDL-1295 review round 1: `disposerOf` is made apart from `linkOpened` so an open link's
	// disposer keeps no request; nothing pinned it.
	it("`LinkOpened`'s disposer keeps no request while its link stays open", async (t) => {
		const { host } = await hostWith(t, { a: hooking(() => () => {}) });
		const opened = (await host.registry(LinkOpened, context)).value;
		// As far as the hooks read it here: nothing.
		let request: HttpRequest | undefined = { headers: new Headers() } as unknown as HttpRequest;
		const ref = new WeakRef(request);
		const end = opened(request, () => {});
		request = undefined;
		assert.ok(await collected([ref]), "the open link's disposer keeps the request");
		end?.();
	});

	it("`ServerCommands` keeps a name's first command by plugin name and reports the second", async (t) => {
		const command = (said: string) =>
			defineFacet((host) =>
				contribute(host, `${said}.command`, (self) =>
					self.contribute(ServerCommands, { name: "hello", run: async () => said }),
				),
			);
		const { host, errors } = await hostWith(t, { b: command("b"), a: command("a") });
		const commands = (await host.registry(ServerCommands, context)).value;
		assert.equal(await commands.get("hello")?.run(context), "a");
		assert.deepEqual(
			errors.map((error) => error.kind),
			["registry_conflict"],
		);
	});
});

/** The answer of the holder at `path` (`undefined`: none); a holder that did not answer in `ms` fails the case. */
async function answerOf(path: string, request: unknown, ms?: number): Promise<unknown> {
	const reply = await exchange(path, request, ms);
	assert.notEqual(reply.kind, "silent", `${path} did not answer`);
	return reply.kind === "answered" ? reply.answer : undefined;
}

/** The base alone unless given plugins. These socket and runner cases never change a base file. */
async function server(
	t: TestContext,
	facets: Facets = [],
	plugins: Readonly<Record<string, string>> = {},
	{ builtIn, ...roots }: Pick<TestServerOptions, "builtIn" | "leaveOut"> = { leaveOut: onlyBuiltIns() },
) {
	const { started, ...rest } = await starting(t, facets, plugins, builtIn, 0, { ...roots, bases: "installed" });
	return { running: await started, ...rest };
}

/** A built-in root with just the runner, for a case that edits and replaces it. */
async function runnerCopy(t: TestContext): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "pi-roam-builtin-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	await cp(join(PLUGINS, "runner"), join(dir, "runner"), {
		recursive: true,
		filter: (path) => basename(path) !== "test",
	});
	return dir;
}

/** Edits the runner plugin in `builtIn` and applies it once marked; the new runner, once contributed. */
async function replaceRunner(running: RunningServer, builtIn: string, old: WorkerRunner): Promise<WorkerRunner> {
	const file = join(builtIn, "runner", "local-runner.ts");
	await writeFile(file, (await readFile(file, "utf8")).replace("runner: closed", "runner: closed now"));
	await until(
		running.plugins,
		(marks) => marks.dirty.includes(ids.pluginPath("runner")),
		within("the runner's edit marked", context),
	);
	assert.equal((await running.runtime.apply(context)).stopped, undefined);
	return eventually(
		() => running.runner.now(context),
		(runner) => runner !== undefined && runner !== old,
	).then((runner) => runner ?? assert.fail("no runner"));
}

/** The worker object the tests hold to start a session's worker: a single-file plugin of the user's root. */
const Held = constantContract("held");

/** The user root's files that serve `Held` on every session's worker. */
const HELD = { "held/plugin.json": manifestOf("held"), "held/worker.ts": constantPlugin("held", "here") };

/**
 * The local runner with `facets` beside it, and `Held` on its workers. These are server holds of made-up sessions:
 * the sessions plugin would stop their workers, and its sweep on a runner replacement would delete their stores.
 */
async function workerServer(t: TestContext, facets: Facets, builtIn?: string) {
	const root = builtIn === undefined ? { leaveOut: onlyBuiltIns("runner") } : { builtIn };
	const started = await server(t, facets, HELD, root);
	await warmWorkers(started.running.runtime.cacheDir);
	return started;
}

/** Holds the worker of a new session of `running` (the server's own hold) until the hold's call returns: it starts. */
async function startOne(running: RunningServer): Promise<string> {
	const id = `s${++sessions}`;
	await running.runtime.host.root(async (ctx) => void (await ctx.get(Held, { session: ids.session(id) })), context);
	return id;
}

/** How many sessions `startOne` started: each its own id. */
let sessions = 0;

/** A wrap over `inner` that runs everything on it, telling `seen` of each start and reload. */
function passing(inner: WorkerRunner, seen: string[]): WorkerRunner {
	return {
		start: (address, ctx) => {
			seen.push(`start ${address.params.session}`);
			return inner.start(address, ctx);
		},
		stop: (id) => inner.stop(id),
		retry: (id) => inner.retry(id),
		remove: (id, context) => inner.remove(id, context),
		stored: (context) => inner.stored(context),
		state: () => inner.state(),
		pids: () => inner.pids(),
		reload: (ctx) => {
			seen.push("reload");
			return inner.reload(ctx);
		},
	};
}

describe("the server", () => {
	// Opus, review round 2 (B1, M11): nothing failed when the socket, the data directory's lock, was released first, so
	// a next server could open the store while this one still closed it.
	it("releases the data directory's socket last: it still answers while the host closes", async (t) => {
		const asked: unknown[] = [];
		let dataDir = "";
		const closing = defineFacet((host) =>
			contribute(host, "test.closing", (self) => {
				self.open(
					async () => null,
					async () => void asked.push(await answerOf(serverSocket(dataDir), { kind: "status" })),
				);
			}),
		);
		const started = await server(t, [{ name: "test.closing", facet: closing }]);
		dataDir = started.dataDir;
		await started.running.close(context);
		assert.equal((asked[0] as { readonly kind?: string } | undefined)?.kind, "running");
		assert.equal(await answerOf(serverSocket(dataDir), { kind: "status" }), undefined);
	});

	// Astra, review round 3 (B4): releasing the socket between the host's close and the store's left the suite green; a
	// next server could open the store while this one still closed it.
	it("releases the data directory's socket only after its store closed", async (t) => {
		const { running, dataDir } = await server(t);
		const { store } = running.runtime;
		const entered = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		const close = store.close.bind(store);
		store.close = async (ctx) => {
			entered.resolve();
			await gate.promise;
			return close(ctx);
		};
		const closing = running.close(context);
		try {
			await entered.promise;
			assert.equal(
				((await answerOf(serverSocket(dataDir), { kind: "status" })) as { kind?: string })?.kind,
				"running",
			);
		} finally {
			gate.resolve();
		}
		await closing;
		assert.equal(await answerOf(serverSocket(dataDir), { kind: "status" }), undefined);
	});

	// The owner's stop and apply are the control plugin's commands over the socket, no longer HTTP routes. (The
	// command `stop` is the command's test: `test/command.test.ts`.)
	it("applies on the control plugin's command `apply`, answering each step and its lines; the old routes are gone", async (t) => {
		const { running, dataDir } = await server(t, [], {}, { builtIn: PLUGINS });
		const applied = (await answerOf(serverSocket(dataDir), { kind: "command", name: "apply" }, 60_000)) as {
			readonly kind: string;
			readonly value: {
				readonly steps: readonly { readonly name: string }[];
				readonly stopped: unknown;
				readonly lines: readonly string[];
			};
		};
		assert.equal(applied.kind, "answer");
		assert.deepEqual(
			applied.value.steps.map(({ name }) => name),
			["server", "workers", "web"],
		);
		assert.equal(applied.value.stopped, null);
		// Nothing changed: the server's own host reloaded, no worker runs, the page's first set was published.
		assert.deepEqual(applied.value.lines, ["server  server  reloaded", "web  web  reloaded"]);
		for (const path of ["/_pi-roam/stop", "/_pi-roam/apply", "/_pi-roam/owner-link"]) {
			const answer = await fetch(`http://127.0.0.1:${running.port}${path}`, { method: "POST" });
			assert.equal(answer.status, 404, path);
		}
	});

	// Fable, review round 3 (S3): an unknown command answered as `invalid` left the suite green.
	it("answers a command no plugin serves as unknown, by its name, and a request of another shape as invalid", async (t) => {
		const { dataDir } = await server(t);
		const path = serverSocket(dataDir);
		assert.deepEqual(await answerOf(path, { kind: "command", name: "nope" }), { kind: "unknown", name: "nope" });
		assert.deepEqual(await answerOf(path, { kind: "command" }), { kind: "invalid" });
		assert.deepEqual(await answerOf(path, { kind: "bogus" }), { kind: "invalid" });
	});

	// Astra, review round 4 (open point b of round 3): a command while the plugins load answers `starting`, the answer
	// `pi-roam stop` asks again on; only a stand-in pinned that side.
	it("answers a command while its plugins load with `starting`, and runs it once they did", async (t) => {
		const entered = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		const { started, dataDir, ends } = await starting(
			t,
			[{ name: "test.gated", facet: held(entered, gate) }],
			{},
			PLUGINS,
			0,
			{ leaveOut: onlyBuiltIns("control") },
		);
		const stop = { kind: "command", name: "stop" };
		try {
			await entered.promise;
			const asked = (await answerOf(serverSocket(dataDir), stop)) as { readonly kind?: string };
			assert.equal(asked.kind, "starting");
		} finally {
			gate.resolve();
		}
		await started;
		assert.deepEqual(ends, [], "the stop asked while it started did not run");
		assert.deepEqual(await answerOf(serverSocket(dataDir), stop), { kind: "answer", value: "stopping" });
		await eventually(
			() => ends,
			(heard) => heard.length === 1,
		);
		assert.deepEqual(ends, [{ kind: "stopped" }]);
	});

	// Fable, review round 3 (S4): a plugin of the user's root that failed at the start was left out without a word.
	it("reports a plugin of a root that is not required that fails at the start, and starts without it", async (t) => {
		const { errors } = await server(t, [], {
			"broken/plugin.json": manifestOf("broken"),
			"broken/server.ts":
				'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => { throw new Error("broken setup"); });\n',
			"syntax/plugin.json": manifestOf("syntax"),
			"syntax/server.ts": "export default ((\n",
		});
		const failed = errors.flatMap((error) =>
			error.kind === "plugin_failed" ? [[error.host, error.plugin, error.path]] : [],
		);
		// Each told once, on the server, by its manifest's name and its Chord name.
		assert.deepEqual(failed.sort(), [
			["server", "broken", "broken"],
			["server", "syntax", "syntax"],
		]);
	});
});

describe("the route's start of a worker", () => {
	// Astra, review round 2 (nit), and Opus S4, review round 3: a start while no runner is contributed (the runner plugin
	// reloads) waits for the next one; nothing pinned that the hold's end ends that wait.
	it("while no runner is contributed, rejects at its context's abort, also one that came before it", async (t) => {
		const { host } = await hostWith(t, {});
		const used = usedRunner(host, context);
		const before = new AbortController();
		before.abort(new Error("the hold ended before"));
		const early = startWorker(used, Session({ session: ids.session("s") }), withAbortSignal(before.signal, context));
		await assert.rejects(early, /the hold ended before/);
		const during = new AbortController();
		const waiting = startWorker(
			used,
			Session({ session: ids.session("s") }),
			withAbortSignal(during.signal, context),
		);
		await new Promise((resolve) => setImmediate(resolve));
		during.abort(new Error("the hold ended"));
		await assert.rejects(waiting, /the hold ended/);
	});

	// ERNDL-1293 (clean-runner round 6, Astra Must 3): the base took `refused` off the runner's `StartedWorker`, so a
	// runner whose `refused` is a method using `this` did not stop its worker, and the clean stop counted as a crash.
	it("tells a refused start on the runner's own `StartedWorker`: a method using `this` stops its worker cleanly", async (t) => {
		const entered = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		const refused: string[] = [];
		class Started implements StartedWorker {
			readonly link: Link;
			readonly #inner: StartedWorker;
			readonly #id: string;

			constructor(inner: StartedWorker, id: string) {
				this.link = inner.link;
				this.#inner = inner;
				this.#id = id;
			}

			refused(): void {
				refused.push(this.#id);
				this.#inner.refused();
			}
		}
		const gating = defineFacet((_host, self) =>
			self.contribute(WorkerRunnerWraps, (inner) => ({
				...passing(inner, []),
				start: async (address, ctx) => {
					entered.resolve();
					await gate.promise;
					return new Started(await inner.start(address, ctx), address.params.session);
				},
			})),
		);
		const { running } = await workerServer(t, [{ name: "test.gating", facet: gating }]);
		const { host } = running.runtime;
		const id = ids.session("refused");
		const worker = host.hold(Held, { session: id }, context);
		await entered.promise;
		const runner = await running.runner.now(context);
		// The session is stopped while its worker starts: still suspended when the start returns, the route refuses it.
		await runner?.stop(id);
		gate.resolve();
		await eventually(
			() => refused,
			(told) => told.length === 1,
		);
		assert.deepEqual(refused, [id]);
		await eventually(
			() => runner?.state() ?? {},
			(state) => state[id] === undefined,
		);
		assert.equal(worker.state.value.kind, "failed");
		// Stopped, not failed: a retry starts it, and the holder binds the new worker.
		runner?.retry(id);
		await until(worker.state, (state) => state.kind === "live", within("the new worker", context));
		worker.release();
	});
});

/**
 * A wrap holding its first start's result until `gate` resolves (`entered` once it holds it), as an async wrap that
 * finishes adapting a link after its inner start forked may: the route's resolve is still pending meanwhile.
 */
function late(entered: PromiseWithResolvers<void>, gate: PromiseWithResolvers<void>) {
	let starts = 0;
	return defineFacet((_host, self) =>
		self.contribute(WorkerRunnerWraps, (inner) => ({
			...passing(inner, []),
			start: async (address, ctx) => {
				const started = await inner.start(address, ctx);
				if (++starts === 1) {
					entered.resolve();
					await gate.promise;
				}
				return started;
			},
		})),
	);
}

/**
 * A link over a native message port: its own close stops delivery at once and is told on the port's queued `close`
 * event, as a transport whose close is asynchronous tells it; messages that came before a listener are delivered to it.
 */
function portLink(port: MessagePort): Link {
	let closing = false;
	let ended = false;
	let told: (() => void) | undefined;
	let heard: ((message: Uint8Array) => void) | undefined;
	const queued: Uint8Array[] = [];
	port.onmessage = (event: MessageEvent<Uint8Array>) => {
		if (closing || ended) return;
		if (heard === undefined) queued.push(event.data);
		else heard(event.data);
	};
	port.addEventListener(
		"close",
		() => {
			ended = true;
			const tell = told;
			told = undefined;
			heard = undefined;
			queued.length = 0;
			tell?.();
		},
		{ once: true },
	);
	return {
		send: (message) => {
			if (!closing && !ended) port.postMessage(message);
		},
		close: () => {
			if (ended || closing) return;
			closing = true;
			queued.length = 0;
			port.close();
		},
		onClose: (listener) => {
			if (ended || closing) listener();
			else told = listener;
		},
		onMessage: (listener) => {
			if (closing || ended) return;
			heard = listener;
			for (const message of queued.splice(0)) listener(message);
		},
	};
}

/**
 * A wrap that puts a memory pair between the route and the runner's link, carrying messages both ways, whose route end
 * learns of the runner's link's close only once the stop finished, as with a slow transport.
 */
function slowBridge(stopped: Promise<void>) {
	return defineFacet((_host, self) =>
		self.contribute(WorkerRunnerWraps, (inner) => ({
			...passing(inner, []),
			start: async (address, ctx) => {
				const started = await inner.start(address, ctx);
				const [far, near] = memoryLinkPair();
				near.onMessage((message) => started.link.send(message));
				started.link.onMessage((message) => near.send(message));
				near.onClose(() => started.link.close());
				started.link.onClose(() => void stopped.then(() => near.close()));
				return { link: far, refused: () => started.refused() };
			},
		})),
	);
}

describe("a restart the runner asks while the route has not settled the session's start", () => {
	// The stop queued behind a start kills the worker whose link the route took after a retry. The recover asked
	// before the wrap's route end closes must reach the holder too.
	it("a retry while a stop waits for a start under way leaves the holder live, also behind a wrap closing late", async (t) => {
		const closed = Promise.withResolvers<void>();
		t.after(() => closed.resolve());
		const { running } = await workerServer(t, [{ name: "test.slow-bridge", facet: slowBridge(closed.promise) }]);
		const { runtime } = running;
		const scripts = runtime.workerScripts;
		const reading = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		let reads = 0;
		runtime.workerScripts = async (ctx) => {
			const current = await scripts(ctx);
			if (++reads === 1) {
				reading.resolve();
				await release.promise;
			}
			return current;
		};
		const id = ids.session("slow");
		const holder = runtime.host.hold(Held, { session: id }, context);
		t.after(() => holder.release());
		await reading.promise;
		const runner = (await running.runner.now(context)) ?? assert.fail("no runner");
		const stopped = runner.stop(id);
		runner.retry(id);
		release.resolve();
		await stopped;
		closed.resolve();
		await until(holder.state, (state) => state.kind === "live", within("the holder live", context));
	});

	// Astra, ERNDL-1295 review round 2 (must 2): a stop counted its exit while a wrap still held the start's result; the
	// recover asked then found the route resolving, and the route then took the dead link.
	for (const order of ["stop, retry", "stop, the last holder's release, a new hold", "a crash, an apply"] as const) {
		it(`a start result a wrap returns late, after ${order}: the holder goes live with no further retry`, async (t) => {
			const entered = Promise.withResolvers<void>();
			const gate = Promise.withResolvers<void>();
			t.after(() => gate.resolve());
			const { running } = await workerServer(t, [{ name: "test.late", facet: late(entered, gate) }]);
			const id = ids.session("late");
			let holder = running.runtime.host.hold(Held, { session: id }, context);
			t.after(() => holder.release());
			await entered.promise;
			const runner = (await running.runner.now(context)) ?? assert.fail("no runner");
			if (order === "a crash, an apply") {
				const first = runner.state()[id];
				assert.ok(first !== undefined && first.status !== "failed");
				process.kill(first.pid, "SIGKILL");
				await eventually(
					() => runner.state()[id],
					(state) => state?.status === "failed",
				);
				assert.equal((await running.runtime.apply(context)).stopped, undefined);
			} else {
				const stopped = runner.stop(id);
				if (order === "stop, retry") runner.retry(id);
				else {
					holder.release();
					holder = running.runtime.host.hold(Held, { session: id }, context);
				}
				await stopped;
			}
			gate.resolve();
			await until(holder.state, (state) => state.kind === "live", within("the holder live", context));
		});
	}

	// Astra, ERNDL-1295 review round 3 (must 1): a hello arrived and the link closed while the route was installing it;
	// the route found no open link and failed the holder, and a handshake taken as success dropped the only retry.
	it("a link that greeted and closed before the route took it runs the held restart: the holder goes live", async (t) => {
		const hello = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		t.after(() => gate.resolve());
		const disconnected = Promise.withResolvers<void>();
		let starts = 0;
		const eof = defineFacet((_host, self) =>
			self.contribute(WorkerRunnerWraps, (inner) => ({
				...passing(inner, []),
				start: async (address, ctx) => {
					const started = await inner.start(address, ctx);
					if (++starts !== 1) return started;
					// The worker's real hello buffered in a memory pair, drained to the route as it takes the link, then
					// the end: the runner's link closed meanwhile.
					const [far, near] = memoryLinkPair();
					let ended = false;
					near.onMessage((message) => started.link.send(message));
					started.link.onMessage((message) => {
						near.send(message);
						hello.resolve();
					});
					near.onClose(() => started.link.close());
					started.link.onClose(() => {
						ended = true;
						disconnected.resolve();
					});
					await gate.promise;
					const link: Link = {
						send: (message) => far.send(message),
						close: () => far.close(),
						onClose: (listener) => far.onClose(listener),
						onMessage: (listener) => {
							far.onMessage(listener);
							if (ended) far.close();
						},
					};
					return { link, refused: () => started.refused() };
				},
			})),
		);
		const { running } = await workerServer(t, [{ name: "test.eof", facet: eof }]);
		const id = ids.session("eof");
		const holder = running.runtime.host.hold(Held, { session: id }, context);
		t.after(() => holder.release());
		await hello.promise;
		const runner = (await running.runner.now(context)) ?? assert.fail("no runner");
		const stopped = runner.stop(id);
		runner.retry(id);
		await stopped;
		await disconnected.promise;
		gate.resolve();
		await until(holder.state, (state) => state.kind === "live", within("the holder live", context));
	});

	// Astra, ERNDL-1295 review round 3 (musts 2, 3): a runner replaced after its worker said `ready` but before the route
	// took that worker's link, and a retry after a counted crash, each with the start's result still held by a wrap.
	for (const order of ["the runner replaced", "a crash, then a retry"] as const) {
		for (const stop of [false, true]) {
			const name = stop ? "an explicit stop keeps it stopped until a retry" : "the holder goes live";
			it(`a start result a wrap returns late, after its worker is ready and ${order}: ${name}`, async (t) => {
				const entered = Promise.withResolvers<void>();
				const gate = Promise.withResolvers<void>();
				t.after(() => gate.resolve());
				const builtIn = order === "the runner replaced" ? await runnerCopy(t) : undefined;
				const { running } = await workerServer(t, [{ name: "test.late", facet: late(entered, gate) }], builtIn);
				const id = ids.session("pending");
				const holder = running.runtime.host.hold(Held, { session: id }, context);
				t.after(() => holder.release());
				const old = (await running.runner.now(context)) ?? assert.fail("no runner");
				await entered.promise;
				const first = await eventually(
					() => old.state()[id],
					(state) => state?.status === "running",
				);
				if (builtIn === undefined) {
					assert.ok(first !== undefined && first.status === "running");
					process.kill(first.pid, "SIGKILL");
					await eventually(
						() => old.state()[id],
						(state) => state?.status === "failed",
					);
					old.retry(id);
					if (stop) await old.stop(id);
				} else {
					if (stop) await old.stop(id);
					await replaceRunner(running, builtIn, old);
				}
				gate.resolve();
				if (stop) {
					await until(
						holder.state,
						(state) => state.kind === "failed" && /suspended/.test(state.cause.error.message),
						within("still suspended", context),
					);
					((await running.runner.now(context)) ?? assert.fail("no runner")).retry(id);
				}
				await until(holder.state, (state) => state.kind === "live", within("the holder live", context));
			});
		}
	}

	// Astra, ERNDL-1295 review round 3 (must 4): the link's callbacks kept the whole start result, a wrap's refusal-only
	// resources with it, for the live worker's life.
	it("a live worker's link keeps nothing a wrap gave only for a refusal", async (t) => {
		let owner: WeakRef<object> | undefined;
		const keeping = defineFacet((_host, self) =>
			self.contribute(WorkerRunnerWraps, (inner) => ({
				...passing(inner, []),
				start: async (address, ctx) => {
					const started = await inner.start(address, ctx);
					const refusing = { refused: () => started.refused() };
					owner = new WeakRef(refusing);
					return { link: started.link, refused: () => refusing.refused() };
				},
			})),
		);
		const { running } = await workerServer(t, [{ name: "test.keeping", facet: keeping }]);
		const holder = running.runtime.host.hold(Held, { session: ids.session("kept") }, context);
		t.after(() => holder.release());
		await until(holder.state, (state) => state.kind === "live", within("the holder live", context));
		assert.ok(owner !== undefined && (await collected([owner])), "the live link keeps the refusal's resources");
		assert.equal(holder.state.value.kind, "live");
	});

	// Astra, ERNDL-1295 review round 4: a refused start's link closed late (a native port reports its own close on a
	// queued event) after a retry's newer start had failed, and its held recover started a third worker nobody asked for.
	it("a start that settles after a newer one took its address acts on nothing; a later retry still works", async (t) => {
		const resume = Promise.withResolvers<void>();
		const refused = Promise.withResolvers<void>();
		t.after(() => resume.resolve());
		const events: string[] = [];
		let calls = 0;
		const broker = defineFacet((_host, self) =>
			self.contribute(WorkerRunnerWraps, (inner) => ({
				...passing(inner, []),
				start: async (address, ctx) => {
					const n = ++calls;
					if (n === 1) await resume.promise;
					if (n === 2) {
						events.push("second start rejected");
						throw new Error("the broker is offline");
					}
					const started = await inner.start(address, ctx);
					if (n !== 1) return started;
					// The first start bridged over a native message channel: its close is told on a queued event.
					const { port1, port2 } = new MessageChannel();
					port1.addEventListener("close", () => void events.push("first link closed"), { once: true });
					const near = portLink(port1);
					const far = portLink(port2);
					far.onMessage((message) => started.link.send(message));
					started.link.onMessage((message) => far.send(message));
					far.onClose(() => started.link.close());
					started.link.onClose(() => far.close());
					return {
						link: near,
						refused: () => {
							started.refused();
							refused.resolve();
						},
					};
				},
			})),
		);
		const { running } = await workerServer(t, [{ name: "test.port-bridge", facet: broker }]);
		const runner = (await running.runner.now(context)) ?? assert.fail("no runner");
		const id = ids.session("relay");
		const holder = running.runtime.host.hold(Held, { session: id }, context);
		t.after(() => holder.release());
		await eventually(
			() => calls,
			(count) => count === 1,
		);
		// The stop suspends the first start (the runner has no queue for it yet: the wrap holds it before the inner
		// start), and the route refuses that start's link.
		await runner.stop(id);
		resume.resolve();
		await refused.promise;
		// The retry is the intent held against the first start, whose link's close is not told yet; it lifts the stop,
		// and its start (the second) fails first.
		runner.retry(id);
		await eventually(
			() => events,
			(seen) => seen.includes("first link closed") && seen.includes("second start rejected"),
		);
		// The close callback settles the old start synchronously. A recover it asks would run the wrap in this turn.
		await tick();
		assert.equal(calls, 2, "the first start's late close started another worker");
		assert.equal(holder.state.value.kind, "failed");
		// The control: a retry asked now restarts the session.
		runner.retry(id);
		await until(holder.state, (state) => state.kind === "live", within("live after the retry", context));
		assert.equal(calls, 3);
	});

	it("the control: stop, retry, a second stop while the start result is held: the session stays stopped", async (t) => {
		const entered = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		t.after(() => gate.resolve());
		const { running } = await workerServer(t, [{ name: "test.late", facet: late(entered, gate) }]);
		const id = ids.session("control");
		const holder = running.runtime.host.hold(Held, { session: id }, context);
		t.after(() => holder.release());
		await entered.promise;
		const runner = (await running.runner.now(context)) ?? assert.fail("no runner");
		const starts = t.mock.method(runner, "start");
		const stopped = runner.stop(id);
		runner.retry(id);
		await runner.stop(id);
		await stopped;
		gate.resolve();
		await until(
			holder.state,
			(state) => state.kind === "failed" && /suspended/.test(state.cause.error.message),
			within("the holder suspended", context),
		);
		// Let the reactions to the refused start finish. Even a start that has not forked yet counts.
		await tick();
		assert.equal(starts.mock.callCount(), 0, "no new start before the retry");
		assert.equal(runner.state()[id], undefined, "nothing started it again");
		runner.retry(id);
		await until(holder.state, (state) => state.kind === "live", within("live after the retry", context));
	});
});

describe("the runner the server uses", () => {
	// Decided in review round 4 (Astra B1): a second runner that sorted first took over the route while the first one
	// still ran a held worker, which the status then left out. One runner; how workers run changes by wraps.
	it("is the one runner with the wraps over it: a wrap sees every start and the apply's reload, composed once", async (t) => {
		const seen: string[] = [];
		let composed = 0;
		const wrapping = defineFacet((_host, self) =>
			self.contribute(WorkerRunnerWraps, (inner) => {
				composed++;
				return passing(inner, seen);
			}),
		);
		const { running } = await workerServer(t, [{ name: "test.wrap", facet: wrapping }]);
		const one = await startOne(running);
		const two = await startOne(running);
		await running.runtime.apply(context);
		assert.deepEqual(seen, [`start ${one}`, `start ${two}`, "reload"]);
		assert.equal(composed, 1, "composed once for the one runner and its wraps");
		assert.deepEqual(Object.keys((await running.runner.now(context))?.state() ?? {}).sort(), [one, two].sort());
	});

	it("reports a second runner as a conflict naming both plugins, and does not use it", async (t) => {
		const refusing: WorkerRunner = {
			start: () => Promise.reject(new Error("the second runner was used")),
			stop: async () => {},
			retry: () => {},
			remove: async () => {},
			stored: async () => [],
			state: () => ({}),
			pids: () => [],
			reload: async () => ({ hosts: [] }),
		};
		const second = defineFacet((_host, self) => self.contribute(WorkerRunners, refusing));
		const { running, errors } = await workerServer(t, [{ name: "test.runner", facet: second }]);
		await startOne(running);
		const conflicts = errors.flatMap((each) =>
			each.kind === "host" && each.error.kind === "registry_conflict" ? [each.error] : [],
		);
		assert.equal(conflicts.length, 1);
		assert.equal(conflicts[0]?.registry, WorkerRunners.name);
		assert.deepEqual(conflicts[0]?.plugins, ["runner", "test.runner"]);
	});
});

describe("the apply", () => {
	// An apply first waits for the bases' records (the first one starts them); its caller leaving ends
	// that wait, and the next apply records and answers.
	it("waits for the bases' records first, a wait its caller's context ends; the next apply answers", async (t) => {
		const running = await testServer({ leaveOut: onlyBuiltIns(), bases: "recorded" }, context);
		t.after(() => running.close(context));
		const leaving = new AbortController();
		leaving.abort(new Error("the caller left"));
		await assert.rejects(running.apply(withAbortSignal(leaving.signal, context)), /the caller left/);
		const applied = await running.apply(context);
		assert.equal(applied.stopped, undefined);
		assert.deepEqual(applied.comparison, { kind: "compared" });
		assert.deepEqual(applied.restartNeeded, []);
	});

	/** A test server with the runner's `reload` held at its first call until `finish` resolves. */
	async function heldReload(t: TestContext, bases: "recorded" | "installed") {
		const running = await testServer({ leaveOut: onlyBuiltIns("runner"), bases }, context);
		t.after(() => running.close(context));
		const runners = (await running.host.registry(WorkerRunners, context)).value;
		assert.ok(runners !== undefined);
		const reload = runners.reload.bind(runners);
		const reached = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		t.after(() => finish.resolve());
		let first = true;
		t.mock.method(runners, "reload", async (ctx: Context) => {
			const result = await reload(ctx);
			if (first) {
				first = false;
				reached.resolve();
				await finish.promise;
			}
			return result;
		});
		return { running, reached, finish };
	}

	// Review of the perf pass (Astra, ERNDL-1060): apply A's workers step was delayed, an edit, apply B finished, then A:
	// both reported success, the page went back to A's code, nothing was dirty, and a third apply did not repair it.
	it("runs one build and rollout at a time: a newer apply is not undone by an older one finishing late", async (t) => {
		// Recording builds the first page set before the workers step. The second edit must be of an already
		// built web plugin for the watcher to name it while that step is held.
		const { running, reached, finish } = await heldReload(t, "recorded");
		await written(join(running.userRoot, "race", "plugin.json"), manifestOf("race"));
		const file = join(running.userRoot, "race", "web.ts");
		const write = (said: string) => writeFile(file, `export default { setup() { globalThis.said = "${said}"; } };`);
		await write("a");
		await until(running.plugins, ({ dirty, set }) => set || dirty.includes("race"), context);
		const scripts = await running.host.get(WebScripts, {}, context);
		t.after(() => scripts.release());
		const older = running.apply(context);
		await reached.promise;
		await write("b");
		await until(running.plugins, ({ dirty }) => dirty.includes("race"), context);
		// Round 2 (Astra): the newer apply reads what is dirty when it builds; while the older one is held it reads nothing.
		const reads = t.mock.getter(running.plugins, "value");
		const newer = running.apply(context);
		// Unheld, it reads within this turn's microtasks.
		await tick();
		const read = reads.mock.callCount();
		reads.mock.restore();
		finish.resolve();
		assert.equal(read, 0, "the newer apply started while the older one was held");
		assert.equal((await older).stopped, undefined);
		assert.equal((await newer).stopped, undefined);
		assert.deepEqual(running.plugins.value.dirty, []);
		const shown = combinedOf(scripts.scripts.value);
		const headers = { authorization: `Bearer ${running.token(ANN)}` };
		const combined = await (await fetch(`http://127.0.0.1:${running.port}${shown}`, { headers })).text();
		assert.equal(/said\s*=\s*"(\w+)"/.exec(combined)?.[1], "b");
		await running.apply(context);
		assert.equal(combinedOf(scripts.scripts.value), shown);
	});

	// Round 2 (Astra): a queued apply whose caller left waited for the one before it, and built once its turn came.
	it("lets a queued apply's caller stop waiting: its apply builds nothing, the next one still waits", async (t) => {
		const { running, reached, finish } = await heldReload(t, "installed");
		const first = running.apply(context);
		await reached.promise;
		const controller = new AbortController();
		const second = running.apply(withAbortSignal(controller.signal, context));
		controller.abort(new Error("the caller left"));
		// It rejects at the abort, while the first apply is still held.
		const settled = await Promise.race([
			second.then(
				() => "applied",
				(error: Error) => error.message,
			),
			tick(),
		]);
		assert.equal(settled, "the caller left");
		const reads = t.mock.getter(running.plugins, "value");
		const third = running.apply(context);
		// Unheld, it reads within this turn's microtasks.
		await tick();
		const read = reads.mock.callCount();
		reads.mock.restore();
		finish.resolve();
		assert.equal(read, 0, "the third apply started while the first was held");
		assert.equal((await first).stopped, undefined);
		assert.equal((await third).stopped, undefined);
	});
});

/** The combined file of the set a scripts object shows (read after an apply: the page surface built). */
function combinedOf(
	state: { readonly kind: "building" } | { readonly kind: "built"; readonly set: { readonly combined: string } },
): string {
	if (state.kind !== "built") throw new Error("the page surface shows no set yet");
	return state.set.combined;
}

describe("the scripts of a page with no sign-in", () => {
	// Astra, base review round 2 (should 3): serving the old and the new body, or an error page, passed.
	it("follow an apply: the next page has an added script, an edited one only as edited, no removed one", async (t) => {
		const running = await testServer({ leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		t.after(() => running.close(context));
		await mkdir(running.userRoot, { recursive: true });
		await written(join(running.userRoot, "a-script", "plugin.json"), manifestOf("a-script"));
		await written(join(running.userRoot, "a-script", "server.ts"), scriptPlugin("a-script", "window.__a = 1;"));
		await running.apply(context);
		assert.ok((await pageHtml(running.port)).includes("window.__a = 1;"), "the added script");
		await writeFile(join(running.userRoot, "a-script", "server.ts"), scriptPlugin("a-script", "window.__a = 2;"));
		await running.apply(context);
		const edited = await pageHtml(running.port);
		assert.ok(edited.includes("window.__a = 2;") && !edited.includes("window.__a = 1;"), "the script as edited");
		await rm(join(running.userRoot, "a-script"), { recursive: true });
		await running.apply(context);
		const removed = await pageHtml(running.port);
		assert.ok(!removed.includes("window.__a") && removed.includes('<div id="root">'), "a page, no removed script");
	});
});
