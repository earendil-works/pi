// A session worker's bootstrap (the process a runner forks): everything that must exist before plugins can load.
// It takes the session's lock (Chord's `processLock`) before it opens the session's store, so a previous worker that
// still closes it (after a server's crash) finishes first. An ending worker takes no reload. Closing, it closes its
// host, then its store (which settles the queued commits), and exits non-zero when a close failed or took over 3 s.
// Its reporter drops what concerns the plugins excluded on purpose (`aboutExcluded`), as the runner last told them.

import { flushCompileCache, getCompileCacheDir } from "node:module";
import { dirname, join } from "node:path";
import {
	createHost,
	defineFacet,
	type Facet,
	type IpcPort,
	ipcLink,
	type Link,
	TellingLink,
} from "@earendil-works/chord";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import {
	CodeCache,
	createPluginRuntime,
	type PluginRuntime,
	type PluginScript,
} from "@earendil-works/chord/plugins/runtime";
import { crossed, crossedReport, processLock } from "@earendil-works/chord/workers/child";
import { createNodePiImages } from "@earendil-works/pi-durable/images/pi-images/node";
import * as v1 from "@earendil-works/pi-roam/v1";
import { reportError, Session } from "@earendil-works/pi-roam/v1";
import * as v1worker from "@earendil-works/pi-roam/v1/worker";
import { WorkerBusy, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { type FromWorker, type ToWorker, workerControl, workerMessage } from "./api/v1/shared/control.ts";
import type { PluginName, SessionId } from "./api/v1/shared/ids.ts";
import { callerKey, type PiRoamPrincipal, SERVER, workerPrincipal } from "./app.ts";
import { aboutExcluded } from "./excluded-names.ts";
import { openPrivateStore, privateDirectory } from "./files.ts";
import { workerContracts } from "./worker-contracts.ts";

/** How long a shutdown's closes get before the worker exits anyway. */
export const FORCED_EXIT_MS = 3000;

/**
 * How long the server may stay silent before the worker's heartbeat closes its link to it: 5 minutes, not Chord's
 * 30 s. The link is IPC on the same machine: a server that is gone is seen at once (its `disconnect`), so this close
 * only fires on a server that lives but stalls (a long GC over a swapped-out heap on a loaded machine), and a worker
 * that leaves then only costs its session a restart once the server runs again. The server's own heartbeat still
 * closes the link of a worker that stalls 30 s.
 */
export const SERVER_SILENCE_MS = 300_000;

/** The start message. */
type Start = Extract<ToWorker, { readonly kind: "start" }>;

// Only as the process's entry, forked by a runner: the test topology imports the base's facets from here.
if (import.meta.main && process.send !== undefined) runWorker();

/** Runs this process as a session worker on its IPC channel. */
function runWorker(): void {
	// The runner's folder for this process's compiled code, which Node read as it started: before anything here can start a
	// process, which would inherit it and fill the Pi's cache with the code of whatever an agent runs.
	delete process.env.NODE_COMPILE_CACHE;
	// A forked process is an IPC port. Made first: it queues what the server sends before the host listens.
	const ipc = ipcLink(process as unknown as IpcPort);
	// Made at the start, which names the code cache's folder.
	let runtime: PluginRuntime | undefined;
	let started: WorkerRuntime | undefined;
	let stopping = false;
	/** The plugins excluded on purpose, as the runner last told (with the start, then whenever they change). */
	let excluded: ReadonlySet<PluginName> = new Set();
	/** Sends `message` to the server; resolves once it was sent (at once when the channel is gone). */
	const sent = (message: FromWorker): Promise<void> =>
		new Promise((resolve) => {
			if (process.connected) process.send?.(workerMessage(message), undefined, undefined, () => resolve());
			else resolve();
		});
	/** Whether this is the first stop: nothing applies after it, and the worker exits within 3 s whatever happens. */
	const stopsNow = (): boolean => {
		if (stopping) return false;
		stopping = true;
		setTimeout(() => {
			reportError(
				"pi-roam worker",
				new Error(`its close did not finish within ${FORCED_EXIT_MS / 1000} s`),
				context,
			);
			process.exit(1);
		}, FORCED_EXIT_MS).unref();
		return true;
	};
	/** Closes its host, then its store, each also when the other failed; exits 0, or 1 when one failed. */
	const exit = async (): Promise<void> => {
		const failed: unknown[] = [];
		for (const close of [() => started?.host.close(context), () => started?.store.close(context)]) {
			try {
				await close();
			} catch (error) {
				failed.push(error);
			}
		}
		if (failed.length > 0) reportError("pi-roam worker: its close failed", failed, context);
		process.exit(failed.length === 0 ? 0 : 1);
	};
	/** Stops the worker (`shutdown`, its link's close, a signal). */
	const shutdown = (): void => {
		if (stopsNow()) void exit();
	};
	// Its link closed by either side stops it: by the server (the channel's `disconnect`), or by its own host (its
	// heartbeat, a protocol error), whose `disconnect` never comes while a stalled server left a message half written
	// (Node disconnects a channel only once the message it began to read arrived whole).
	const parent = new TellingLink(ipc, { linkLost: shutdown, linkClosed: shutdown });
	/** The worker stops itself (`WorkerRuntime.close`): the server hears `closed` while the link still stands. */
	const leave = async (): Promise<void> => {
		if (!stopsNow()) return;
		await sent({ kind: "closed" });
		await exit();
	};
	const start = async (message: Start): Promise<void> => {
		// Before it takes or opens anything of the session: nothing here could run it.
		if (message.contracts !== undefined && message.contracts !== workerContracts()) {
			await sent({ kind: "outdated" });
			process.exit(0);
		}
		await privateDirectory(message.dir);
		// Held until this process exits. The wait is bounded by the runner's start timeout, which kills a worker not ready
		// and names the lock when it never said `locked`.
		await processLock(message.lock, context);
		void sent({ kind: "locked" });
		const plugins = createPluginRuntime({ codeCache: new CodeCache(message.codeCache) });
		runtime = plugins;
		started = await open(
			message,
			parent,
			() => void leave(),
			() => excluded,
		);
		const report = await plugins.load(
			started.host,
			{
				kind: "worker",
				core: [{ name: "pi.worker", facet: workerCoreFacet(started) }],
				scripts: message.scripts,
				modules: WORKER_MODULES,
			},
			context,
		);
		// Node writes its compile cache only at exit otherwise: the next workers start from this one's, warm.
		flushCompileCache();
		const runs = plugins.runs(started.host);
		// The load as a reload report, as Chord's workers send it: every plugin that loaded is added. The runner reads its
		// failures; the rest keeps `ready` in Chord's shape, so a runner that knows Chord's reads it as it is.
		const loaded = {
			plugins: { added: [...runs.keys()], changed: [], removed: [] },
			failed: report.failed,
			objects: [],
		};
		void sent({ kind: "ready", report: crossedReport(loaded), runs });
	};
	// The runner sends a reload only once the previous one was answered, and the plugin runtime queues a host's reloads.
	const reload = async (scripts: readonly PluginScript[]): Promise<void> => {
		if (started === undefined || runtime === undefined) return;
		// An ending worker takes no reload: it says so at once (its session's next worker runs the new code).
		if (stopping || started.ending) {
			void sent({ kind: "ending" });
			return;
		}
		try {
			const report = await runtime.reload(started.host, scripts, context);
			void sent({ kind: "reloaded", report: crossedReport(report), runs: runtime.runs(started.host) });
		} catch (error) {
			void sent({ kind: "reload_failed", error: crossed(error), runs: runtime.runs(started.host) });
		}
	};
	process.on("message", (message) => {
		const control = workerControl<ToWorker>(message);
		if (control?.kind === "start") {
			excluded = new Set(control.excluded);
			start(control).catch(fatal);
		} else if (control?.kind === "excluded") excluded = new Set(control.names);
		else if (control?.kind === "reload") void reload(control.scripts);
		else if (control?.kind === "shutdown") shutdown();
	});
	for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, shutdown);
	process.once("uncaughtException", fatal);
	process.once("unhandledRejection", fatal);
}

/**
 * The entry of code mode's script threads: `codemode-worker.ts`, in the release the bundle beside this one, its code
 * from the compile cache in `folder`, if any (a script takes about 20 ms with it, 40 without). A thread finds the cache
 * by itself through `NODE_COMPILE_CACHE` alone, which the worker took out of its environment, so it starts from a line
 * that turns it on and only then loads the entry. JavaScript, since the cache isn't on yet for it: Node would strip a
 * file's types anew in each thread.
 */
export function codemodeWorker(folder: string | undefined): URL {
	const entry = new URL(
		import.meta.url.endsWith(".ts") ? "./codemode-worker.ts" : "./codemode-worker.js",
		import.meta.url,
	);
	if (folder === undefined) return entry;
	const code = `import { enableCompileCache } from "node:module";
enableCompileCache(${JSON.stringify(folder)});
await import(${JSON.stringify(entry.href)});`;
	return new URL(`data:text/javascript,${encodeURIComponent(code)}`);
}

/**
 * Opens the session's store (its lock is held) and host, connected to the server over `parent`; `close` is what
 * `WorkerRuntime.close` does; its reporter drops what concerns the plugins `excluded()` names now (`aboutExcluded`).
 */
async function open(
	message: Start,
	parent: Link,
	close: () => void,
	excluded: () => ReadonlySet<PluginName>,
): Promise<WorkerRuntime> {
	// The store's outbox keeps its persisted setting: the backup plugin switches it (`store.setOutbox`) as backup is
	// turned on or off for the session.
	const store = await openPrivateStore(join(message.dir, "store.sqlite"), context);
	const host = createHost<PiRoamPrincipal>({
		address: Session({ session: message.session }),
		principal: workerPrincipal(message.session),
		// Every host keys principals alike (Chord's rule): as the server does.
		principalKey: callerKey,
		store,
		heartbeat: { close: SERVER_SILENCE_MS },
		onError: (error) => {
			if (!aboutExcluded(error, excluded())) reportError(`pi-roam worker ${message.session}`, error, context);
		},
	});
	host.connect(parent, { principal: SERVER, trusted: true }, context);
	// pi-images on this thread (no image thread to start or keep): nothing of it loads before the first image, then one
	// library instance per burst of images, dropped a second after the last. It is collected then, not at V8's next
	// collection: an idle worker may not run one for a long time, and two dropped instances piled up (measured).
	// Defined: the worker runs with `--expose-gc` (`WORKER_V8_FLAGS`).
	const gc = globalThis.gc!;
	const images = await createNodePiImages({ worker: false, onDropped: () => gc() });
	// Node keeps each of its versions a folder in the one it was given.
	const cache = getCompileCacheDir();
	return workerRuntime({
		session: message.session,
		host,
		store,
		dir: message.dir,
		idleMs: message.idleMs,
		images,
		codemode: { worker: codemodeWorker(cache === undefined ? undefined : dirname(cache)) },
		close,
	});
}

/** A session worker's process values for `values`, with its ending (`workerEnding`) stopping it by `values.close`. */
export function workerRuntime(values: Omit<WorkerRuntime, "end" | "atEnd" | "ending">): WorkerRuntime {
	const ending = workerEnding(values.session, values.close);
	return {
		...values,
		end: ending.end,
		atEnd: ending.atEnd,
		get ending() {
			return ending.ending;
		},
	};
}

/**
 * Session `session`'s worker's ending (`WorkerRuntime.end`, `atEnd` and `ending`) for a worker that stops by `close`:
 * the latch, the registered steps under the process's own context (no plugin reload or object's end cancels what the
 * end owes), each once, then the stop.
 */
export function workerEnding(session: SessionId, close: () => void): Pick<WorkerRuntime, "end" | "atEnd" | "ending"> {
	/** The registered steps, each registration its own entry (one step registered twice is two). */
	const steps = new Set<{ readonly step: (context: Context) => Promise<void> }>();
	let ending = false;
	return {
		end: () => {
			if (ending) return;
			ending = true;
			// An async call: a step that throws at once counts as one that rejects.
			const runs = [...steps].map(async ({ step }) => step(context));
			steps.clear();
			void Promise.allSettled(runs).then((settled) => {
				for (const each of settled) {
					if (each.status === "rejected")
						reportError(`pi-roam worker ${session}: its end failed`, each.reason, context);
				}
				close();
			});
		},
		atEnd: (step) => {
			const registration = { step };
			if (!ending) steps.add(registration);
			return () => void steps.delete(registration);
		},
		get ending() {
			return ending;
		},
	};
}

/** An error nothing handles: printed (the server's log gets it), and the worker exits 1. */
function fatal(error: unknown): void {
	reportError("pi-roam worker: fatal", error, context);
	process.exit(1);
}

/**
 * The API's modules a session worker evaluates its plugins' worker facets with: this process's instances, by
 * specifier; never the server's module, which holds the HTTP stack.
 */
export const WORKER_MODULES = { "@earendil-works/pi-roam/v1": v1, "@earendil-works/pi-roam/v1/worker": v1worker };

/** The base's facet on a worker: it serves `WorkerRuntime` (the process values) and `WorkerBusy` (the counts' sum). */
export function workerCoreFacet(runtime: WorkerRuntime): Facet<PiRoamPrincipal> {
	return defineFacet<PiRoamPrincipal>((host) => {
		host.serve(WorkerRuntime, { compose: () => runtime });
		host.serve(WorkerBusy, { compose: (table) => table.reduce((sum, { value }) => sum + value, 0) });
	});
}
