/**
 * Runs each script's djs VM in a worker thread of its own (Node and Bun).
 *
 * Problem: a VM on the calling thread yields to the event loop only between its fuel slices. One built-in call runs
 * to its end inside a slice, so `a.sort()` over 3e6 numbers blocks the host's thread for over a second: its UI, its
 * timers, the script's deadline and the user's abort wait for it. And a VM's memory (up to its cap, 256 MB in pi) is
 * freed only once the garbage collector finds the wasm instance unreachable, so a few runs in a row hold gigabytes.
 *
 * Solution: one worker per run. The host keeps everything but the VM: tools, call records, the deadline, the abort
 * signal, and the durable host's saved runs. The worker runs the VM, its output and its store (`worker.ts`), and
 * sends output item by item. An aborted step (deadline, abort, `close()`) sets a shared interrupt flag, which the VM
 * polls also inside a long built-in call, and terminates the worker, which frees its memory at once. A run that ended
 * terminates its worker too.
 */
import { Worker } from "node:worker_threads";
import { engineBuild, engineModule } from "../deprecated.ts";
import { type CodemodeSave, type CodemodeScope, type RunStart, type RunState, savedRun, type VmRun } from "../run.ts";
import type { CodemodeError, CodemodeOutputItem, CodemodeSandboxOptions } from "../types.ts";
import { CodemodeSandboxBase, errorMessage, type OpenOptions } from "./execution.ts";
import { ProxyRun } from "./proxy-run.ts";
import type { HostToWorkerMessage, WorkerData, WorkerToHostMessage } from "./worker-protocol.ts";

/**
 * Runs JavaScript and TypeScript in a djs VM (a separate wasm instance) inside a worker thread per run: `execute()`
 * runs a script with the sandbox's tools and globals; `begin()` and `resume()` give the host a run to drive itself,
 * which it can save while the script waits and continue later, in another process. Requires `node:worker_threads`;
 * see `InlineCodemodeSandbox` and `RemoteCodemodeSandbox` in `@earendil-works/pi-codemode/portable` for other
 * runtimes.
 */
export class CodemodeSandbox extends CodemodeSandboxBase {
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
		// The worker sends only the output the script adds; a re-run makes its output again.
		const output = start.kind === "resume" && start.rerun === undefined ? savedRun(start.saved).output : [];
		const run = new WorkerRun(worker, data.interrupt, output);
		try {
			options.onWorkerStarted?.(new Promise<void>((resolve) => worker.once("exit", () => resolve())));
		} catch (error) {
			run.dispose();
			throw error;
		}
		const onAbort = () => run.dispose();
		signal?.addEventListener("abort", onAbort, { once: true });
		try {
			await run.started;
		} finally {
			signal?.removeEventListener("abort", onAbort);
		}
		signal?.throwIfAborted();
		return run;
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

/** The host's side of a run in a worker: the worker's last state, the output so far, and the request in flight. */
class WorkerRun extends ProxyRun {
	/** Resolves once the worker reported the run's first state, or failed. */
	readonly started: Promise<void>;
	private readonly worker: Worker;
	private readonly interrupt: Int32Array;
	/** The answer the worker owes: to the start, an `advance`, or a `save`. */
	private pending: ((reply: Reply) => void) | undefined;
	private terminated = false;

	constructor(worker: Worker, interrupt: SharedArrayBuffer, output: readonly CodemodeOutputItem[]) {
		super({ kind: "idle", calls: [] }, output);
		this.worker = worker;
		this.interrupt = new Int32Array(interrupt);
		worker.on("message", (message: object) => {
			// Trust boundary: Node 24/26 --watch leaks its dependency reports onto the worker channel (nodejs/node#65044).
			if ("watch:import" in message || "watch:require" in message) return;
			this.receive(message as WorkerToHostMessage);
		});
		worker.on("error", (error: Error) => this.fail(`${error.name}: ${error.message}`));
		worker.on("exit", (code) => this.fail(`Worker exited with code ${code} before the script settled`));
		this.started = this.expect().then(() => undefined);
	}

	/** One step in the worker. An abort terminates the worker and ends the run; it rejects with the signal's reason. */
	async advance(signal?: AbortSignal): Promise<void> {
		if (this.state.kind !== "idle") return;
		signal?.throwIfAborted();
		const reply = this.expect();
		// terminate() sets the interrupt flag, which stops the VM also inside a long built-in call.
		const onAbort = () => this.end({ kind: "aborted", message: "The step was aborted" });
		signal?.addEventListener("abort", onAbort, { once: true });
		try {
			this.post({ type: "advance", settled: this.takeSettled() });
			await reply;
		} finally {
			signal?.removeEventListener("abort", onAbort);
		}
		signal?.throwIfAborted();
	}

	async save(): Promise<CodemodeSave> {
		if (this.state.kind !== "idle") throw new Error("The script has ended");
		const pending = this.expect();
		this.post({ type: "save" });
		const reply = await pending;
		if (reply.kind === "saved") return reply.save;
		if (reply.kind === "unsaved") throw new Error(reply.message);
		const result = this.result;
		throw new Error(result !== undefined && !result.ok ? result.error.message : "The script has ended");
	}

	/** Ends the run with `error`, unless it has its outcome; the worker goes. */
	protected end(error: CodemodeError): void {
		super.end(error);
		this.terminate();
		this.answer({ kind: "ended" });
	}

	private post(message: HostToWorkerMessage): void {
		if (!this.terminated) this.worker.postMessage(message);
	}

	/**
	 * The worker's next answer; at once when the run ended meanwhile. Throws while one is owed: the worker answers one
	 * request at a time, and a second would take the first one's answer.
	 */
	private expect(): Promise<Reply> {
		if (this.terminated) return Promise.resolve({ kind: "ended" });
		if (this.pending !== undefined) {
			throw new Error("A step or save of this run is in flight: wait for it before the next");
		}
		return new Promise((resolve) => {
			this.pending = resolve;
		});
	}

	private answer(reply: Reply): void {
		const pending = this.pending;
		this.pending = undefined;
		pending?.(reply);
	}

	private receive(message: WorkerToHostMessage): void {
		switch (message.type) {
			case "started":
				this.refused = message.refused;
				this.apply(message.state);
				this.answer({ kind: "state" });
				return;
			case "output":
				this.items.push(message.item);
				return;
			case "state":
				this.apply(message.state);
				this.answer({ kind: "state" });
				return;
			case "saved":
				this.answer({ kind: "saved", save: message.save });
				return;
			case "unsaved":
				this.answer({ kind: "unsaved", message: message.message });
		}
	}

	/** The worker's new state; the output came item by item, so a result gets it here. */
	private apply(state: RunState): void {
		// The state of a step the host gave up on: the run has ended already.
		if (this.state.kind === "done") return;
		this.state = state.kind === "idle" ? state : { ...state, result: { ...state.result, output: this.items } };
		// Nothing more to do in the worker: free its memory now.
		if (state.kind === "done") this.terminate();
	}

	private fail(message: string): void {
		if (!this.terminated) this.end({ kind: "sandbox", message });
	}

	private terminate(): void {
		if (this.terminated) return;
		this.terminated = true;
		// Stops the VM at once, also where terminate() cannot: on Bun, inside a long built-in call.
		Atomics.store(this.interrupt, 0, 1);
		// terminate() stops the worker also inside a long built-in; Bun may only stop it once that returns. Do not hold up
		// the result while the worker exits, and do not let it keep the process alive.
		void this.worker.terminate().catch(() => undefined);
		this.worker.unref();
	}
}

/** What a request got: the worker's new state, the saved run, why it could not save, or the run ended first. */
type Reply =
	| { kind: "state" }
	| { kind: "saved"; save: CodemodeSave }
	| { kind: "unsaved"; message: string }
	| { kind: "ended" };
