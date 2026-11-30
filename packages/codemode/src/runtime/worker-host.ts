/**
 * Runs each script's djs VM in a worker thread of its own (Node and Bun).
 *
 * Problem: a VM on the calling thread yields to the event loop only between its fuel slices. One built-in call runs
 * to its end inside a slice, so `a.sort()` over 3e6 numbers blocks the host's thread for over a second: its UI, its
 * timers, the script's deadline and the user's abort wait for it. And a VM's memory (up to its cap, 256 MB in pi) is
 * freed only once the garbage collector finds the wasm instance unreachable, so a few runs in a row hold gigabytes.
 *
 * Solution: one worker per run. The host keeps everything but the VM: tools, call records, the deadline, the abort
 * signal, and a host's saved runs. The worker runs the VM, its output and its store (`worker.ts`), and
 * sends output item by item. An aborted step (deadline, abort, `close()`) sets a shared interrupt flag, which the VM
 * polls also inside a long built-in call, and terminates the worker, which frees its memory at once. A run that ended
 * terminates its worker too.
 */
import { Worker } from "node:worker_threads";
import { engineBuild } from "../replay.ts";
import { type CodemodeScope, type RunStart, savedRun, type VmRun } from "../run.ts";
import type { CodemodeSandboxOptions } from "../types.ts";
import { engineModule } from "../wasm.ts";
import { CodemodeSandboxBase, errorMessage, type OpenOptions } from "./execution.ts";
import { type SessionMessage, SessionRun, startedSession } from "./proxy-run.ts";
import type { WorkerData } from "./worker.ts";

/**
 * Runs JavaScript and TypeScript in a djs VM (a separate wasm instance) inside a worker thread per run: `execute()`
 * runs a script with the sandbox's tools and globals; `begin()` and `resume()` give the host a run to drive itself,
 * which it can save while the script waits and continue later, in another process. Requires `node:worker_threads`;
 * see `InlineCodemodeSandbox` and `RemoteCodemodeSandbox` in `@earendil-works/pi-codemode/portable` for other
 * runtimes.
 */
export class CodemodeSandbox extends CodemodeSandboxBase {
	/** No CPU budget unless given: the deadline and an abort stop a worker in any case. */
	protected readonly defaultFuel = "none";
	private readonly options: CodemodeSandboxOptions;

	constructor(options: CodemodeSandboxOptions = {}) {
		super(options);
		this.options = options;
	}

	/**
	 * A run in a new worker; resolves once the worker has started it. Once `signal` aborts, it starts no worker, and
	 * stops one that is starting.
	 */
	protected async open(scope: CodemodeScope, start: RunStart, { signal }: OpenOptions): Promise<VmRun> {
		const options = this.options;
		// Read before a worker starts: a run saved in another format is refused here, not with an error in the worker.
		const saved = start.kind === "resume" ? savedRun(start.saved) : undefined;
		// The worker sends only the output the script adds; a re-run makes its output again.
		const output = saved !== undefined && start.kind === "resume" && start.rerun === undefined ? saved.output : [];
		const data: WorkerData = {
			wasm: await untilAborted(engineModule(options.wasm), signal),
			interrupt: new SharedArrayBuffer(4),
			limits: this.limits,
			scope,
			start,
		};
		const release = options.acquireWorker?.();
		let worker: Worker;
		try {
			worker = new Worker(options.workerUrl ?? defaultWorkerUrl(), { workerData: data });
		} catch (error) {
			release?.();
			throw new Error(`Failed to start worker: ${errorMessage(error)}`);
		}
		if (release !== undefined) worker.once("exit", release);
		const interrupt = new Int32Array(data.interrupt);
		const run = new SessionRun(
			{
				post: (request) => worker.postMessage(request),
				close: () => {
					// Stops the VM at once, also where terminate() cannot: on Bun, inside a long built-in call.
					Atomics.store(interrupt, 0, 1);
					// terminate() stops the worker also inside a long built-in; Bun may only stop it once that returns. Do
					// not hold up the result while the worker exits, and do not let it keep the process alive.
					void worker.terminate().catch(() => undefined);
					worker.unref();
				},
			},
			output,
		);
		worker.on("message", (message: object) => {
			// Trust boundary: Node 24/26 --watch leaks its dependency reports onto the worker channel (nodejs/node#65044).
			if ("watch:import" in message || "watch:require" in message) return;
			run.receive(message as SessionMessage);
		});
		worker.on("error", (error: Error) => run.fail(`${error.name}: ${error.message}`));
		worker.on("exit", (code) => run.fail(`Worker exited with code ${code} before the script settled`));
		try {
			options.onWorkerStarted?.(new Promise<void>((resolve) => worker.once("exit", () => resolve())));
		} catch (error) {
			run.dispose();
			throw error;
		}
		return startedSession(run, signal);
	}

	protected async engineName(): Promise<string> {
		return engineBuild(await engineModule(this.options.wasm));
	}
}

/** `promise`, or a rejection with the signal's reason once `signal` aborts first. */
function untilAborted<T>(promise: Promise<T> | T, signal: AbortSignal | undefined): Promise<T> {
	if (signal === undefined) return Promise.resolve(promise);
	signal.throwIfAborted();
	return new Promise<T>((resolve, reject) => {
		const onAbort = () => reject(signal.reason);
		signal.addEventListener("abort", onAbort, { once: true });
		Promise.resolve(promise).then(
			(value) => {
				signal.removeEventListener("abort", onAbort);
				resolve(value);
			},
			(error: unknown) => {
				signal.removeEventListener("abort", onAbort);
				reject(error);
			},
		);
	});
}

function defaultWorkerUrl(): URL {
	// `.ts` when running from source (tests, type stripping), `.js` from the published dist.
	return new URL(import.meta.url.endsWith(".ts") ? "./worker.ts" : "./worker.js", import.meta.url);
}
