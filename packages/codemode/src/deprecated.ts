/**
 * The API of earlier versions that hosts still use, kept for a release: each use warns once per process, and points
 * at what replaces it. Nothing here runs unless a host calls it.
 *
 * - `start()` and `CodemodeRun`: a run the host replays from its results, built on a run that can be saved
 *   ({@link startRun}), and its fingerprint's engine build ({@link engineBuild}). Runs recorded on an earlier engine
 *   do not replay on this one.
 * - `interruptBudget` and `maxInterruptBudget`: CPU budgets in QuickJS's interrupt polls ({@link interruptBudgetMs}).
 * - `loadQuickJSWasm()`: the djs module; and QuickJS's module given as `wasm` ({@link engineModule}).
 */
import { Sandbox } from "@earendil-works/djs";
import type { CodemodeHostCall, VmRun } from "./run.ts";
import type { CodemodeCall, CodemodeError, CodemodeOutcome, CodemodeResult } from "./types.ts";
import { type CodemodeWasmModule, loadCodemodeWasm } from "./wasm.ts";

const warned = new Set<string>();

/** Warns once per process that `name` is deprecated, pointing at its replacement. */
export function deprecated(name: string, replacement: string): void {
	warnOnce(name, `${name} is deprecated: use ${replacement}.`);
}

/** Warns once per process under `key`. */
function warnOnce(key: string, message: string): void {
	if (warned.has(key)) return;
	warned.add(key);
	// Node and Bun report it as a deprecation; Workers and browsers only have the console.
	const emit = (globalThis as { process?: { emitWarning?: (message: string, options: object) => void } }).process
		?.emitWarning;
	if (emit === undefined) console.warn(`DeprecationWarning: ${message}`);
	else emit(message, { type: "DeprecationWarning", code: "PI_CODEMODE_DEPRECATED" });
}

/** @deprecated Use `loadCodemodeWasm()`: scripts run on djs, and this loads its module. */
export function loadQuickJSWasm(location?: string | URL): Promise<CodemodeWasmModule> {
	deprecated("loadQuickJSWasm()", "loadCodemodeWasm()");
	return loadCodemodeWasm(location);
}

/**
 * The module a sandbox runs: the one it was given, else the installed djs module. Earlier versions ran on QuickJS, and
 * hosts that bundle the engine passed its module, `quickjs-wasi/quickjs.wasm`: such a module is replaced by the
 * installed djs module, with a warning that says which file to ship instead.
 */
export async function engineModule(
	given: CodemodeWasmModule | Promise<CodemodeWasmModule> | undefined,
): Promise<CodemodeWasmModule> {
	if (given === undefined) return loadCodemodeWasm();
	const module = await given;
	if (!isQuickJS(module)) return module;
	warnOnce(
		"quickjs.wasm",
		"The `wasm` option is QuickJS's module (quickjs-wasi/quickjs.wasm): pi-codemode runs on djs now, and loads the installed @earendil-works/djs/wasm/djs.wasm instead. Ship that file and pass loadCodemodeWasm(<its path>).",
	);
	return loadCodemodeWasm();
}

/** Whether a compiled module is QuickJS's: it exports QuickJS's C API (`JS_GetVersion`). */
function isQuickJS(module: CodemodeWasmModule): boolean {
	// The Node types do not declare the WebAssembly globals (they live in the DOM lib).
	const wasm = (globalThis as { WebAssembly?: { Module: { exports(module: object): { name: string }[] } } })
		.WebAssembly;
	return wasm?.Module.exports(module).some((entry) => entry.name === "JS_GetVersion") === true;
}

/** @deprecated QuickJS's default CPU budget, in interrupt polls: 2000 ms. Use `cpuBudgetMs`. */
export const DEFAULT_INTERRUPT_BUDGET = 100_000;

/** A budget in QuickJS's interrupt polls, in ms of computing: `DEFAULT_INTERRUPT_BUDGET` polls are 2000 ms. */
export function interruptBudgetMs(polls: number, name: string, replacement: string): number {
	deprecated(name, replacement);
	return (polls / DEFAULT_INTERRUPT_BUDGET) * 2000;
}

/**
 * A tool as a `start()` run's script sees it: `tools.<name>` and its `ALL_TOOLS` entry.
 * @deprecated With `start()`; `begin()` takes a `CodemodeScope`.
 */
export interface CodemodeDeclaredTool {
	name: string;
	/** The identifier the script uses, `tools.<jsName>`. Default: `toCodemodeIdentifier(name)`. */
	jsName?: string;
	description?: string;
}

/**
 * A global as a `start()` run's script sees it; the same names as `globals` allow.
 * @deprecated With `start()`; `begin()` takes a `CodemodeScope`.
 */
export interface CodemodeDeclaredGlobal {
	name: string;
	spread?: boolean;
}

/**
 * In a `start()` run: the result the VM was processing when the script finished, 0 for its first run, and the calls
 * issued by then.
 * @deprecated With `start()`.
 */
export interface CodemodeDuring {
	seq: number;
	issued: number;
}

/** @deprecated With `start()`: use `begin()` and `resume()`. */
export interface CodemodeRunOptions {
	/** The VM clock's start, in ms since the epoch: `Date.now()` until the first result arrives. */
	startedAt: number;
	/** Seeds `Math.random()` and the VM's other randomness. A 32-bit unsigned integer. */
	seed: number;
	tools?: CodemodeDeclaredTool[];
	globals?: CodemodeDeclaredGlobal[];
	store?: Readonly<Record<string, unknown>>;
	signal?: AbortSignal;
	/** Deadline of this run in ms. Default: none (not the sandbox's default). */
	timeoutMs?: number;
	/** The engine's fingerprint, before the script's calls. */
	onStarted?(fingerprint: string): void;
	/** The script made a call. Answer it with `CodemodeRun.deliver()`, now or later. */
	onCall(call: CodemodeHostCall): void;
	/**
	 * The VM processed result `seq` (`0`: the script's first run, before any result) and waits again, having issued
	 * `issued` calls in total.
	 */
	onIdle?(seq: number, issued: number): void;
}

/**
 * A running `start()` execution.
 * @deprecated With `start()`: use `begin()` and `resume()`, which give a `CodemodeDrivenRun`.
 */
export interface CodemodeRun {
	readonly result: Promise<CodemodeResult & { during?: CodemodeDuring }>;
	/** Whether the run has its outcome; calls can no longer be answered then. */
	readonly finished: boolean;
	/**
	 * Answer call `id` as result number `seq`. Results are numbered 1, 2, ... without gaps, and the VM applies them
	 * strictly in that order: after a gap it waits for the missing number. While it processes this one, its clock reads
	 * `now`, or the previous value if `now` is earlier. Throws for a call that is not waiting for an answer, a `seq` used
	 * before, or a `now` that is not finite.
	 */
	deliver(seq: number, now: number, id: number, outcome: CodemodeOutcome): void;
}

const buildHashes = new WeakMap<CodemodeWasmModule, string>();

/** `djs <build hash>` of a module, for `start()`'s fingerprint: worked out once per module. */
export function engineBuild(module: CodemodeWasmModule): string {
	let hash = buildHashes.get(module);
	if (hash === undefined) {
		// The hash is the instance's: a sandbox, at once disposed, is the only way to it.
		const sandbox = new Sandbox({ module });
		hash = sandbox.buildHash;
		sandbox.dispose();
		buildHashes.set(module, hash);
	}
	return `djs ${hash}`;
}

/**
 * `start()`: drives a run that can be saved, hands its calls to `onCall`, and applies `deliver()`'s results one at a
 * time in `seq` order, each at its clock. `fingerprint` gives what `onStarted` reports. The deadline and the abort
 * signal end it; so does `stop`.
 */
export function startRun(
	open: (signal: AbortSignal) => Promise<VmRun>,
	fingerprint: () => Promise<string>,
	options: CodemodeRunOptions,
	stop: AbortController,
): CodemodeRun {
	deprecated("start()", "begin() and resume()");
	return new StartedRun(open, fingerprint, options, stop);
}

class StartedRun implements CodemodeRun {
	readonly result: Promise<CodemodeResult & { during?: CodemodeDuring }>;
	private done = false;
	private readonly options: CodemodeRunOptions;
	private readonly fingerprint: () => Promise<string>;
	private readonly stop: AbortController;
	/** Delivered results not applied yet, by `seq`. */
	private readonly ahead = new Map<number, { now: number; id: number; outcome: CodemodeOutcome }>();
	/** Calls that wait for a result no delivery gave yet. */
	private readonly waiting = new Set<number>();
	private readonly used = new Set<number>();
	/** The tool calls for `result.calls`, by call id, with when each started. */
	private readonly records = new Map<number, { record: CodemodeCall; startedAt: number }>();
	private issued = 0;
	private wake: (() => void) | undefined;

	constructor(
		open: (signal: AbortSignal) => Promise<VmRun>,
		fingerprint: () => Promise<string>,
		options: CodemodeRunOptions,
		stop: AbortController,
	) {
		this.options = options;
		this.fingerprint = fingerprint;
		this.stop = stop;
		const { signal, timeoutMs } = options;
		const onAbort = () => {
			const reason: unknown = signal?.reason;
			this.end({ kind: "aborted", message: reason instanceof Error ? reason.message : "Execution aborted" });
		};
		if (signal?.aborted) onAbort();
		else signal?.addEventListener("abort", onAbort, { once: true });
		const timer =
			timeoutMs === undefined || !Number.isFinite(timeoutMs)
				? undefined
				: setTimeout(
						() => this.end({ kind: "timeout", message: `Execution timed out after ${timeoutMs} ms` }),
						timeoutMs,
					);
		stop.signal.addEventListener("abort", () => this.wake?.(), { once: true });
		this.result = this.drive(open).finally(() => {
			clearTimeout(timer);
			signal?.removeEventListener("abort", onAbort);
		});
	}

	get finished(): boolean {
		return this.done;
	}

	deliver(seq: number, now: number, id: number, outcome: CodemodeOutcome): void {
		if (this.done) return;
		if (!Number.isFinite(now)) throw new Error(`The clock value of result ${seq} is not a finite number`);
		if (!Number.isInteger(seq) || seq < 1 || this.used.has(seq)) {
			throw new Error(`Result number ${seq} is not a positive integer used once`);
		}
		if (!this.waiting.has(id)) throw new Error(`Call ${id} is not waiting for a result`);
		// Trust boundary: what the caller hands over. A value JSON cannot hold leaves the call waiting for another answer.
		if (!outcome.ok && outcome.properties !== undefined) {
			const { properties } = outcome;
			if (typeof properties !== "object" || properties === null || Array.isArray(properties)) {
				throw new Error(`The properties of result ${seq} are not an object`);
			}
			JSON.stringify(properties);
		}
		if (outcome.ok) JSON.stringify(outcome.value);
		this.used.add(seq);
		this.waiting.delete(id);
		const pending = this.records.get(id);
		if (pending !== undefined) {
			pending.record.status = outcome.ok ? "ok" : "error";
			pending.record.durationMs = performance.now() - pending.startedAt;
		}
		this.ahead.set(seq, { now, id, outcome });
		this.wake?.();
	}

	/** The first error wins: the run ends with it. */
	private end(error: CodemodeError): void {
		if (!this.stop.signal.aborted) this.stop.abort(error);
	}

	private async drive(
		open: (signal: AbortSignal) => Promise<VmRun>,
	): Promise<CodemodeResult & { during?: CodemodeDuring }> {
		const { signal } = this.stop;
		let vm: VmRun | undefined;
		try {
			vm = await open(signal);
			await vm.advance(signal);
			// Before any call.
			if (this.options.onStarted !== undefined) this.options.onStarted(await this.fingerprint());
			let seq = 0;
			while (vm.result === undefined) {
				for (const call of vm.calls) {
					if (call.id <= this.issued) continue;
					this.issued = call.id;
					this.waiting.add(call.id);
					if (call.target === "tool") {
						const record: CodemodeCall = { name: call.name, status: "cancelled", durationMs: 0 };
						this.records.set(call.id, { record, startedAt: performance.now() });
					}
					this.options.onCall(call);
				}
				this.options.onIdle?.(seq, this.issued);
				let next = this.ahead.get(seq + 1);
				while (next === undefined) {
					signal.throwIfAborted();
					await new Promise<void>((resolve) => {
						this.wake = resolve;
					});
					this.wake = undefined;
					next = this.ahead.get(seq + 1);
				}
				signal.throwIfAborted();
				seq++;
				this.ahead.delete(seq);
				vm.settle(next.id, next.outcome, next.now);
				await vm.advance(signal);
			}
			this.done = true;
			const result = { ...vm.result, calls: this.calls(vm.dropped) };
			// A sandbox failure is not the script's ending.
			if (!result.ok && result.error.kind !== "script") return result;
			const issued = vm.dropped.reduce((max, call) => Math.max(max, call.id), this.issued);
			return { ...result, during: { seq, issued } };
		} catch (error) {
			this.done = true;
			const output = [...(vm?.output ?? [])];
			const failure: CodemodeError = signal.aborted
				? (signal.reason as CodemodeError)
				: { kind: "sandbox", message: error instanceof Error ? error.message : String(error) };
			return { ok: false, error: failure, output, calls: this.calls([]) };
		} finally {
			this.done = true;
			vm?.dispose();
		}
	}

	/** The tool calls in call order, those still running cancelled, and the calls the script made last and dropped. */
	private calls(dropped: readonly CodemodeHostCall[]): CodemodeCall[] {
		const now = performance.now();
		const calls: CodemodeCall[] = [];
		for (const { record, startedAt } of this.records.values()) {
			if (record.status === "cancelled") record.durationMs = now - startedAt;
			calls.push(record);
		}
		for (const call of dropped) {
			if (call.target === "tool" && !this.records.has(call.id)) {
				calls.push({ name: call.name, status: "cancelled", durationMs: 0 });
			}
		}
		return calls;
	}
}
